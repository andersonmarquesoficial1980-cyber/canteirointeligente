import { sanitizeNotaFiscalNumero } from "@/lib/nf";
import { equipamentoGravavel } from "@/lib/rdoEquipamentoLista";
import { caminhoesDoRdo, chaveFrota, ehPequenoPorte } from "@/lib/rdoKitCaminhao";

/**
 * Regra única do que cada bloco do RDO grava no banco.
 * Usada no envio com internet (RdoForm) e na fila offline (useOfflineSync), para os dois não divergirem.
 */
export type DadosRdo = {
  tipoRdo: string;
  semNota?: boolean;
  semProducao?: boolean;
  semEquipamentos?: boolean;
  semEquipeCampo?: boolean;
  /** Folga/Cancelou nunca grava horário (RH compara com o Ponto Mais). */
  semOperacao?: boolean;
  infraProducao?: any[];
  producaoCauq?: { trechos?: any[] };
  sinalizacoesHorizontais?: any[];
  informacoesDmt?: { dmt_usina_km?: string; dmt_canteiro_km?: string };
  equipamentos?: any[];
  equipamentosPatio?: any[];
  nfMassa?: any[];
  nfConcreto?: any[];
  efetivo?: any[];
  globalEntrada?: string;
  globalSaida?: string;
  terceiros?: { empresa_id: string; empresa_nome: string; funcionario_id: string; funcionario_nome: string }[];
  nfInsumos?: any[];
  teveUsinagem?: boolean;
  totalUsinado?: string;
  atividadesCanteiro?: string;
  pvData?: Record<string, any>;
};

export type LinhasTabela = { tabela: string; escopo: string; linhas: Record<string, unknown>[] };

/** Tabelas filhas substituídas a cada gravação. */
export const TABELAS_FILHAS = [
  "rdo_efetivo", "rdo_producao", "rdo_equipamentos", "rdo_nf_massa", "rdo_nf_concreto",
  "rdo_efetivo_terceiros", "rdo_sinalizacao_horizontal", "rdo_informacoes_dmt",
] as const;

