import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Json = Record<string, unknown>;

type ApiClient = {
  id: string;
  company_id: string;
  name: string;
  is_active: boolean;
  allowed_reports: string[];
  rate_limit_per_minute: number;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-api-key",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const MAX_PAGE_SIZE = 500;
const MAX_RANGE_DAYS = 90;
const NON_DRAFT_RDO_FILTER = "status_validacao.is.null,status_validacao.neq.rascunho";

const REPORT_KEYS = new Set([
  "rdo-fremix",
  "rdo/summary",
  "rdo/details",
  "equipamentos/utilizacao",
  "abastecimento/consumo",
  "producao/infra",
  "producao/pavimentacao",
  "transportes/performance",
]);

function jsonResponse(status: number, payload: Json) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function normalizeReportKey(url: URL): string {
  const reportFromQuery = url.searchParams.get("report")?.trim() || "";
  if (reportFromQuery) return reportFromQuery.replace(/^\/+/, "");

  const parts = url.pathname.split("/").filter(Boolean);
  const fnIndex = parts.findIndex((p) => p === "reports-api-v1");
  if (fnIndex < 0) return "";
  return parts.slice(fnIndex + 1).join("/");
}

function parsePage(url: URL) {
  const page = Math.max(parseInt(url.searchParams.get("page") || "1", 10), 1);
  const pageSize = Math.min(
    Math.max(parseInt(url.searchParams.get("page_size") || "200", 10), 1),
    MAX_PAGE_SIZE,
  );
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset };
}

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function daysBetween(a: Date, b: Date) {
  const ms = Math.abs(b.getTime() - a.getTime());
  return Math.floor(ms / 86400000);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeString(value: unknown): string {
  return String(value ?? "").trim();
}

function parseFckMpa(tipoConcreto: string | null): number | null {
  if (!tipoConcreto) return null;
  const match = tipoConcreto.match(/(\d{1,2}(?:[.,]\d+)?)\s*MPA/i);
  if (!match) return null;
  const parsed = Number(match[1].replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidPlateLike(value: string | null): boolean {
  if (!value) return false;
  const raw = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z]{3}\d{4}$/.test(raw) || /^[A-Z]{3}\d[A-Z]\d{2}$/.test(raw);
}

function buildTrecho(estacaInicial: string | null, estacaFinal: string | null, kmInicial: number | null, kmFinal: number | null): string | null {
  if (estacaInicial || estacaFinal) {
    if (estacaInicial && estacaFinal) return `${estacaInicial} a ${estacaFinal}`;
    return estacaInicial || estacaFinal;
  }
  if (kmInicial !== null || kmFinal !== null) {
    return `KM ${kmInicial ?? "?"} a KM ${kmFinal ?? "?"}`;
  }
  return null;
}

const PREFIXO_USINA: Record<string, string> = {
  ELLENCO: "ELL",
  JULIOEJULIO: "JUJ",
  AUPAV: "AUP",
  USICITY: "USI",
  USINASSP: "USP",
  USINASSPPAVIMENTACAOETECNOLOGIALTDA: "USP",
  SARGON: "SRG",
  PEDRIX: "PDX",
};

function normalizarUsinaKey(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]/gi, "")
    .toUpperCase();
}

function gerarSiglaAuto(nome: string): string {
  const limpo = normalizarUsinaKey(nome);
  return limpo.slice(0, 3);
}

function prefixoUsina(usina: string | null): string {
  if (!usina) return "";
  const key = normalizarUsinaKey(usina);

  if (key.startsWith("USINASSP")) return "USP"; // trava para variações do cadastro USINAS SP
  if (key.startsWith("SARGON")) return "SRG"; // trava para variações do cadastro SARGON
  if (key.startsWith("PEDRIX")) return "PDX"; // trava para variações do cadastro PEDRIX

  return PREFIXO_USINA[key] || gerarSiglaAuto(usina);
}

function nfComPrefixo(nf: string | null, usina: string | null): string | null {
  if (!nf) return null;
  const prefix = prefixoUsina(usina);
  if (!prefix) return nf;
  if (nf.includes("-")) return nf;
  return `${prefix}-${nf}`;
}

function normalizeTipoRdoFilter(value: string): string {
  const key = normalizarUsinaKey(value);
  if (key === "PAVIMENTACAO" || key === "PAV" || key === "CAUQ") return "CAUQ";
  if (key === "INFRA" || key === "INFRAESTRUTURA") return "INFRAESTRUTURA";
  return value;
}

function isTipoRdoPavimentacao(value: string | null): boolean {
  const key = normalizarUsinaKey(value || "");
  return key === "CAUQ" || key === "PAVIMENTACAO" || key === "PAV";
}

function isTipoRdoInfra(value: string | null): boolean {
  const key = normalizarUsinaKey(value || "");
  return key === "INFRA" || key === "INFRAESTRUTURA";
}

function isTipoServicoInfra(value: string | null): boolean {
  const key = normalizarUsinaKey(value || "");
  return key === "INFRA" || key === "INFRAESTRUTURA";
}

