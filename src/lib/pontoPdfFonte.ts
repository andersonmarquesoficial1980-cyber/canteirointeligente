/**
 * Leitura do PDF (resumo mensal + dias do job aplicado) para o dashboard. Somente leitura; não calcula nada.
 *
 *  - "rpc": fn_ponto_dashboard_pdf_resumos / fn_ponto_dashboard_pdf_dias (mesma regra de acesso do dashboard).
 *    Estão em supabase/migrations_propostas/20261218100000_ponto_dashboard_pdf_leitura.sql — NÃO aplicadas.
 *  - "tabelas": leitura direta. Só é usada para quem já lê o ponto (perfis de RH); o dashboard não a usa para
 *    concessões individuais, para não depender das policies amplas atuais dessas tabelas.
 */
import { periodoCompetencia } from "./bancoHorasPainel";
import type { ClienteLeitura } from "@/lib/pontoExcelConferencia";
import { SemAcessoPonto, type ClienteRpcPaginado } from "@/lib/pontoDashboardFonte";
import type { AjusteDiaPdf, DiaPdf, ResumoPdf } from "@/lib/pontoPdfDashboard";

/** Ligar somente depois de aplicar a migração proposta do PDF e revisar o alcance. */
export const PONTO_DASHBOARD_PDF_RPC_HABILITADO = false;

/**
 * Publicação "só Excel": o dashboard não mostra nem lê o PDF da competência. Não afeta o envio de PDF,
 * ajustes e fechamento na tela de RH (/rh/conferencia-ponto-pdf). Para voltar a exibir: true.
 */
export const PONTO_DASHBOARD_PDF_VISIVEL = false;

export interface DadosPdf { resumos: ResumoPdf[]; dias: DiaPdf[] }

type ErroPg = { message?: string; code?: string } | null;
const PAGINA = 1000;
const LIMITE = 200000;
const n = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

function checar(error: ErroPg) {
  if (!error) return;
  if (error.code === "42501") throw new SemAcessoPonto();
  throw new Error(error.message || "Falha ao consultar o PDF.");
}

async function paginar<T>(ler: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: ErroPg }>): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await ler(de, de + PAGINA - 1);
    checar(error);
    const p = (data || []) as T[];
    out.push(...p);
    if (p.length < PAGINA) return out;
    if (out.length >= LIMITE) throw new Error("Competência com volume acima do limite da tela.");
  }
}

interface ResumoRpc {
  id: string; employee_id: string | null; colaborador_nome: string; equipe_cadastro: string | null; funcao_cadastro: string | null; matricula_cadastro: string | null;
  he_70_horas: unknown; he_100_horas: unknown; total_horas_extras_horas: unknown; credito_horas: unknown; debito_horas: unknown; horas_normais: unknown; adicional_noturno_horas: unknown;
  inicial: { he_70_horas?: unknown; he_100_horas?: unknown } | null; ajustes_dia: AjusteDiaPdf[] | null;
}
interface DiaRpc {
  resumo_id: string; matricula_pdf: string | null; data: string; batidas: Array<string | null> | null;
  credito_horas: unknown; debito_horas: unknown; horas_normais: unknown; he_70_horas: unknown; he_100_horas: unknown; adicional_noturno_horas: unknown;
}

export function resumoDeLinha(r: ResumoRpc): ResumoPdf {
  return {
    id: r.id, employee_id: r.employee_id, colaborador_nome: r.colaborador_nome,
    equipe_cadastro: r.equipe_cadastro, funcao_cadastro: r.funcao_cadastro, matricula_cadastro: r.matricula_cadastro,
    he_70_horas: n(r.he_70_horas), he_100_horas: n(r.he_100_horas), total_horas_extras_horas: n(r.total_horas_extras_horas),
    credito_horas: n(r.credito_horas), debito_horas: n(r.debito_horas), horas_normais: n(r.horas_normais), adicional_noturno_horas: n(r.adicional_noturno_horas),
    inicial: r.inicial ? { he_70_horas: n(r.inicial.he_70_horas), he_100_horas: n(r.inicial.he_100_horas) } : null,
    ajustes_dia: (r.ajustes_dia || []).filter((a) => a && typeof a.data === "string").map((a) => ({ data: a.data, he_dia_antes: n(a.he_dia_antes), he_dia_depois: n(a.he_dia_depois) })),
  };
}
export function diaDeLinha(d: DiaRpc): DiaPdf {
  return {
    resumo_id: d.resumo_id, matricula_pdf: d.matricula_pdf, data: d.data, batidas: d.batidas || [],
    credito_horas: n(d.credito_horas), debito_horas: n(d.debito_horas), horas_normais: n(d.horas_normais),
    he_70_horas: n(d.he_70_horas), he_100_horas: n(d.he_100_horas), adicional_noturno_horas: n(d.adicional_noturno_horas),
  };
}

