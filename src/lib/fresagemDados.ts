/**
 * Carga única dos dados de fresagem (relatório Produção de Fresagem e Dashboard de Fresagem).
 * - RDO: trechos com serviço FRESAGEM (rascunho fora) + fresadoras listadas nos equipamentos do RDO.
 * - Diário da fresadora: frentes fresadas, horímetro, litros lançados no diário e (completo) trocas de bits.
 * - WF Abastecimento (completo): abastecimentos das fresadoras no período.
 */
import { supabase } from "@/integrations/supabase/client";
import { buscarPorIds, buscarTodasPaginas } from "@/lib/supabaseLotes";
import { normFrota, numeroOgs, type DiarioFresadora, type RdoFresagem } from "@/lib/fresagemConferencia";

export type BitTroca = { marca: string | null; quantidade: number; estado: string | null; horimetro: string | null };

export type DiarioFresadoraCompleto = DiarioFresadora & {
  horimetroInicial: number | null;
  horimetroFinal: number | null;
  litrosDiario: number | null;
  bits: BitTroca[];
};

export type AbastecimentoFresadora = {
  id: string;
  data: string;
  hora: string | null;
  frota: string;
  litros: number;
  horimetro: number | null;
  fonte: string | null;
  comboio: string | null;
  ogs: string | null;
};