async function handleRdoFremix(sb: ReturnType<typeof createClient>, companyId: string, url: URL) {
  const start = url.searchParams.get("start_date")!;
  const end = url.searchParams.get("end_date")!;
  const tipoRdoRaw = url.searchParams.get("tipo_rdo")?.trim() || "";
  const tipoRdo = tipoRdoRaw ? normalizeTipoRdoFilter(tipoRdoRaw) : "";
  const { page, pageSize, offset } = parsePage(url);

  let rdoQuery = sb
    .from("rdo_diarios")
    .select("id,data,obra_nome,local,tipo_rdo,preenchido_por,encarregado,empreiteiro,created_at", { count: "exact" })
    .eq("company_id", companyId)
    .gte("data", start)
    .lte("data", end)
    .or(NON_DRAFT_RDO_FILTER)
    .order("data", { ascending: false });

  if (tipoRdo) rdoQuery = rdoQuery.eq("tipo_rdo", tipoRdo);

  const [medicoesResp, rdoResp] = await Promise.all([
    sb
      .from("terceiros_medicoes")
      .select("id,obra_id,empresa_id,funcionario_id,servico_id,data_medicao,quantidade,status,observacoes,created_at", { count: "exact" })
      .eq("company_id", companyId)
      .gte("data_medicao", start)
      .lte("data_medicao", end)
      .order("data_medicao", { ascending: false })
      .range(offset, offset + pageSize - 1),
    rdoQuery,
  ]);

  if (medicoesResp.error) throw new Error(medicoesResp.error.message);
  if (rdoResp.error) throw new Error(rdoResp.error.message);

  const medicoes = medicoesResp.data || [];
  const rdos = rdoResp.data || [];
  const rdoIds = rdos.map((r: any) => r.id);

  const obraIds = [...new Set(medicoes.map((m: any) => m.obra_id).filter(Boolean))];
  const obraNumbersFromRdo = [...new Set(rdos.map((r: any) => normalizeString(r.obra_nome)).filter(Boolean))];
  const empresaIds = [...new Set(medicoes.map((m: any) => m.empresa_id).filter(Boolean))];
  const funcionarioIds = [...new Set(medicoes.map((m: any) => m.funcionario_id).filter(Boolean))];
  const servicoIds = [...new Set(medicoes.map((m: any) => m.servico_id).filter(Boolean))];

  const [obrasResp, obrasByNumberResp, empresasResp, funcionariosResp, servicosResp, nfResp, nfConcretoResp, producaoResp, equipamentosGeralResp, equipamentosRdoResp] = await Promise.all([
    obraIds.length
      ? sb.from("ogs_reference").select("id,ogs_number,client_name,location_address").eq("company_id", companyId).in("id", obraIds)
      : Promise.resolve({ data: [], error: null } as any),
    obraNumbersFromRdo.length
      ? sb.from("ogs_reference").select("ogs_number,client_name,location_address").eq("company_id", companyId).in("ogs_number", obraNumbersFromRdo)
      : Promise.resolve({ data: [], error: null } as any),
    empresaIds.length
      ? sb.from("empresas_parceiras").select("id,nome,razao_social,tipo").eq("company_id", companyId).in("id", empresaIds)
      : Promise.resolve({ data: [], error: null } as any),
    funcionarioIds.length
      ? sb.from("funcionarios_terceiros").select("id,nome,funcao").eq("company_id", companyId).in("id", funcionarioIds)
      : Promise.resolve({ data: [], error: null } as any),
    servicoIds.length
      ? sb.from("terceiros_servicos").select("id,tipo_servico,descricao,unidade,valor_unitario").in("id", servicoIds)
      : Promise.resolve({ data: [], error: null } as any),
    rdoIds.length
      ? sb
          .from("rdo_nf_massa")
          .select("id,rdo_id,nf,placa,usina,tonelagem,tipo_material,created_at", { count: "exact" })
          .in("rdo_id", rdoIds)
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1)
      : Promise.resolve({ data: [], error: null, count: 0 } as any),
    rdoIds.length
      ? sb
          .from("rdo_nf_concreto")
          .select("id,rdo_id,nf,quantidade_m3,tipo_concreto,fornecedor,equipamento,created_at", { count: "exact" })
          .in("rdo_id", rdoIds)
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1)
      : Promise.resolve({ data: [], error: null, count: 0 } as any),
    rdoIds.length
      ? sb
          .from("rdo_producao")
          .select("id,rdo_id,tipo_servico,sentido,sentido_faixa,faixa,estaca_inicial,estaca_final,km_inicial,km_final,comprimento_m,largura_m,espessura_cm,area_m2,volume_m3,tonelagem,is_retrabalho", { count: "exact" })
          .eq("company_id", companyId)
          .in("rdo_id", rdoIds)
          .order("id", { ascending: false })
          .range(offset, offset + pageSize - 1)
      : Promise.resolve({ data: [], error: null, count: 0 } as any),
    sb
      .from("equipment_diaries")
      .select("id,date,ogs_number,client_name,location_address,equipment_type,equipment_fleet,operator_name,period,meter_initial,meter_final,odometer_initial,odometer_final,work_status", { count: "exact" })
      .eq("company_id", companyId)
      .gte("date", start)
      .lte("date", end)
      .order("date", { ascending: false })
      .range(offset, offset + pageSize - 1),
    rdoIds.length
      ? sb
          .from("rdo_equipamentos")
          .select("id,rdo_id,frota,tipo,sub_tipo,nome,empresa_dona", { count: "exact" })
          .eq("company_id", companyId)
          .in("rdo_id", rdoIds)
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1)
      : Promise.resolve({ data: [], error: null, count: 0 } as any),
  ]);

  if (obrasResp.error) throw new Error(obrasResp.error.message);
  if (obrasByNumberResp.error) throw new Error(obrasByNumberResp.error.message);
  if (empresasResp.error) throw new Error(empresasResp.error.message);
  if (funcionariosResp.error) throw new Error(funcionariosResp.error.message);
  if (servicosResp.error) throw new Error(servicosResp.error.message);
  if (nfResp.error) throw new Error(nfResp.error.message);
  if (nfConcretoResp.error) throw new Error(nfConcretoResp.error.message);
  if (producaoResp.error) throw new Error(producaoResp.error.message);
  if (equipamentosGeralResp.error) throw new Error(equipamentosGeralResp.error.message);
  if (equipamentosRdoResp.error) throw new Error(equipamentosRdoResp.error.message);

  const obrasMap = new Map<string, any>((obrasResp.data || []).map((o: any) => [o.id, o]));
  const obrasByNumberMap = new Map<string, any>((obrasByNumberResp.data || []).map((o: any) => [o.ogs_number, o]));
  // Cadastro pode ter vários locais na mesma OGS. Só inferir quando houver um único endereço distinto.
  const addressSets = new Map<string, Set<string>>();
  for (const obra of obrasByNumberResp.data || []) {
    const addresses = addressSets.get(obra.ogs_number) || new Set<string>();
    for (const part of normalizeString(obra.location_address).split(";")) {
      if (part.trim()) addresses.add(part.trim());
    }
    addressSets.set(obra.ogs_number, addresses);
  }
  const localDoRdo = (rdo: any): string | null => {
    const escolhido = normalizeString(rdo?.local);
    if (escolhido) return escolhido;
    const ogsNumber = normalizeString(rdo?.obra_nome);
    if (ogsNumber === "2509") return null; // local livre: cadastro genérico não identifica a rua executada
    const addresses = addressSets.get(ogsNumber);
    return addresses?.size === 1 ? [...addresses][0] : null;
  };
  const empresasMap = new Map<string, any>((empresasResp.data || []).map((e: any) => [e.id, e]));
  const funcionariosMap = new Map<string, any>((funcionariosResp.data || []).map((f: any) => [f.id, f]));
  const servicosMap = new Map<string, any>((servicosResp.data || []).map((s: any) => [s.id, s]));
  const rdoMap = new Map<string, any>((rdos || []).map((r: any) => [r.id, r]));

  const medicoesRows = medicoes.map((m: any) => {
    const obra = obrasMap.get(m.obra_id);
    const empresa = empresasMap.get(m.empresa_id);
    const funcionario = funcionariosMap.get(m.funcionario_id);
    const servico = servicosMap.get(m.servico_id);
    const valorUnit = safeNumber(servico?.valor_unitario);
    const quantidade = safeNumber(m.quantidade);
    return {
      id: m.id,
      data_medicao: m.data_medicao,
      status: m.status,
      obra: obra?.ogs_number || null,
      contratante: obra?.client_name || null,
      local: obra?.location_address || null,
      empresa_terceira: empresa?.nome || empresa?.razao_social || null,
      funcionario: funcionario?.nome || null,
      funcao: funcionario?.funcao || null,
      tipo_servico: servico?.tipo_servico || null,
      servico_descricao: servico?.descricao || null,
      unidade: servico?.unidade || null,
      quantidade,
      valor_unitario: valorUnit,
      valor_total_estimado: Number((quantidade * valorUnit).toFixed(2)),
      observacoes: m.observacoes,
      created_at: m.created_at,
    };
  });

  const nfRows = (nfResp.data || []).map((n: any) => {
    const rdo = rdoMap.get(n.rdo_id);
    const ogs = obrasByNumberMap.get(rdo?.obra_nome);
    return {
      id: n.id,
      created_at: n.created_at,
      updated_at: n.created_at,
      data_rdo: rdo?.data || null,
      apontador: rdo?.preenchido_por || rdo?.encarregado || null,
      encarregado: rdo?.encarregado || null,
      obra_nome: rdo?.obra_nome || null,
      contratante: ogs?.client_name || null,
      local: localDoRdo(rdo),
      tipo_rdo: rdo?.tipo_rdo || null,
      nf_numero: n.nf,
      nf: nfComPrefixo(n.nf, n.usina),
      placa: n.placa,
      usina: n.usina,
      tipo_material: n.tipo_material,
      tonelagem: safeNumber(n.tonelagem),
    };
  });

  const nfConcretoRows = (nfConcretoResp.data || []).map((n: any) => {
    const rdo = rdoMap.get(n.rdo_id);
    const ogs = obrasByNumberMap.get(rdo?.obra_nome);
    const dataRdo = rdo?.data || null;
    const nfNumero = n.nf || null;
    const tipoConcreto = normalizeString(n.tipo_concreto) || null;
    const fckMpa = parseFckMpa(tipoConcreto);
    const fornecedor = n.fornecedor || null;
    const volumeM3 = safeNumber(n.quantidade_m3);
    const equipamentoRaw = normalizeString(n.equipamento) || null;
    const placaBetoneira = isValidPlateLike(equipamentoRaw) ? equipamentoRaw : null;
    const obraOgs = rdo?.obra_nome || null;
    const localAplicacao = localDoRdo(rdo);

    return {
      id: n.id,
      created_at: n.created_at,
      updated_at: n.created_at,

      // payload atual
      data_rdo: dataRdo,
      apontador: rdo?.preenchido_por || rdo?.encarregado || null,
      encarregado: rdo?.encarregado || null,
      obra_nome: obraOgs,
      contratante: ogs?.client_name || null,
      local: localAplicacao,
      tipo_rdo: rdo?.tipo_rdo || null,
      empreiteiro_id: null,
      empreiteiro_nome: rdo?.empreiteiro || null,
      empreiteiro: rdo?.empreiteiro || null,
      nf: nfNumero,
      tipo_concreto: tipoConcreto,
      fornecedor,
      equipamento: equipamentoRaw,
      quantidade_m3: volumeM3,

      // aliases pedidos pela engenharia
      data: dataRdo,
      numero_nf: nfNumero,
      concreteira: fornecedor,
      fck: fckMpa,
      fck_descricao: tipoConcreto,
      volume_m3: volumeM3,
      placa_betoneira: placaBetoneira,
      codigo_equipamento_origem: equipamentoRaw,
      obra_ogs: obraOgs,
      local_aplicacao: localAplicacao,
    };
  });

  const producaoRows = (producaoResp.data || []).map((p: any) => {
    const rdo = rdoMap.get(p.rdo_id);
    const ogs = obrasByNumberMap.get(rdo?.obra_nome);
    const estacaInicial = normalizeString(p.estaca_inicial) || null;
    const estacaFinal = normalizeString(p.estaca_final) || null;
    const kmInicial = nullableNumber(p.km_inicial);
    const kmFinal = nullableNumber(p.km_final);
    const faixa = normalizeString(p.faixa) || null;
    const sentidoFaixa = p.sentido_faixa || p.sentido || null;
    const trecho = buildTrecho(estacaInicial, estacaFinal, kmInicial, kmFinal);

    return {
      id: p.id,
      data_rdo: rdo?.data || null,
      created_at: rdo?.created_at || null,
      updated_at: rdo?.created_at || null,
      obra_nome: rdo?.obra_nome || null,
      ogs: rdo?.obra_nome || null,
      contratante: ogs?.client_name || null,
      local: localDoRdo(rdo),
      tipo_rdo: rdo?.tipo_rdo || null,
      empreiteiro_id: null,
      empreiteiro_nome: rdo?.empreiteiro || null,
      empreiteiro: rdo?.empreiteiro || null,
      apontador: rdo?.preenchido_por || rdo?.encarregado || null,
      encarregado: rdo?.encarregado || null,
      tipo_servico: p.tipo_servico,
      sentido_faixa: sentidoFaixa,
      sentido: p.sentido || null,
      faixa,
      estaca_inicial: estacaInicial,
      estaca_final: estacaFinal,
      km_inicial: kmInicial,
      km_final: kmFinal,
      trecho,
      retrabalho: Boolean(p.is_retrabalho),
      comprimento_m: safeNumber(p.comprimento_m),
      largura_m: safeNumber(p.largura_m),
      espessura_cm: safeNumber(p.espessura_cm),
      area_m2: safeNumber(p.area_m2),
      volume_m3: safeNumber(p.volume_m3),
      tonelagem: safeNumber(p.tonelagem),
    };
  });

  const producaoInconsistenciasClassificacaoRows = producaoRows.filter(
    (row: any) => isTipoRdoPavimentacao(row.tipo_rdo) && isTipoServicoInfra(row.tipo_servico),
  );

  const producaoPavimentacaoRows = producaoRows
    .filter((row: any) => isTipoRdoPavimentacao(row.tipo_rdo) && !isTipoServicoInfra(row.tipo_servico))
    .map((row: any) => {
      const { retrabalho, ...common } = row;
      return {
        ...common,
        faixa: row.faixa,
      };
    });

  const producaoInfraRows = producaoRows
    .filter((row: any) => isTipoRdoInfra(row.tipo_rdo))
    .map((row: any) => {
      const { faixa, ...common } = row;
      return {
        ...common,
        retrabalho: row.retrabalho,
        retrababalho: row.retrabalho,
      };
    });

  const equipamentosGeralRows = (equipamentosGeralResp.data || []).map((row: any) => {
    const horimetroInicial = safeNumber(row.meter_initial);
    const horimetroFinal = safeNumber(row.meter_final);
    const odometroInicial = safeNumber(row.odometer_initial);
    const odometroFinal = safeNumber(row.odometer_final);

    return {
      id: row.id,
      data: row.date,
      ogs: row.ogs_number || null,
      contratante: row.client_name || null,
      local: row.location_address || null,
      equipamento_tipo: row.equipment_type || null,
      equipamento_frota: row.equipment_fleet || null,
      operador: row.operator_name || null,
      turno: row.period || null,
      status_obra: row.work_status || null,
      horimetro_inicial: horimetroInicial,
      horimetro_final: horimetroFinal,
      horimetro_trabalhado: horimetroFinal > horimetroInicial ? Number((horimetroFinal - horimetroInicial).toFixed(2)) : 0,
      odometro_inicial: odometroInicial,
      odometro_final: odometroFinal,
      km_rodado: odometroFinal > odometroInicial ? Number((odometroFinal - odometroInicial).toFixed(2)) : 0,
    };
  });

  // RDO Técnico (WF Engenharia): motivo de dias sem produção, clima e ocorrências (somente enviados)
  const tecnicoResp = await sb
    .from("rdo_engenheiro")
    .select("id,data,engenheiro_id,ogs_id,ogs_number,equipe,status,houve_producao,motivo_sem_producao,outro_motivo_sem_producao,choveu,intensidade_chuva,houve_ocorrencia,descricao_ocorrencia,usina_atendeu,usina_nao_atendeu_motivo,meta_contratual_atingida,meta_contratual_motivo,meta_contratual_outro,observacoes,created_at,updated_at", { count: "exact" })
    .eq("company_id", companyId)
    .gte("data", start)
    .lte("data", end)
    .neq("status", "rascunho")
    .order("data", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + pageSize - 1);
  if (tecnicoResp.error) throw new Error(tecnicoResp.error.message);
  const tecnicoOgsIds = [...new Set((tecnicoResp.data || []).map((r: any) => r.ogs_id).filter(Boolean))];
  const tecnicoOgsResp = tecnicoOgsIds.length
    ? await sb.from("ogs_reference").select("id,ogs_number,client_name").eq("company_id", companyId).in("id", tecnicoOgsIds)
    : ({ data: [], error: null } as any);
  if (tecnicoOgsResp.error) throw new Error(tecnicoOgsResp.error.message);
  const tecnicoEngIds = [...new Set((tecnicoResp.data || []).map((r: any) => r.engenheiro_id).filter(Boolean))];
  const tecnicoEngResp = tecnicoEngIds.length
    ? await sb.from("profiles").select("user_id,nome_completo").in("user_id", tecnicoEngIds)
    : ({ data: [], error: null } as any);
  if (tecnicoEngResp.error) throw new Error(tecnicoEngResp.error.message);
  const tecnicoEngMap = new Map<string, string>((tecnicoEngResp.data || []).map((p: any) => [p.user_id, normalizeString(p.nome_completo)]));
  const tecnicoOgsMap = new Map<string, any>((tecnicoOgsResp.data || []).map((o: any) => [o.id, o]));
  const rdoTecnicoRows = (tecnicoResp.data || []).map((row: any) => {
    const ogs = tecnicoOgsMap.get(row.ogs_id);
    return {
      id: row.id,
      data: row.data,
      ogs: row.ogs_number || ogs?.ogs_number || null,
      contratante: ogs?.client_name || null,
      engenheiro_nome: tecnicoEngMap.get(row.engenheiro_id) || null,
      criado_por: tecnicoEngMap.get(row.engenheiro_id) || null,
      equipe: normalizeString(row.equipe) || null,
      status: row.status,
      houve_producao: row.houve_producao,
      motivo_sem_producao: row.houve_producao ? null : (row.motivo_sem_producao || null),
      motivo_outro: row.houve_producao ? null : (row.outro_motivo_sem_producao || null),
      choveu: row.choveu,
      intensidade_chuva: row.intensidade_chuva || null,
      houve_ocorrencia: row.houve_ocorrencia,
      descricao_ocorrencia: row.descricao_ocorrencia || null,
      usina_atendeu: row.usina_atendeu,
      usina_nao_atendeu_motivo: row.usina_nao_atendeu_motivo || null,
      meta_contratual_atingida: row.meta_contratual_atingida ?? null,
      meta_contratual_motivo: row.meta_contratual_atingida === false ? (row.meta_contratual_motivo || null) : null,
      meta_contratual_outro: row.meta_contratual_atingida === false ? (row.meta_contratual_outro || null) : null,
      observacoes: row.observacoes || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });

  const equipamentosRdoRows = (equipamentosRdoResp.data || []).map((row: any) => {
    const rdo = rdoMap.get(row.rdo_id);
    const ogs = obrasByNumberMap.get(rdo?.obra_nome);
    const equipamentoNome = normalizeString(row.tipo) || normalizeString(row.sub_tipo) || normalizeString(row.nome) || null;

    return {
      rdo_id: row.rdo_id,
      data_rdo: rdo?.data || null,
      ogs: rdo?.obra_nome || null,
      contratante: ogs?.client_name || null,
      local: localDoRdo(rdo),
      equipamento_id: row.id,
      frota: row.frota || null,
      equipamento: equipamentoNome,
      modelo_placa: normalizeString(row.nome) || normalizeString(row.sub_tipo) || null,
      empresa: row.empresa_dona || null,
    };
  });

  return {
    nome_api: "RDO-FREMIX",
    modulo: "ADM Engenharia",
    pagina: page,
    page_size: pageSize,
    filtro_tipo_rdo: tipoRdo || "TODOS",
    filtro_tipo_rdo_original: tipoRdoRaw || "TODOS",
    periodo: { start_date: start, end_date: end },
    secoes: {
      medicoes_terceiros: {
        total: medicoesResp.count ?? 0,
        rows: medicoesRows,
      },
      notas_fiscais_massa: {
        total: nfResp.count ?? 0,
        total_tonelagem: Number(nfRows.reduce((s: number, r: any) => s + safeNumber(r.tonelagem), 0).toFixed(2)),
        rows: nfRows,
      },
      notas_fiscais_concreto: {
        total: nfConcretoResp.count ?? 0,
        total_m3: Number(nfConcretoRows.reduce((s: number, r: any) => s + safeNumber(r.quantidade_m3), 0).toFixed(2)),
        rows: nfConcretoRows,
      },
      producao_rdos: {
        total: producaoResp.count ?? 0,
        total_area_m2: Number(producaoRows.reduce((s: number, r: any) => s + safeNumber(r.area_m2), 0).toFixed(2)),
        total_tonelagem: Number(producaoRows.reduce((s: number, r: any) => s + safeNumber(r.tonelagem), 0).toFixed(2)),
        rows: producaoRows,
      },
      producao_pavimentacao_rdos: {
        total: producaoPavimentacaoRows.length,
        total_area_m2: Number(producaoPavimentacaoRows.reduce((s: number, r: any) => s + safeNumber(r.area_m2), 0).toFixed(2)),
        total_tonelagem: Number(producaoPavimentacaoRows.reduce((s: number, r: any) => s + safeNumber(r.tonelagem), 0).toFixed(2)),
        rows: producaoPavimentacaoRows,
      },
      producao_infra_rdos: {
        total: producaoInfraRows.length,
        total_area_m2: Number(producaoInfraRows.reduce((s: number, r: any) => s + safeNumber(r.area_m2), 0).toFixed(2)),
        total_tonelagem: Number(producaoInfraRows.reduce((s: number, r: any) => s + safeNumber(r.tonelagem), 0).toFixed(2)),
        rows: producaoInfraRows,
      },
      producao_inconsistencias_classificacao: {
        total: producaoInconsistenciasClassificacaoRows.length,
        rows: producaoInconsistenciasClassificacaoRows,
      },
      equipamentos_modulo_geral: {
        total: equipamentosGeralResp.count ?? 0,
        rows: equipamentosGeralRows,
      },
      equipamentos_rdo: {
        total: equipamentosRdoResp.count ?? 0,
        rows: equipamentosRdoRows,
      },
      rdo_tecnico: {
        total: tecnicoResp.count ?? 0,
        total_sem_producao: rdoTecnicoRows.filter((r: any) => r.houve_producao === false).length,
        rows: rdoTecnicoRows,
      },
    },
  };
}

