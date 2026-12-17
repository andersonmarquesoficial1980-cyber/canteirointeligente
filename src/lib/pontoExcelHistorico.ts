/**
 * Histórico diário de ponto importado por Excel (acumulativo).
 *
 * Unidade = (empresa, matrícula, data). Regras — IGUAIS às da função SQL fn_ponto_excel_importar
 * (supabase/migrations/20261217172848_ponto_excel_historico_diario.sql); mudar uma exige mudar a outra:
 *   - dia sem versão vigente           → "nova" (passa a valer)
 *   - mesmo conteúdo da vigente         → "igual" (ignorada: reenvio não conta duas vezes)
 *   - conteúdo igual a conflito pendente→ "já pendente" (não duplica o conflito)
 *   - igual a versão já decidida        → "já decidida" (mantida/substituída antes: não reabre conflito)
 *   - conteúdo diferente de tudo        → "conflito" (guardada sem valer; vigente só muda por decisão humana)
 * Conteúdo comparado: 8 batidas (texto), HE 70%, HE 100%, adicional noturno, horas normais, débito (minutos).
 * Nome e cargo não entram na comparação (diferença de grafia não gera conflito).
 */
import {
  NUM_PARES_BATIDA, lerBatida, lerPlanilhaPonto, type CelulaPlanilha, type ClienteLeitura, type LinhaPonto, type ResultadoLeitura,
} from "@/lib/pontoExcelConferencia";

/**
 * Liga a gravação/consulta do histórico. Depende da migração
 * 20261217172848_ponto_excel_historico_diario.sql aplicada no banco.
 * Para desligar a funcionalidade sem mexer no banco, basta voltar para false.
 */
export const PONTO_EXCEL_HISTORICO_HABILITADO = true;

export interface DiaPayload {
  matricula_key: string;
  matricula: string;
  data: string;
  nome: string | null;
  cargo: string | null;
  batidas: Array<string | null>; // 8 posições
  he70_min: number;
  he100_min: number;
  noturno_min: number;
  normais_min: number;
  debito_min: number;
  linha: number;
}

export interface DiaSalvo extends Omit<DiaPayload, "linha"> {
  id: string;
  vigente: boolean;
  importacao_id?: string;
  linha_planilha?: number | null;
  created_at?: string;
}

export interface ConflitoSalvo {
  id: string;
  matricula_key: string;
  data: string;
  versao_nova_id: string;
  status: "pendente" | "mantida" | "substituida";
  created_at?: string;
}

const min = (h: number) => Math.round(h * 60);
export const chaveDia = (d: { matricula_key: string; data: string }) => `${d.matricula_key}|${d.data}`;

/** Lê a planilha inteira (todas as datas do arquivo), para importação. */
export function lerPlanilhaParaImportacao(matriz: CelulaPlanilha[][]): ResultadoLeitura {
  return lerPlanilhaPonto(matriz, { inicio: "2000-01-01", fim: "2100-12-31" });
}

export function linhaParaPayload(l: LinhaPonto): DiaPayload {
  const batidas = [...l.batidasTexto];
  while (batidas.length < NUM_PARES_BATIDA * 2) batidas.push(null);
  return {
    matricula_key: l.matriculaKey, matricula: l.matricula, data: l.data,
    nome: l.nome || null, cargo: l.cargo || null,
    batidas: batidas.slice(0, NUM_PARES_BATIDA * 2).map((b) => (b && b.trim() ? b.trim() : null)),
    he70_min: min(l.he70), he100_min: min(l.he100), noturno_min: min(l.noturno),
    normais_min: min(l.normais), debito_min: min(l.debito), linha: l.linha,
  };
}

/** Converte um dia salvo de volta ao formato da conferência (batidas reinterpretadas a partir do texto gravado). */
export function diaSalvoParaLinha(d: DiaSalvo): LinhaPonto {
  const textos = (d.batidas || []).slice(0, NUM_PARES_BATIDA * 2);
  while (textos.length < NUM_PARES_BATIDA * 2) textos.push(null);
  return {
    linha: d.linha_planilha ?? 0, data: d.data, nome: d.nome || "", cargo: d.cargo || "",
    matricula: d.matricula, matriculaKey: d.matricula_key,
    batidas: textos.map((t) => (t ? lerBatida({ v: t, t: "s" }) : null)),
    batidasTexto: textos,
    he70: d.he70_min / 60, he100: d.he100_min / 60, noturno: d.noturno_min / 60,
    normais: d.normais_min / 60, debito: d.debito_min / 60,
  };
}