const cheio = (v: unknown) => String(v ?? "").trim() !== "";
const num = (v: unknown): number | null => {
  const n = cheio(v) ? parseFloat(String(v).replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
};
const arred = (n: number, casas: number) => Math.round(n * 10 ** casas) / 10 ** casas;
const algum = (linha: any, campos: string[]) => campos.some((c) => !!linha?.[c]);

/** Remove repetidas pelo conteúdo, como fazem os índices de proteção do banco. */
function semRepetidas(linhas: Record<string, unknown>[]) {
  const vistas = new Set<string>();
  return linhas.filter(({ caminhao_frota: _, ...linha }) => {
    const chave = JSON.stringify(Object.values(linha).map((v) => (typeof v === "string" ? v.trim().toUpperCase() : v ?? "")));
    if (vistas.has(chave)) return false;
    vistas.add(chave);
    return true;
  });
}

export function montarLinhasRdo(rdoId: string, companyId: string | null, d: DadosRdo): LinhasTabela[] {
  const base = { rdo_id: rdoId, company_id: companyId };
  const infra = d.tipoRdo === "INFRAESTRUTURA";
  const cauq = d.tipoRdo === "CAUQ";
  const saida: LinhasTabela[] = [];
  const incluir = (tabela: string, linhas: Record<string, unknown>[], escopo = tabela) => {
    // Sinalizações iguais podem ser lançamentos distintos; nas demais o banco recusa repetição.
    const unicas = tabela === "rdo_sinalizacao_horizontal" ? linhas : semRepetidas(linhas);
    if (unicas.length) saida.push({ tabela, escopo, linhas: unicas });
  };

  if (infra && !d.semProducao) {
    incluir("rdo_producao", (d.infraProducao || [])
      .filter((p) => algum(p, ["tipo_servico", "sentido", "estaca_inicial", "estaca_final", "comprimento_m", "largura_m", "espessura_cm"]))
      .map((p) => {
        const comp = num(p.comprimento_m), larg = num(p.largura_m), esp = num(p.espessura_cm);
        const area = comp && larg ? arred(comp * larg, 2) : null;
        return {
          ...base,
          tipo_servico: p.tipo_servico || null,
          sentido: p.sentido || null,
          sentido_faixa: p.sentido || null,
          faixa: null,
          estaca_inicial: p.estaca_inicial || null,
          estaca_final: p.estaca_final || null,
          km_inicial: num(p.estaca_inicial),
          km_final: num(p.estaca_final),
          comprimento_m: comp,
          largura_m: larg,
          espessura_cm: esp,
          area_m2: area,
          volume_m3: area && esp ? arred(area * (esp / 100), 3) : null,
          is_retrabalho: !!p.is_retrabalho,
        };
      }), "rdo_producao.infra");
  }

  if (cauq && !d.semProducao) {
    incluir("rdo_producao", (d.producaoCauq?.trechos || [])
      .filter((t) => algum(t, ["tipo_servico", "sentido", "faixa", "estaca_inicial", "estaca_final", "comprimento_m", "largura_m", "espessura_m", "densidade", "observacoes"]))
      .map((t) => {
        const comp = num(t.comprimento_m), larg = num(t.largura_m), esp = num(t.espessura_m), dens = num(t.densidade);
        const area = comp && larg ? arred(comp * larg, 2) : null;
        const volume = area && esp ? (area * esp) / 100 : null;
        return {
          ...base,
          tipo_servico: t.tipo_servico || null,
          sentido: t.sentido || null,
          faixa: t.faixa || null,
          sentido_faixa: [t.sentido, t.faixa].filter(Boolean).join(" - ") || null,
          estaca_inicial: t.estaca_inicial || null,
          estaca_final: t.estaca_final || null,
          km_inicial: num(t.estaca_inicial),
          km_final: num(t.estaca_final),
          comprimento_m: comp,
          largura_m: larg,
          espessura_cm: esp,
          area_m2: area,
          densidade: dens,
          volume_m3: volume === null ? null : arred(volume, 2),
          tonelagem: volume && dens ? arred(volume * dens, 2) : null,
          observacoes: t.observacoes || null,
        };
      }), "rdo_producao.cauq");
  }

  if (cauq) {
    // Independe de "Sem Produção": a equipe pode ter feito só sinalização no dia.
    incluir("rdo_sinalizacao_horizontal", (d.sinalizacoesHorizontais || [])
      .filter((s) => s && Object.entries(s).some(([k, v]) => k !== "id" && cheio(v)))
      .map((s) => ({
        ...base,
        tipo: s.tipo || null,
        sentido: s.sentido || null,
        faixa: s.faixa || null,
        estaca_inicial: s.estaca_inicial || null,
        estaca_final: s.estaca_final || null,
        quantidade: num(s.quantidade),
        comprimento_m: num(s.comprimento_m),
        largura_m: num(s.largura_m),
        quantidade_taxas: num(s.quantidade_taxas),
      })));
    const dmt = d.informacoesDmt || {};
    if (cheio(dmt.dmt_usina_km) || cheio(dmt.dmt_canteiro_km)) {
      incluir("rdo_informacoes_dmt", [{ ...base, dmt_usina_km: num(dmt.dmt_usina_km), dmt_canteiro_km: num(dmt.dmt_canteiro_km) }]);
    }
  }

  // O vínculo só vale se o caminhão também estiver neste RDO.
  const caminhoes = caminhoesDoRdo(d.equipamentos || []);
  const caminhaoDe = (e: any) => (ehPequenoPorte(e) && caminhoes.find((c) => chaveFrota(c) === chaveFrota(e.caminhao))) || null;
  // Coluna só enviada quando há vínculo: RDO comum não depende da migração do kit.
  const temKit = (d.equipamentos || []).some(caminhaoDe);
  // company_id de rdo_equipamentos é preenchido por gatilho no banco.
  incluir("rdo_equipamentos", d.tipoRdo === "PATIO"
    ? (d.equipamentosPatio || []).filter((e) => e.frota).map((e) => ({
        rdo_id: rdoId, frota: e.frota, categoria: "PATIO", sub_tipo: e.status_patio || null, tipo: e.tipo || null,
        nome: e.nome || null, patrimonio: null, empresa_dona: e.observacao || null,
      }))
    : d.semEquipamentos ? [] : (d.equipamentos || []).filter(equipamentoGravavel).map((e) => ({
        rdo_id: rdoId, frota: e.frota || null, categoria: e.categoria || null, sub_tipo: e.subTipo || null, tipo: e.tipo || null,
        nome: e.nome || null, patrimonio: e.patrimonio || null, empresa_dona: e.empresa_dona || null,
        ...(temKit ? { caminhao_frota: caminhaoDe(e) } : {}),
      })));

  incluir("rdo_nf_massa", d.semNota ? [] : (d.nfMassa || []).filter((n) => n.nf || n.placa || n.tonelagem).map((n) => ({
    ...base,
    nf: sanitizeNotaFiscalNumero(n.nf) || null,
    placa: n.placa || null,
    usina: n.usina || null,
    tonelagem: num(n.tonelagem),
    tipo_material: n.tipo_material === "Outro" ? (n.tipo_material_outro?.trim() || "Outro") : (n.tipo_material?.trim() || null),
  })));

  incluir("rdo_nf_concreto", !infra ? [] : (d.nfConcreto || [])
    .filter((n) => algum(n, ["nf", "quantidade_m3", "tipo_concreto", "fornecedor", "foto_url"]))
    .map((n) => ({
      ...base,
      nf: sanitizeNotaFiscalNumero(n.nf) || null,
      quantidade_m3: num(n.quantidade_m3),
      tipo_concreto: n.tipo_concreto || null,
      fornecedor: n.fornecedor || null,
      foto_url: n.foto_url || null,
    })));

  incluir("rdo_efetivo", d.semEquipeCampo ? [] : (d.efetivo || []).filter((e) => e.funcao).map((e) => ({
    ...base,
    funcao: e.funcao,
    nome: e.nome || null,
    matricula: e.matricula || null,
    quantidade: 1,
    entrada: d.semOperacao ? null : (e.entrada || d.globalEntrada || null),
    saida: d.semOperacao ? null : (e.saida || d.globalSaida || null),
    employee_id: e.employee_id && !(e.nome || "").includes("|||") ? e.employee_id : null,
  })));

  incluir("rdo_efetivo_terceiros", (d.terceiros || []).map((t) => ({
    rdo_id: rdoId, empresa_id: t.empresa_id, empresa_nome: t.empresa_nome, funcionario_id: t.funcionario_id, funcionario_nome: t.funcionario_nome,
  })));

  return saida;
}

/** Caminho inverso da gravação do pátio: `sub_tipo` guarda a situação e `empresa_dona`, a observação. */
export function lerEquipamentosPatio(linhas: any[]) {
  return linhas.map((e) => ({
    id: e.id as string,
    categoria: String(e.tipo || "").trim(),
    frota: e.frota || "",
    nome: e.nome || "",
    tipo: e.tipo || "",
    status_patio: e.sub_tipo || "Disposição",
    observacao: e.empresa_dona || "",
  }));
}

/** Campos do Canteiro e do PV, em tabelas próprias (migração de complementos do RDO). */
export function montarComplementosRdo(rdoId: string, companyId: string | null, d: DadosRdo) {
  const base = { rdo_id: rdoId, company_id: companyId };
  const insumos = d.tipoRdo !== "CANTEIRO" ? [] : (d.nfInsumos || [])
    .filter((n) => algum(n, ["nf", "fornecedor", "material", "quantidade"]))
    .map((n) => ({
      ...base, nf: sanitizeNotaFiscalNumero(n.nf) || null, fornecedor: n.fornecedor || null, material: n.material || null,
      quantidade: n.quantidade || null, foto_url: n.photo_url || null,
    }));
  let complemento: Record<string, unknown> | null = null;
  if (d.tipoRdo === "CANTEIRO" && (d.teveUsinagem || cheio(d.atividadesCanteiro))) {
    complemento = {
      ...base, teve_usinagem: !!d.teveUsinagem,
      total_usinado_ton: d.teveUsinagem ? num(d.totalUsinado) : null,
      atividades_canteiro: d.teveUsinagem ? null : (d.atividadesCanteiro || null),
      pv: null,
    };
  } else if (d.tipoRdo === "PV" && d.pvData) {
    complemento = { ...base, teve_usinagem: null, total_usinado_ton: null, atividades_canteiro: null, pv: d.pvData };
  }
  return { insumos, complemento };
}

const tabelaAusente = (erro: any) => ["42P01", "PGRST205"].includes(String(erro?.code || ""));

/**
 * Substitui os complementos do RDO. Devolve false se havia o que gravar e as tabelas ainda não existem no banco.
 * Repetir a chamada dá o mesmo resultado, então serve também para a fila offline.
 */
export async function gravarComplementosRdo(client: any, rdoId: string, companyId: string | null, d: DadosRdo): Promise<boolean> {
  const { insumos, complemento } = montarComplementosRdo(rdoId, companyId, d);
  for (const tabela of ["rdo_nf_insumos", "rdo_complementos"]) {
    const { error } = await client.from(tabela).delete().eq("rdo_id", rdoId);
    if (tabelaAusente(error)) return !insumos.length && !complemento;
    if (error) throw error;
  }
  if (insumos.length) {
    const { error } = await client.from("rdo_nf_insumos").insert(insumos);
    if (error) throw error;
  }
  if (complemento) {
    const { error } = await client.from("rdo_complementos").insert(complemento);
    if (error) throw error;
  }
  return true;
}