function validarCompetencia(competencia: string) {
  const periodo = periodoCompetencia(competencia.slice(0, 7));
  if (!periodo || periodo.inicio !== competencia) throw new Error("Competência inválida.");
  return periodo;
}

function recortar(resumos: ResumoPdf[], dias: DiaPdf[], periodo: { inicio: string; fim: string }): DadosPdf {
  const dentro = ({ data }: { data: string }) => /^\d{4}-\d{2}-\d{2}$/.test(data) && data >= periodo.inicio && data <= periodo.fim;
  return {
    resumos: resumos.map((r) => ({ ...r, ajustes_dia: r.ajustes_dia.filter(dentro) })),
    dias: dias.filter(dentro),
  };
}

export async function carregarPdfRpc(sb: ClienteRpcPaginado, companyId: string, competencia: string): Promise<DadosPdf> {
  const periodo = validarCompetencia(competencia);
  const args = { p_company_id: companyId, p_competencia: competencia };
  const [resumos, dias] = await Promise.all([
    paginar<ResumoRpc>((de, ate) => sb.rpc("fn_ponto_dashboard_pdf_resumos", args).range(de, ate)),
    paginar<DiaRpc>((de, ate) => sb.rpc("fn_ponto_dashboard_pdf_dias", args).range(de, ate)),
  ]);
  return recortar(resumos.map(resumoDeLinha), dias.map(diaDeLinha), periodo);
}

// ─── Leitura direta (só para quem já lê o ponto) ───────────────────────────

interface Consulta {
  gte(c: string, v: string): Consulta; lte(c: string, v: string): Consulta;
  select(c: string): Consulta; eq(c: string, v: string): Consulta; in(c: string, v: string[]): Consulta; order(c: string): Consulta;
  range(de: number, ate: number): PromiseLike<{ data: unknown[] | null; error: ErroPg }>;
}
type ClienteTabelas = { from(t: string): Consulta };
const lotes = <T,>(xs: T[], k = 200) => Array.from({ length: Math.ceil(xs.length / k) }, (_, i) => xs.slice(i * k, i * k + k));
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// O array também contém motivos, autores e batidas. Projetar apenas três campos
// por posição no PostgREST, em blocos curtos para limitar o tamanho da URL.
const bloco = 8;
const camposAjuste = (base: number) => {
  const caminho = "payload->he_manual->daily_adjustments->";
  return [...Array.from({ length: bloco }, (_, i) => {
    const raiz = caminho + (base + i) + "->>";
    return "data" + i + ":" + raiz + "data,antes" + i + ":" + raiz + "he_dia_antes,depois" + i + ":" + raiz + "he_dia_depois";
  }), "proxima:" + caminho + (base + bloco) + "->>data"].join(",");
};

type Projecao = { id: string; proxima?: string } & Record<string, unknown>;
function extrairAjustes(r: Projecao): AjusteDiaPdf[] {
  const ajustes: AjusteDiaPdf[] = [];
  for (let i = 0; i < bloco; i++) {
    const data = r["data" + i];
    if (typeof data === "string") ajustes.push({ data, he_dia_antes: n(r["antes" + i]), he_dia_depois: n(r["depois" + i]) });
  }
  return ajustes;
}