type Conteudo = Pick<DiaPayload, "batidas" | "he70_min" | "he100_min" | "noturno_min" | "normais_min" | "debito_min">;
export function mesmoConteudo(a: Conteudo, b: Conteudo): boolean {
  const ba = a.batidas || []; const bb = b.batidas || [];
  for (let i = 0; i < NUM_PARES_BATIDA * 2; i += 1) if ((ba[i] ?? null) !== (bb[i] ?? null)) return false;
  return a.he70_min === b.he70_min && a.he100_min === b.he100_min && a.noturno_min === b.noturno_min
    && a.normais_min === b.normais_min && a.debito_min === b.debito_min;
}

export type DecisaoImportacao = "nova" | "igual" | "ja_pendente" | "ja_decidida" | "conflito";
export interface ItemPlano { dia: DiaPayload; decisao: DecisaoImportacao; vigente?: DiaSalvo }
export interface PlanoImportacao {
  itens: ItemPlano[];
  novas: number; iguais: number; jaPendentes: number; jaDecididas: number; conflitos: number;
  dataMin: string | null; dataMax: string | null;
}

/**
 * Prévia da importação (antes de gravar). `vigentes` = versões vigentes já salvas;
 * `pendentes` = versões novas de conflitos ainda pendentes; `decididas` = demais versões não vigentes.
 */
export function planejarImportacao(dias: DiaPayload[], vigentes: DiaSalvo[], pendentes: DiaSalvo[], decididas: DiaSalvo[] = []): PlanoImportacao {
  const chaves = new Set<string>();
  for (const d of dias) {
    const k = chaveDia(d);
    if (chaves.has(k)) throw new Error(`Matrícula ${d.matricula} repetida em ${d.data}.`);
    chaves.add(k);
  }
  const vig = new Map(vigentes.filter((v) => v.vigente).map((v) => [chaveDia(v), v]));
  const agrupar = (lista: DiaSalvo[]) => {
    const m = new Map<string, DiaSalvo[]>();
    for (const p of lista) m.set(chaveDia(p), [...(m.get(chaveDia(p)) || []), p]);
    return m;
  };
  const pend = agrupar(pendentes);
  const dec = agrupar(decididas.filter((d) => !d.vigente));

  const itens: ItemPlano[] = dias.map((dia) => {
    const k = chaveDia(dia);
    const v = vig.get(k);
    if (!v) return { dia, decisao: "nova" };
    if (mesmoConteudo(v, dia)) return { dia, decisao: "igual", vigente: v };
    if ((pend.get(k) || []).some((p) => mesmoConteudo(p, dia))) return { dia, decisao: "ja_pendente", vigente: v };
    if ((dec.get(k) || []).some((p) => mesmoConteudo(p, dia))) return { dia, decisao: "ja_decidida", vigente: v };
    return { dia, decisao: "conflito", vigente: v };
  });

  const datas = dias.map((d) => d.data).sort();
  const conta = (d: DecisaoImportacao) => itens.filter((i) => i.decisao === d).length;
  return {
    itens, novas: conta("nova"), iguais: conta("igual"), jaPendentes: conta("ja_pendente"), jaDecididas: conta("ja_decidida"), conflitos: conta("conflito"),
    dataMin: datas[0] ?? null, dataMax: datas[datas.length - 1] ?? null,
  };
}

/** Diferenças legíveis entre a versão vigente e a nova (para a decisão humana). */
export function diferencas(a: Conteudo, b: Conteudo): string[] {
  const out: string[] = [];
  for (let i = 0; i < NUM_PARES_BATIDA * 2; i += 1) {
    const x = a.batidas[i] ?? null; const y = b.batidas[i] ?? null;
    if (x !== y) out.push(`${Math.floor(i / 2) + 1}ª ${i % 2 ? "saída" : "entrada"}: ${x ?? "vazia"} → ${y ?? "vazia"}`);
  }
  const hm = (m: number) => `${m < 0 ? "-" : ""}${Math.floor(Math.abs(m) / 60)}:${String(Math.abs(m) % 60).padStart(2, "0")}`;
  const campos: Array<[keyof Conteudo, string]> = [["he70_min", "HE 70%"], ["he100_min", "HE 100%"], ["noturno_min", "Ad. noturno"], ["normais_min", "Horas normais"], ["debito_min", "Débito"]];
  for (const [k, rot] of campos) if (a[k] !== b[k]) out.push(`${rot}: ${hm(a[k] as number)} → ${hm(b[k] as number)}`);
  return out;
}