async function authenticate(
  sb: ReturnType<typeof createClient>,
  apiToken: string,
  companyId: string,
  reportKey: string,
): Promise<{ client: ApiClient | null; error?: string; status?: number }> {
  const apiKeyHash = await sha256Hex(apiToken);

  const { data: client, error } = await sb
    .from("wf_api_clients")
    .select("id,name,company_id,is_active,allowed_reports,rate_limit_per_minute")
    .eq("api_key_hash", apiKeyHash)
    .eq("company_id", companyId)
    .maybeSingle<ApiClient>();

  if (error) return { client: null, error: `Erro ao validar credencial: ${error.message}`, status: 500 };
  if (!client || !client.is_active) return { client: null, error: "Chave de API inválida ou inativa", status: 401 };

  const allowed = client.allowed_reports || [];
  if (allowed.length > 0 && !allowed.includes(reportKey)) {
    return { client: null, error: `Chave sem permissão para o relatório ${reportKey}`, status: 403 };
  }

  const windowStart = new Date(Date.now() - 60 * 1000).toISOString();
  const { count, error: rlError } = await sb
    .from("wf_api_access_logs")
    .select("id", { head: true, count: "exact" })
    .eq("client_id", client.id)
    .gte("created_at", windowStart);

  if (rlError) return { client: null, error: `Erro ao validar rate limit: ${rlError.message}`, status: 500 };

  const limit = client.rate_limit_per_minute || 60;
  if ((count ?? 0) >= limit) {
    return { client: null, error: `Rate limit excedido (${limit}/min)`, status: 429 };
  }

  return { client };
}