/** Mesmo recorte da função do servidor, montado no navegador (para perfis que já leem essas tabelas). */
export async function carregarPdfTabelas(sbLeitura: ClienteLeitura, companyId: string, competencia: string): Promise<DadosPdf> {
  const sb = sbLeitura as unknown as ClienteTabelas;
  const periodo = validarCompetencia(competencia);
  type RowResumo = Omit<ResumoRpc, "equipe_cadastro" | "funcao_cadastro" | "matricula_cadastro" | "inicial" | "ajustes_dia">
    & Projecao & { job_id?: string; ini70?: string; ini100?: string };
  const consulta = (campos: string) => sb.from("ponto_he_resumo_mensal").select(campos)
    .eq("company_id", companyId).eq("competencia", competencia).order("id");
  const campos = "id,employee_id,colaborador_nome,he_70_horas,he_100_horas,total_horas_extras_horas,credito_horas,debito_horas,horas_normais,adicional_noturno_horas,"
    + "job_id:payload->>job_id,ini70:payload->he_manual->initial->>he_70_horas,ini100:payload->he_manual->initial->>he_100_horas,";
  const brutos = await paginar<RowResumo>((de, ate) => consulta(campos + camposAjuste(0)).range(de, ate));
  const ajustes = new Map(brutos.map((r) => [r.id, extrairAjustes(r)]));
  let mais = brutos.filter((r) => r.proxima).map((r) => r.id);
  for (let base = bloco; mais.length; base += bloco) {
    if (base >= 128) throw new Error("Volume de ajustes acima do limite da tela.");
    const proximos: string[] = [];
    for (const lote of lotes(mais, 50)) {
      const rows = await paginar<Projecao>((de, ate) => consulta("id," + camposAjuste(base)).in("id", lote).range(de, ate));
      for (const r of rows) {
        ajustes.get(r.id)?.push(...extrairAjustes(r));
        if (r.proxima) proximos.push(r.id);
      }
    }
    mais = proximos;
  }

  const empIds = [...new Set(brutos.map((r) => r.employee_id).filter((x): x is string => !!x))];
  const emps = new Map<string, { equipe: string | null; role: string | null; matricula: string | null }>();
  for (const lote of lotes(empIds)) {
    const rows = await paginar<{ id: string; equipe: string | null; role: string | null; matricula: string | null }>((de, ate) =>
      sb.from("employees").select("id,equipe,role,matricula").eq("company_id", companyId).in("id", lote).order("id").range(de, ate));
    rows.forEach((e) => emps.set(e.id, e));
  }

  const resumos: ResumoPdf[] = brutos.map((r) => {
    const e = r.employee_id ? emps.get(r.employee_id) : undefined;
    return resumoDeLinha({
      ...r, equipe_cadastro: e?.equipe ?? null, funcao_cadastro: e?.role ?? null, matricula_cadastro: e?.matricula ?? null,
      inicial: r.ini70 == null && r.ini100 == null ? null : { he_70_horas: n(r.ini70), he_100_horas: n(r.ini100) },
      ajustes_dia: ajustes.get(r.id) ?? [],
    });
  });

  const jobPorResumo = new Map<string, string>();
  for (const r of brutos) { const j = String(r.job_id ?? ""); if (UUID.test(j)) jobPorResumo.set(r.id, j); }
  const jobs: string[] = [];
  for (const lote of lotes([...new Set(jobPorResumo.values())], 50)) {
    const aplicados = await paginar<{ id: string }>((de, ate) => sb.from("ponto_he_import_jobs")
      .select("id").eq("company_id", companyId).eq("competencia", competencia)
      .eq("origem", "pdf").eq("status", "aplicado").in("id", lote).order("id").range(de, ate));
    jobs.push(...aplicados.map((j) => j.id));
  }
  const colabs: Array<{ id: string; job_id: string; fonte_nome: string; fonte_matricula: string | null }> = [];
  const totais = ["credito_horas", "debito_horas", "horas_normais", "he_70_horas", "he_100_horas", "adicional_noturno_horas"]
    .map((k) => k + ":source_payload->>" + k).join(",");
  const batidas: Array<{ colaborador_id: string; data: string; entrada1: string | null; saida1: string | null; entrada2: string | null; saida2: string | null; entrada3: string | null; saida3: string | null; } & Omit<DiaRpc, "resumo_id" | "matricula_pdf" | "batidas">> = [];
  for (const lote of lotes(jobs, 50)) {
    colabs.push(...await paginar<typeof colabs[number]>((de, ate) => sb.from("ponto_he_import_colaboradores")
      .select("id,job_id,fonte_nome,fonte_matricula").eq("company_id", companyId).in("job_id", lote).order("id").range(de, ate)));
    batidas.push(...await paginar<typeof batidas[number]>((de, ate) => sb.from("ponto_he_import_batidas")
      .select("colaborador_id,data,entrada1,saida1,entrada2,saida2,entrada3,saida3," + totais)
      .eq("company_id", companyId).gte("data", periodo.inicio).lte("data", periodo.fim).in("job_id", lote).order("id").range(de, ate)));
  }
  const colabPorChave = new Map(colabs.map((c) => [`${c.job_id}|${c.fonte_nome}`, c]));
  const resumoPorColab = new Map<string, { resumo_id: string; matricula: string | null }>();
  for (const r of brutos) {
    const j = jobPorResumo.get(r.id);
    const c = j ? colabPorChave.get(`${j}|${r.colaborador_nome}`) : undefined;
    if (c) resumoPorColab.set(c.id, { resumo_id: r.id, matricula: c.fonte_matricula });
  }
  const dias: DiaPdf[] = [];
  for (const b of batidas) {
    const ref = resumoPorColab.get(b.colaborador_id);
    if (!ref) continue;
    dias.push(diaDeLinha({
      resumo_id: ref.resumo_id, matricula_pdf: ref.matricula, data: b.data,
      batidas: [b.entrada1, b.saida1, b.entrada2, b.saida2, b.entrada3, b.saida3],
      credito_horas: b.credito_horas, debito_horas: b.debito_horas, horas_normais: b.horas_normais,
      he_70_horas: b.he_70_horas, he_100_horas: b.he_100_horas, adicional_noturno_horas: b.adicional_noturno_horas,
    }));
  }
  return recortar(resumos, dias, periodo);
}