// ─── Hash do arquivo (auditoria) ─────────────────────────────────────────────

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("Navegador sem suporte a SHA-256.");
  const dig = await subtle.digest("SHA-256", buf);
  return [...new Uint8Array(dig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Banco (leitura por SELECT; escrita só via RPC) ──────────────────────────

const COLS_DIA = "id,matricula_key,matricula,data,nome,cargo,batidas,he70_min,he100_min,noturno_min,normais_min,debito_min,vigente,importacao_id,linha_planilha,created_at";
export const LIMITE_DIAS_CONSULTA = 120000;

async function lerTudo<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>, limite: number): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error instanceof Error ? error : new Error(String((error as { message?: string })?.message || error));
    out.push(...((data || []) as T[]));
    if ((data || []).length < 1000) return out;
    if (out.length >= limite) throw new Error("Período com volume acima do limite da tela. Selecione um intervalo menor.");
  }
}

export interface HistoricoPeriodo { dias: DiaSalvo[]; conflitos: ConflitoSalvo[]; versoesConflito: DiaSalvo[]; versoesDecididas: DiaSalvo[] }

/** Dias vigentes e conflitos pendentes entre as datas (inclusive). Funciona para qualquer intervalo: semana, mês, anos atrás. */
export async function carregarHistoricoPeriodo(sb: ClienteLeitura, companyId: string, inicio: string, fim: string, opts: { incluirDecididas?: boolean } = {}): Promise<HistoricoPeriodo> {
  const [dias, conflitos] = await Promise.all([
    lerTudo<DiaSalvo>((f, t) => sb.from("ponto_dia_versoes").select(COLS_DIA).eq("company_id", companyId).eq("vigente", true)
      .gte("data", inicio).lte("data", fim).order("data").order("id").range(f, t), LIMITE_DIAS_CONSULTA),
    lerTudo<ConflitoSalvo>((f, t) => sb.from("ponto_dia_conflitos").select("id,matricula_key,data,versao_nova_id,status,created_at")
      .eq("company_id", companyId).eq("status", "pendente").gte("data", inicio).lte("data", fim).order("data").order("id").range(f, t), 50000),
  ]);
  const ids = conflitos.map((c) => c.versao_nova_id);
  const versoesConflito: DiaSalvo[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const lote = ids.slice(i, i + 100);
    versoesConflito.push(...await lerTudo<DiaSalvo>((f, t) => sb.from("ponto_dia_versoes").select(COLS_DIA).in("id", lote).order("id").range(f, t), 50000));
  }
  let versoesDecididas: DiaSalvo[] = [];
  if (opts.incluirDecididas) {
    const pendentes = new Set(ids);
    const naoVigentes = await lerTudo<DiaSalvo>((f, t) => sb.from("ponto_dia_versoes").select(COLS_DIA).eq("company_id", companyId).eq("vigente", false)
      .gte("data", inicio).lte("data", fim).order("data").order("id").range(f, t), LIMITE_DIAS_CONSULTA);
    versoesDecididas = naoVigentes.filter((v) => !pendentes.has(v.id));
  }
  return { dias, conflitos, versoesConflito, versoesDecididas };
}

export interface ClienteEscrita {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
}

export interface ResultadoImportacao { importacao_id: string; novas: number; iguais: number; conflitos: number; ja_pendentes: number; ja_decididas?: number }

export async function importarDias(sb: ClienteEscrita, companyId: string, arquivoNome: string, sha256: string, dias: DiaPayload[]): Promise<ResultadoImportacao> {
  if (!PONTO_EXCEL_HISTORICO_HABILITADO) throw new Error("Histórico de ponto por Excel ainda não habilitado (migração pendente).");
  if (!dias.length) throw new Error("Nenhuma linha válida para importar.");
  const { data, error } = await sb.rpc("fn_ponto_excel_importar", {
    p_company_id: companyId, p_arquivo_nome: arquivoNome, p_arquivo_sha256: sha256, p_linhas: dias,
  });
  if (error) throw new Error(error.message || "Falha ao importar.");
  return data as ResultadoImportacao;
}

export async function resolverConflito(sb: ClienteEscrita, conflitoId: string, acao: "manter" | "substituir", observacao?: string): Promise<void> {
  if (!PONTO_EXCEL_HISTORICO_HABILITADO) throw new Error("Histórico de ponto por Excel ainda não habilitado (migração pendente).");
  const { error } = await sb.rpc("fn_ponto_excel_resolver_conflito", { p_conflito_id: conflitoId, p_acao: acao, p_observacao: observacao ?? null });
  if (error) throw new Error(error.message || "Falha ao resolver conflito.");
}