async function handleRdoSummary(sb: ReturnType<typeof createClient>, companyId: string, url: URL) {
  const start = url.searchParams.get("start_date")!;
  const end = url.searchParams.get("end_date")!;
  const obra = url.searchParams.get("obra");
  const turno = url.searchParams.get("turno");
  const status = url.searchParams.get("status");

  let q = sb
    .from("rdo_diarios")
    .select("id,data,obra_nome,tipo_rdo,turno,status_validacao,preenchido_por,encarregado", { count: "exact" })
    .eq("company_id", companyId)
    .gte("data", start)
    .lte("data", end)
    .order("data", { ascending: true });

  if (obra) q = q.ilike("obra_nome", `%${obra.trim()}%`);
  if (turno) q = q.eq("turno", turno);
  if (status) q = q.eq("status_validacao", status);
  else q = q.or(NON_DRAFT_RDO_FILTER);

  const { data, error, count } = await q;
  if (error) throw new Error(error.message);

  const grouped: Record<string, any> = {};
  for (const row of data || []) {
    const key = `${row.data}|${row.obra_nome}|${row.tipo_rdo}|${row.turno}`;
    if (!grouped[key]) {
      grouped[key] = {
        data: row.data,
        obra_nome: row.obra_nome,
        tipo_rdo: row.tipo_rdo,
        turno: row.turno,
        total_rdos: 0,
        enviados: 0,
        pendentes: 0,
      };
    }
    grouped[key].total_rdos += 1;
    if ((row.status_validacao || "").toLowerCase() === "aprovado") grouped[key].enviados += 1;
    else grouped[key].pendentes += 1;
  }

  return {
    total: count ?? 0,
    rows: Object.values(grouped),
  };
}