export type DadosFresagem = {
  rdos: RdoFresagem[];
  diarios: DiarioFresadoraCompleto[];
  abastecimentos: AbastecimentoFresadora[];
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export async function carregarFresagem(
  companyId: string,
  ini: string,
  fim: string,
  opts: { completo?: boolean } = {},
): Promise<DadosFresagem> {
  const sb = supabase as any;

  // 1) Trechos de FRESAGEM dos RDOs do período (rascunho fica fora).
  // Sem ORDER BY os trechos vêm na ordem em que foram lançados (rdo_producao não tem created_at e o id é UUID aleatório);
  // só ordena por id quando precisa paginar (mais de 1.000 trechos no período).
  const consultaProd = (ordenar: boolean) => (de: number, ate: number) => {
    let q = sb.from("rdo_producao")
      .select("id, rdo_id, comprimento_m, largura_m, espessura_cm, area_m2, estaca_inicial, estaca_final, rdo_diarios!inner(id, data, turno, obra_nome, local, status_validacao, preenchido_por, encarregado, equipe, company_id)", { count: "exact" })
      .ilike("tipo_servico", "%FRESA%")
      .eq("rdo_diarios.company_id", companyId)
      .gte("rdo_diarios.data", ini)
      .lte("rdo_diarios.data", fim);
    if (ordenar) q = q.order("id");
    return q.range(de, ate);
  };
  const primeira = await consultaProd(false)(0, 999);
  if (primeira.error) throw primeira.error;
  const prods: any[] = (primeira.count ?? 0) > (primeira.data?.length ?? 0)
    ? await buscarTodasPaginas<any>(consultaProd(true))
    : primeira.data || [];

  const rdoMap = new Map<string, RdoFresagem>();
  for (const p of prods) {
    const rd = p.rdo_diarios;
    if (!rd || String(rd.status_validacao || "").toLowerCase() === "rascunho") continue;
    let r = rdoMap.get(rd.id);
    if (!r) {
      r = {
        rdoId: rd.id, data: rd.data, turno: rd.turno || null, ogs: rd.obra_nome || null, status: rd.status_validacao || null,
        apontador: rd.preenchido_por || rd.encarregado || null, equipe: rd.equipe || null, encarregado: rd.encarregado || null,
        local: rd.local || null, trechos: [], frotas: [],
      };
      rdoMap.set(rd.id, r);
    }
    r.trechos.push({
      comprimento: num(p.comprimento_m), largura: num(p.largura_m), espessura: num(p.espessura_cm), area: num(p.area_m2),
      estacaInicial: p.estaca_inicial || null, estacaFinal: p.estaca_final || null,
    });
  }

  // 2) Fresadoras listadas nos equipamentos desses RDOs
  const equips = await buscarPorIds<any>([...rdoMap.keys()], (lote) =>
    sb.from("rdo_equipamentos").select("rdo_id, frota", { count: "exact" }).in("rdo_id", lote).ilike("categoria", "FRESA%"));
  for (const e of equips) {
    const r = rdoMap.get(e.rdo_id);
    const f = String(e.frota || "").trim();
    if (r && f && !r.frotas.some((x) => normFrota(x) === normFrota(f))) r.frotas.push(f);
  }

  // 3) Diários de fresadora do período, com as frentes fresadas
  const dias = await buscarTodasPaginas<any>((de, ate) =>
    sb.from("equipment_diaries")
      .select("id, date, equipment_fleet, ogs_number, period, work_status, operator_name, operator_solo, meter_initial, meter_final, fuel_liters, equipment_production_areas(length_m, width_m, thickness_cm, m2)", { count: "exact" })
      .eq("company_id", companyId)
      .ilike("equipment_type", "%fresad%")
      .or("status.is.null,status.neq.rascunho")
      .gte("date", ini)
      .lte("date", fim)
      .order("id")
      .range(de, ate));

  const diarios: DiarioFresadoraCompleto[] = dias.map((d: any) => ({
    diarioId: d.id,
    data: d.date,
    frota: String(d.equipment_fleet || "").trim(),
    ogs: d.ogs_number || null,
    periodo: d.period || null,
    situacao: d.work_status || null,
    operador: d.operator_name || null,
    operadorSolo: d.operator_solo || null,
    frentes: (d.equipment_production_areas || []).map((a: any) => ({
      comprimento: num(a.length_m), largura: num(a.width_m), espessura: num(a.thickness_cm), m2: num(a.m2),
    })),
    horimetroInicial: num(d.meter_initial),
    horimetroFinal: num(d.meter_final),
    litrosDiario: num(d.fuel_liters),
    bits: [],
  }));

  if (!opts.completo) return { rdos: [...rdoMap.values()], diarios, abastecimentos: [] };

  // 4) Trocas de bits lançadas nos diários (bit_entries não tem FK para o diário: busca por lote de ids)
  const porId = new Map(diarios.map((d) => [d.diarioId, d]));
  const bits = await buscarPorIds<any>([...porId.keys()], (lote) =>
    sb.from("bit_entries").select("diary_id, brand, quantity, status, horimeter", { count: "exact" }).in("diary_id", lote));
  for (const b of bits) {
    porId.get(b.diary_id)?.bits.push({
      marca: b.brand || null, quantidade: Number(b.quantity) || 0, estado: b.status || null, horimetro: b.horimeter || null,
    });
  }

  // 4b) Cliente da OGS (título do Dashboard de Fresagem). Só enfeita o título: se não ler, segue sem cliente.
  try {
    const ogsRef = await buscarTodasPaginas<any>((de, ate) =>
      sb.from("ogs_reference").select("id, ogs_number, client_name", { count: "exact" }).eq("company_id", companyId).order("id").range(de, ate));
    const clientePorOgs = new Map<string, string>();
    for (const o of ogsRef) {
      const k = numeroOgs(o.ogs_number);
      const c = String(o.client_name || "").trim();
      if (k && c && !clientePorOgs.has(k)) clientePorOgs.set(k, c);
    }
    for (const r of rdoMap.values()) r.cliente = clientePorOgs.get(numeroOgs(r.ogs)) || null;
  } catch (e) {
    console.warn("[Fresagem] cliente da OGS não carregado", e);
  }

  // 5) Abastecimentos das fresadoras no WF Abastecimento (frotas do cadastro + frotas com diário)
  const { data: cad, error: cadErr } = await sb.from("equipamentos").select("frota")
    .eq("company_id", companyId).or("tipo.ilike.*fresad*,categoria_rdo.ilike.FRESA*");
  if (cadErr) throw cadErr;
  const frotasBrutas = [...new Set([...(cad || []).map((e: any) => String(e.frota || "").trim()), ...diarios.map((d) => d.frota)].filter(Boolean))];
  const frotasNorm = new Set(frotasBrutas.map(normFrota));
  const filtroFrota = frotasBrutas.length
    ? `equipment_type.ilike.*fresad*,equipment_fleet.in.(${frotasBrutas.map((f) => `"${f.replace(/"/g, "")}"`).join(",")})`
    : "equipment_type.ilike.*fresad*";
  const abast = await buscarTodasPaginas<any>((de, ate) =>
    sb.from("abastecimentos")
      .select("id, data, hora, litros, fonte, equipment_fleet, equipment_type, horimetro, comboio_fleet, ogs", { count: "exact" })
      .eq("company_id", companyId)
      .gte("data", ini)
      .lte("data", fim)
      .or(filtroFrota)
      .order("data", { ascending: false })
      .order("id")
      .range(de, ate));

  const abastecimentos: AbastecimentoFresadora[] = abast
    .filter((a: any) => frotasNorm.has(normFrota(a.equipment_fleet)) || /fresad/i.test(String(a.equipment_type || "")))
    .map((a: any) => ({
      id: a.id, data: a.data, hora: a.hora || null, frota: String(a.equipment_fleet || "").trim(), litros: num(a.litros) ?? 0,
      horimetro: num(a.horimetro), fonte: a.fonte || null, comboio: a.comboio_fleet || null, ogs: a.ogs || null,
    }));

  return { rdos: [...rdoMap.values()], diarios, abastecimentos };
}