async function handleRdoDetails(sb: ReturnType<typeof createClient>, companyId: string, url: URL) {
  const start = url.searchParams.get("start_date")!;
  const end = url.searchParams.get("end_date")!;
  const obra = url.searchParams.get("obra");
  const encarregado = url.searchParams.get("encarregado");
  const engenheiro = url.searchParams.get("engenheiro_responsavel");
  const status = url.searchParams.get("status");
  const { page, pageSize, offset } = parsePage(url);

  let q = sb
    .from("rdo_diarios")
    .select(
      "id,data,obra_nome,local,tipo_rdo,turno,clima,preenchido_por,encarregado,engenheiro_responsavel,status_validacao,validado_em,observacoes_gerais",
      { count: "exact" },
    )
    .eq("company_id", companyId)
    .gte("data", start)
    .lte("data", end)
    .order("data", { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (obra) q = q.ilike("obra_nome", `%${obra.trim()}%`);
  if (encarregado) q = q.ilike("encarregado", `%${encarregado.trim()}%`);
  if (engenheiro) q = q.ilike("engenheiro_responsavel", `%${engenheiro.trim()}%`);
  if (status) q = q.eq("status_validacao", status);
  else q = q.or(NON_DRAFT_RDO_FILTER);

  const { data, error, count } = await q;
  if (error) throw new Error(error.message);

  return { total: count ?? 0, page, page_size: pageSize, rows: data || [] };
}

async function handleEquipamentosUtilizacao(sb: ReturnType<typeof createClient>, companyId: string, url: URL) {
  const start = url.searchParams.get("start_date")!;
  const end = url.searchParams.get("end_date")!;
  const categoria = url.searchParams.get("categoria");
  const tipo = url.searchParams.get("tipo");
  const frota = url.searchParams.get("frota");
  const obra = url.searchParams.get("obra");

  const { data: rdos, error: rdoErr } = await sb
    .from("rdo_diarios")
    .select("id,data,obra_nome")
    .eq("company_id", companyId)
    .gte("data", start)
    .lte("data", end)
    .or(NON_DRAFT_RDO_FILTER);
  if (rdoErr) throw new Error(rdoErr.message);
  if (!rdos?.length) return { total: 0, rows: [] };

  const rdoIds = rdos.map((r: any) => r.id);
  const rdoMap = new Map<string, any>(rdos.map((r: any) => [r.id, r]));

  let eqQuery = sb
    .from("rdo_equipamentos")
    .select("id,rdo_id,frota,categoria,tipo,sub_tipo,empresa_dona")
    .eq("company_id", companyId)
    .in("rdo_id", rdoIds);

  if (categoria) eqQuery = eqQuery.eq("categoria", categoria);
  if (tipo) eqQuery = eqQuery.eq("tipo", tipo);
  if (frota) eqQuery = eqQuery.eq("frota", frota);

  const { data: equipamentos, error: eqErr } = await eqQuery;
  if (eqErr) throw new Error(eqErr.message);

  const grouped: Record<string, any> = {};
  for (const row of equipamentos || []) {
    const rdo = rdoMap.get(row.rdo_id);
    if (!rdo) continue;
    if (obra && !(rdo.obra_nome || "").toLowerCase().includes(obra.toLowerCase())) continue;

    const key = `${row.frota}|${row.categoria}|${row.tipo}|${row.sub_tipo}|${row.empresa_dona}`;
    if (!grouped[key]) {
      grouped[key] = {
        frota: row.frota,
        categoria: row.categoria,
        tipo: row.tipo,
        sub_tipo: row.sub_tipo,
        empresa_dona: row.empresa_dona,
        dias_com_lancamento: new Set<string>(),
        total_lancamentos: 0,
      };
    }
    grouped[key].total_lancamentos += 1;
    grouped[key].dias_com_lancamento.add(rdo.data);
  }

  const rows = Object.values(grouped).map((g: any) => ({
    frota: g.frota,
    categoria: g.categoria,
    tipo: g.tipo,
    sub_tipo: g.sub_tipo,
    empresa_dona: g.empresa_dona,
    total_lancamentos: g.total_lancamentos,
    dias_com_lancamento: g.dias_com_lancamento.size,
  }));

  return { total: rows.length, rows };
}

async function handleAbastecimentoConsumo(sb: ReturnType<typeof createClient>, companyId: string, url: URL) {
  const start = url.searchParams.get("start_date")!;
  const end = url.searchParams.get("end_date")!;
  const frota = url.searchParams.get("frota");
  const comboio = url.searchParams.get("comboio_fleet");

  let q = sb
    .from("abastecimentos")
    .select("id,data,equipment_fleet,equipment_type,litros,comboio_fleet,fornecedor,ogs", { count: "exact" })
    .eq("company_id", companyId)
    .gte("data", start)
    .lte("data", end)
    .order("data", { ascending: false });

  if (frota) q = q.eq("equipment_fleet", frota);
  if (comboio) q = q.eq("comboio_fleet", comboio);

  const { data, error, count } = await q;
  if (error) throw new Error(error.message);

  const totalLitros = (data || []).reduce((sum: number, row: any) => sum + safeNumber(row.litros), 0);

  const comboios = [...new Set((data || []).map((r: any) => r.comboio_fleet).filter(Boolean))];
  let saldos: any[] = [];
  if (comboios.length > 0) {
    const { data: saldoData, error: saldoErr } = await sb
      .from("comboio_saldo")
      .select("comboio_fleet,saldo_atual,updated_at")
      .eq("company_id", companyId)
      .in("comboio_fleet", comboios);
    if (saldoErr) throw new Error(saldoErr.message);
    saldos = saldoData || [];
  }

  return {
    total: count ?? 0,
    total_litros: Number(totalLitros.toFixed(2)),
    saldos_comboio: saldos,
    rows: data || [],
  };
}

async function handleProducao(
  sb: ReturnType<typeof createClient>,
  companyId: string,
  url: URL,
  tipoRdo: "INFRAESTRUTURA" | "CAUQ",
) {
  const start = url.searchParams.get("start_date")!;
  const end = url.searchParams.get("end_date")!;
  const obra = url.searchParams.get("obra");
  const servico = url.searchParams.get("tipo_servico");
  const { page, pageSize, offset } = parsePage(url);

  let rdoQ = sb
    .from("rdo_diarios")
    .select("id,data,obra_nome,preenchido_por,encarregado", { count: "exact" })
    .eq("company_id", companyId)
    .eq("tipo_rdo", tipoRdo)
    .gte("data", start)
    .lte("data", end)
    .or(NON_DRAFT_RDO_FILTER);

  if (obra) rdoQ = rdoQ.ilike("obra_nome", `%${obra.trim()}%`);

  const { data: rdos, error: rdoErr, count } = await rdoQ;
  if (rdoErr) throw new Error(rdoErr.message);
  if (!rdos?.length) return { total: 0, page, page_size: pageSize, rows: [] };

  const rdoIds = rdos.map((r: any) => r.id);
  const rdoMap = new Map<string, any>(rdos.map((r: any) => [r.id, r]));

  let prodQ = sb
    .from("rdo_producao")
    .select("id,rdo_id,tipo_servico,sentido,sentido_faixa,comprimento_m,largura_m,espessura_cm,area_m2,volume_m3,tonelagem")
    .eq("company_id", companyId)
    .in("rdo_id", rdoIds)
    .range(offset, offset + pageSize - 1);

  if (servico) prodQ = prodQ.ilike("tipo_servico", `%${servico.trim()}%`);

  const { data: prods, error: prodErr } = await prodQ;
  if (prodErr) throw new Error(prodErr.message);

  const ogsNumbers = [...new Set(rdos.map((r: any) => r.obra_nome).filter(Boolean))];
  const { data: ogs } = await sb
    .from("ogs_reference")
    .select("ogs_number,location_address")
    .eq("company_id", companyId)
    .in("ogs_number", ogsNumbers);
  const ogsMap = new Map((ogs || []).map((o: any) => [o.ogs_number, o.location_address]));

  const rows = (prods || []).map((p: any) => {
    const rdo = rdoMap.get(p.rdo_id);
    return {
      id: p.id,
      data: rdo?.data,
      obra_nome: rdo?.obra_nome,
      local: ogsMap.get(rdo?.obra_nome) || null,
      apontador: rdo?.preenchido_por || rdo?.encarregado || null,
      tipo_servico: p.tipo_servico,
      sentido_faixa: p.sentido_faixa || p.sentido,
      comprimento_m: safeNumber(p.comprimento_m),
      largura_m: safeNumber(p.largura_m),
      espessura_cm: safeNumber(p.espessura_cm),
      area_m2: safeNumber(p.area_m2),
      volume_m3: safeNumber(p.volume_m3),
      tonelagem: safeNumber(p.tonelagem),
    };
  });

  return { total: count ?? 0, page, page_size: pageSize, rows };
}

async function handleTransportesPerformance(sb: ReturnType<typeof createClient>, companyId: string, url: URL) {
  const start = url.searchParams.get("start_date")!;
  const end = url.searchParams.get("end_date")!;
  const frota = url.searchParams.get("frota");
  const { page, pageSize, offset } = parsePage(url);

  let q = sb
    .from("equipment_diaries")
    .select("id,date,equipment_fleet,operator_name,period,odometer_initial,odometer_final,attachment_type", { count: "exact" })
    .eq("company_id", companyId)
    .eq("equipment_type", "Carreta")
    .gte("date", start)
    .lte("date", end)
    .order("date", { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (frota) q = q.ilike("equipment_fleet", `%${frota.trim()}%`);

  const { data: diaries, error, count } = await q;
  if (error) throw new Error(error.message);

  if (!diaries?.length) return { total: 0, page, page_size: pageSize, rows: [] };

  const diaryIds = diaries.map((d: any) => d.id);
  const { data: entries, error: entryErr } = await sb
    .from("equipment_time_entries")
    .select("id,diary_id,start_time,end_time,activity,origin,destination,ogs_destination")
    .eq("company_id", companyId)
    .in("diary_id", diaryIds);
  if (entryErr) throw new Error(entryErr.message);

  const countByDiary: Record<string, number> = {};
  for (const e of entries || []) {
    countByDiary[e.diary_id] = (countByDiary[e.diary_id] || 0) + 1;
  }

  const rows = (diaries || []).map((d: any) => {
    const kmIni = safeNumber(d.odometer_initial);
    const kmFim = safeNumber(d.odometer_final);
    return {
      id: d.id,
      data: d.date,
      frota: d.equipment_fleet,
      operador: d.operator_name,
      turno: d.period,
      prancha: d.attachment_type,
      km_inicial: kmIni,
      km_final: kmFim,
      km_percorrido: kmFim > kmIni ? Number((kmFim - kmIni).toFixed(2)) : 0,
      total_viagens: countByDiary[d.id] || 0,
    };
  });

  return { total: count ?? 0, page, page_size: pageSize, rows };
}

async function insertAccessLog(
  sb: ReturnType<typeof createClient>,
  payload: {
    clientId?: string | null;
    companyId: string;
    reportKey: string;
    statusCode: number;
    durationMs: number;
    rowCount?: number;
    requestPath: string;
    query: Record<string, string>;
    errorMessage?: string;
  },
) {
  await sb.from("wf_api_access_logs").insert({
    client_id: payload.clientId,
    company_id: payload.companyId,
    report_key: payload.reportKey,
    status_code: payload.statusCode,
    duration_ms: payload.durationMs,
    row_count: payload.rowCount ?? null,
    request_path: payload.requestPath,
    query: payload.query,
    error_message: payload.errorMessage ?? null,
  });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "GET") {
    return jsonResponse(405, { error: "Método não suportado. Use GET." });
  }

  const startedAt = Date.now();
  const url = new URL(req.url);
  const reportKey = normalizeReportKey(url);
  const companyId = url.searchParams.get("company_id")?.trim() || "";

  const requestQuery: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    requestQuery[key] = value;
  });

  if (!companyId) return jsonResponse(400, { error: "Parâmetro obrigatório: company_id" });
  if (!reportKey || !REPORT_KEYS.has(reportKey)) {
    return jsonResponse(404, { error: "Relatório não encontrado", available_reports: [...REPORT_KEYS] });
  }

  const startDate = url.searchParams.get("start_date");
  const endDate = url.searchParams.get("end_date");
  const a = parseDate(startDate);
  const b = parseDate(endDate);
  if (!a || !b) return jsonResponse(400, { error: "Parâmetros obrigatórios: start_date e end_date (YYYY-MM-DD)" });

  if (daysBetween(a, b) > MAX_RANGE_DAYS) {
    return jsonResponse(400, { error: `Janela de consulta excedida. Máximo permitido: ${MAX_RANGE_DAYS} dias` });
  }

  const apiKey = req.headers.get("x-api-key")?.trim() || "";
  if (!apiKey) return jsonResponse(401, { error: "Header obrigatório: x-api-key" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sb = createClient(supabaseUrl, serviceRole);

  const auth = await authenticate(sb, apiKey, companyId, reportKey);
  if (auth.error || !auth.client) {
    await insertAccessLog(sb, {
      companyId,
      reportKey,
      statusCode: auth.status ?? 401,
      durationMs: Date.now() - startedAt,
      requestPath: url.pathname,
      query: requestQuery,
      errorMessage: auth.error,
    }).catch(() => null);
    return jsonResponse(auth.status ?? 401, { error: auth.error });
  }

  let statusCode = 200;
  let responseRows = 0;

  try {
    let result: any;

    switch (reportKey) {
      case "rdo-fremix":
        result = await handleRdoFremix(sb, companyId, url);
        break;
      case "rdo/summary":
        result = await handleRdoSummary(sb, companyId, url);
        break;
      case "rdo/details":
        result = await handleRdoDetails(sb, companyId, url);
        break;
      case "equipamentos/utilizacao":
        result = await handleEquipamentosUtilizacao(sb, companyId, url);
        break;
      case "abastecimento/consumo":
        result = await handleAbastecimentoConsumo(sb, companyId, url);
        break;
      case "producao/infra":
        result = await handleProducao(sb, companyId, url, "INFRAESTRUTURA");
        break;
      case "producao/pavimentacao":
        result = await handleProducao(sb, companyId, url, "CAUQ");
        break;
      case "transportes/performance":
        result = await handleTransportesPerformance(sb, companyId, url);
        break;
      default:
        statusCode = 404;
        result = { error: "Relatório não suportado" };
        break;
    }

    responseRows = Array.isArray(result?.rows) ? result.rows.length : 0;

    await sb
      .from("wf_api_clients")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", auth.client.id);

    await insertAccessLog(sb, {
      clientId: auth.client.id,
      companyId,
      reportKey,
      statusCode,
      durationMs: Date.now() - startedAt,
      rowCount: responseRows,
      requestPath: url.pathname,
      query: requestQuery,
    }).catch(() => null);

    return jsonResponse(statusCode, {
      meta: {
        report: reportKey,
        company_id: companyId,
        generated_at: new Date().toISOString(),
        duration_ms: Date.now() - startedAt,
      },
      data: result,
    });
  } catch (err: any) {
    statusCode = 500;

    await insertAccessLog(sb, {
      clientId: auth.client.id,
      companyId,
      reportKey,
      statusCode,
      durationMs: Date.now() - startedAt,
      requestPath: url.pathname,
      query: requestQuery,
      errorMessage: err?.message || "Erro interno",
    }).catch(() => null);

    return jsonResponse(500, {
      error: "Falha ao processar relatório",
      detail: err?.message || "Erro interno",
    });
  }
});
