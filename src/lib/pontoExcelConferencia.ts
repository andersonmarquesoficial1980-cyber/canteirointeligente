/**
 * Conferência de Ponto por Excel (PontoMais) — somente leitura.
 *
 * - Lê a planilha no navegador (uma linha por pessoa e data). Nada é gravado no banco nem enviado ao storage.
 * - Valida cabeçalhos, datas, matrícula e horas; linhas fora do período selecionado são descartadas e contadas.
 * - Sinaliza batidas suspeitas SEM corrigi-las.
 * - A planilha não traz equipe: a equipe vem do RDO, pelo vínculo MATRÍCULA + DATA.
 *   Sem RDO, equipes diferentes no mesmo dia, RDO sem equipe, matrícula repetida no cadastro ou
 *   conflito de matrícula viram PENDÊNCIA — nunca se associa por nome.
 * - Totais e ranking consideram apenas as datas efetivamente selecionadas.
 */

export type CelulaPlanilha = { v?: unknown; w?: string; t?: string; z?: string } | null | undefined;

export type CampoPlanilha =
  | "data" | "nome" | "cargo" | "matricula"
  | "debito" | "intervalo" | "normais" | "he70" | "he100" | "noturno";

export const NUM_PARES_BATIDA = 4;

export interface LinhaPonto {
  /** Número da linha na planilha (1-based, como o Excel mostra). */
  linha: number;
  data: string; // ISO YYYY-MM-DD
  nome: string;
  cargo: string;
  matricula: string;
  matriculaKey: string;
  /** Minutos do dia (0–1439) de 1ª Entrada, 1ª Saída, …, 4ª Saída; null = vazia; NaN = formato inválido. */
  batidas: Array<number | null>;
  /** Texto original de cada batida, como veio na planilha (vazio → null). Gravado sem correção. */
  batidasTexto: Array<string | null>;
  he70: number;
  he100: number;
  noturno: number;
  normais: number;
  debito: number;
}

export type TipoAlerta =
  | "BATIDA_INVALIDA" | "BATIDAS_IMPARES" | "BATIDA_VAZIA_NO_MEIO" | "BATIDAS_REPETIDAS"
  | "VIRADA_MULTIPLA" | "VIRADA_DIA" | "JORNADA_LONGA" | "INTERVALO_CURTO"
  | "HE_SEM_BATIDA" | "HE_ACIMA_DO_TRABALHADO" | "NOTURNO_SEM_ADICIONAL" | "ADICIONAL_SEM_HORARIO_NOTURNO";

export const ALERTA_LABEL: Record<TipoAlerta, string> = {
  BATIDA_INVALIDA: "Batida em formato não reconhecido",
  BATIDAS_IMPARES: "Número ímpar de batidas (entrada sem saída)",
  BATIDA_VAZIA_NO_MEIO: "Batida vazia no meio da sequência",
  BATIDAS_REPETIDAS: "Batidas repetidas ou fora de ordem",
  VIRADA_MULTIPLA: "Sequência vira o dia mais de uma vez",
  VIRADA_DIA: "Jornada atravessa a meia-noite",
  JORNADA_LONGA: "Jornada acima de 12h",
  INTERVALO_CURTO: "Intervalo menor que 1h em jornada acima de 6h",
  HE_SEM_BATIDA: "Hora extra sem nenhuma batida",
  HE_ACIMA_DO_TRABALHADO: "Hora extra maior que as horas das batidas",
  NOTURNO_SEM_ADICIONAL: "Batidas no horário noturno sem adicional noturno",
  ADICIONAL_SEM_HORARIO_NOTURNO: "Adicional noturno sem batidas no horário noturno",
};

export interface AlertaBatida {
  linha: number; data: string; matricula: string; nome: string;
  tipo: TipoAlerta; detalhe: string;
  /** "info" não indica erro (ex.: virada de dia legítima); "suspeita" pede conferência. */
  severidade: "suspeita" | "info";
}

export interface ErroLinha { linha: number; motivo: string }

export interface ResultadoLeitura {
  linhaCabecalho: number;
  colunasAusentesOpcionais: CampoPlanilha[];
  linhas: LinhaPonto[];
  erros: ErroLinha[];
  /** Mesma matrícula e data em mais de uma linha: todas ficam fora dos totais. */
  duplicadas: ErroLinha[];
  foraDoPeriodo: number;
  datasNoArquivo: { min: string | null; max: string | null };
  alertas: AlertaBatida[];
}

// ─── Normalização ────────────────────────────────────────────────────────────

const fold = (s: string) =>
  String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[º°]/g, "o")
    .replace(/\s+/g, " ").trim().toLowerCase();

export function normalizarMatricula(v: unknown): string {
  const raw = String(v ?? "").replace(/[^0-9a-zA-Z]/g, "").toLowerCase();
  if (!raw) return "";
  if (/^\d+$/.test(raw)) return raw.replace(/^0+/, "") || "0";
  return raw;
}

export const normalizarEquipe = (s: string | null | undefined) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

// ─── Cabeçalho ───────────────────────────────────────────────────────────────

type MapaColunas = Partial<Record<CampoPlanilha, number>> & { entradas: Array<number | undefined>; saidas: Array<number | undefined> };

function identificarCampo(texto: string): { campo?: CampoPlanilha; entrada?: number; saida?: number } {
  const t = fold(texto);
  if (!t) return {};
  const par = t.match(/^(\d)\s*[ao]?\.?\s*(entrada|saida)$/);
  if (par) {
    const n = Number(par[1]);
    if (n >= 1 && n <= NUM_PARES_BATIDA) return par[2] === "entrada" ? { entrada: n } : { saida: n };
    return {};
  }
  if (t === "data" || t === "dia") return { campo: "data" };
  if (t === "nome" || t === "colaborador" || t === "funcionario") return { campo: "nome" };
  if (t === "cargo" || t === "funcao") return { campo: "cargo" };
  if (/^matricula/.test(t)) return { campo: "matricula" };
  if (/^debito/.test(t)) return { campo: "debito" };
  if (/intervalo/.test(t)) return { campo: "intervalo" };
  if (/^horas? normais/.test(t)) return { campo: "normais" };
  if (/(extra|h\.?\s*e\.?).*(fator\s*1|70)/.test(t)) return { campo: "he70" };
  if (/(extra|h\.?\s*e\.?).*(fator\s*2|100)/.test(t)) return { campo: "he100" };
  if (/noturno/.test(t)) return { campo: "noturno" };
  return {};
}

const OBRIGATORIOS: CampoPlanilha[] = ["data", "matricula", "he70", "he100"];
const OPCIONAIS: CampoPlanilha[] = ["nome", "cargo", "debito", "intervalo", "normais", "noturno"];

function textoCelula(c: CelulaPlanilha): string {
  if (c == null) return "";
  if (typeof c.w === "string" && c.w.trim()) return c.w.trim();
  const v = c.v;
  if (v == null) return "";
  if (v instanceof Date) return "";
  return String(v).trim();
}

function mapearCabecalho(linha: CelulaPlanilha[]): MapaColunas | null {
  const mapa: MapaColunas = { entradas: [], saidas: [] };
  linha.forEach((c, idx) => {
    const id = identificarCampo(textoCelula(c));
    if (id.campo && mapa[id.campo] === undefined) mapa[id.campo] = idx;
    if (id.entrada && mapa.entradas[id.entrada - 1] === undefined) mapa.entradas[id.entrada - 1] = idx;
    if (id.saida && mapa.saidas[id.saida - 1] === undefined) mapa.saidas[id.saida - 1] = idx;
  });
  if (OBRIGATORIOS.some((k) => mapa[k] === undefined)) return null;
  if (mapa.entradas[0] === undefined || mapa.saidas[0] === undefined) return null;
  return mapa;
}

// ─── Valores ─────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

function isoValida(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > ultimo) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Converte serial de data do Excel (sistema 1900) para ISO. */
function serialParaIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  const ms = Math.round((Math.floor(serial) - 25569) * 86400 * 1000);
  const d = new Date(ms);
  return isoValida(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Data: "Seg 01/12/2026", "segunda-feira, 01/12/2026", serial do Excel com formato de data, ou Date. */
export function lerData(c: CelulaPlanilha): string | null {
  if (c == null) return null;
  const v = c.v;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return isoValida(v.getFullYear(), v.getMonth() + 1, v.getDate());
  const txt = typeof v === "string" ? v : textoCelula(c);
  const m = txt.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return isoValida(Number(m[3]), Number(m[2]), Number(m[1]));
  if (typeof v === "number" && (c.t === "d" || /[dy]/i.test(c.z || ""))) return serialParaIso(v);
  return null;
}

const HORA_RE = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/;

/** Batida → minutos do dia. null = vazia; NaN = valor presente mas não reconhecido. */
export function lerBatida(c: CelulaPlanilha): number | null {
  if (c == null) return null;
  const v = c.v;
  if (v == null || (typeof v === "string" && !v.trim())) return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.getHours() * 60 + v.getMinutes();
  const txt = textoCelula(c).trim();
  if (!txt || txt === "-" || txt === "--" || txt === "—") return null;
  const m = txt.match(HORA_RE);
  if (m) {
    const h = Number(m[1]);
    return h <= 23 ? h * 60 + Number(m[2]) : NaN;
  }
  if (typeof v === "number" && v >= 0 && v < 1) return Math.round(v * 1440) % 1440;
  return NaN;
}

/** Texto canônico da batida para gravação: HH:MM quando reconhecida; senão o texto original (sem corrigir). */
function textoBatida(c: CelulaPlanilha, min: number | null): string | null {
  if (min === null) return null;
  if (!Number.isNaN(min)) return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  return textoCelula(c).slice(0, 40) || null;
}

const DURACAO_RE = /^(-)?(\d{1,4}):([0-5]\d)(?::[0-5]\d)?$/;

/** Duração em horas decimais. Vazia = 0; null = não reconhecida. */
export function lerDuracao(c: CelulaPlanilha): number | null {
  if (c == null) return 0;
  const v = c.v;
  if (v == null || (typeof v === "string" && !v.trim())) return 0;
  const txt = textoCelula(c).trim();
  if (!txt || txt === "-" || txt === "—") return 0;
  const m = txt.match(DURACAO_RE);
  if (m) {
    const h = Number(m[2]) + Number(m[3]) / 60;
    return Number(((m[1] ? -1 : 1) * h).toFixed(4));
  }
  // número com formato de hora do Excel (fração de dia), ex.: [h]:mm
  if (typeof v === "number" && /h/i.test(c?.z || "")) return Number((v * 24).toFixed(4));
  return null;
}

// ─── Leitura ─────────────────────────────────────────────────────────────────

export interface OpcoesLeitura { inicio: string; fim: string }

export function lerPlanilhaPonto(matriz: CelulaPlanilha[][], opcoes: OpcoesLeitura): ResultadoLeitura {
  const { inicio, fim } = opcoes;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim) || inicio > fim) {
    throw new Error("Período inválido: selecione data inicial e final.");
  }

  let idxCab = -1;
  let mapa: MapaColunas | null = null;
  for (let i = 0; i < Math.min(matriz.length, 30); i += 1) {
    mapa = mapearCabecalho(matriz[i] || []);
    if (mapa) { idxCab = i; break; }
  }
  if (!mapa || idxCab < 0) {
    throw new Error("Cabeçalho não reconhecido. São obrigatórias as colunas Data, Matrícula, 1ª Entrada, 1ª Saída, Horas extras fator 1 (70%) e Horas extras fator 2 (100%).");
  }

  const erros: ErroLinha[] = [];
  const candidatas: LinhaPonto[] = [];
  let foraDoPeriodo = 0;
  let min: string | null = null;
  let max: string | null = null;
  const col = (row: CelulaPlanilha[], k: number | undefined) => (k === undefined ? undefined : row[k]);

  for (let i = idxCab + 1; i < matriz.length; i += 1) {
    const row = matriz[i] || [];
    const linha = i + 1;
    if (row.every((c) => !textoCelula(c) && !(c?.v instanceof Date))) continue;

    const dataCel = col(row, mapa.data);
    const data = lerData(dataCel);
    if (!data) {
      // Linhas de total/rodapé sem data são ignoradas; só é erro quando há algo parecido com data.
      if (/\d/.test(textoCelula(dataCel))) erros.push({ linha, motivo: "Data inválida" });
      continue;
    }
    if (!min || data < min) min = data;
    if (!max || data > max) max = data;
    if (data < inicio || data > fim) { foraDoPeriodo += 1; continue; }

    const matricula = textoCelula(col(row, mapa.matricula));
    const matriculaKey = normalizarMatricula(matricula);
    if (!matriculaKey) { erros.push({ linha, motivo: "Sem matrícula" }); continue; }

    const he70 = lerDuracao(col(row, mapa.he70));
    const he100 = lerDuracao(col(row, mapa.he100));
    const noturno = lerDuracao(col(row, mapa.noturno));
    const normais = lerDuracao(col(row, mapa.normais));
    const debito = lerDuracao(col(row, mapa.debito));
    const invalidas = [["HE 70%", he70], ["HE 100%", he100], ["Adicional noturno", noturno], ["Horas normais", normais], ["Débito", debito]]
      .filter(([, v]) => v === null).map(([n]) => n);
    if (invalidas.length) { erros.push({ linha, motivo: `Horas não reconhecidas em: ${invalidas.join(", ")}` }); continue; }
    if ((he70 as number) < 0 || (he100 as number) < 0) { erros.push({ linha, motivo: "Hora extra negativa" }); continue; }

    const batidas: Array<number | null> = [];
    const batidasTexto: Array<string | null> = [];
    for (let p = 0; p < NUM_PARES_BATIDA; p += 1) {
      for (const idx of [mapa.entradas[p], mapa.saidas[p]]) {
        const cel = col(row, idx);
        const min = lerBatida(cel);
        batidas.push(min);
        batidasTexto.push(textoBatida(cel, min));
      }
    }

    candidatas.push({
      linha, data, matricula, matriculaKey,
      nome: textoCelula(col(row, mapa.nome)),
      cargo: textoCelula(col(row, mapa.cargo)),
      batidas, batidasTexto,
      he70: he70 as number, he100: he100 as number, noturno: noturno as number,
      normais: normais as number, debito: debito as number,
    });
  }

  // Duplicidade matrícula+data: nenhuma das linhas entra nos totais (não escolhemos uma delas).
  const porChave = new Map<string, LinhaPonto[]>();
  for (const l of candidatas) {
    const k = `${l.matriculaKey}|${l.data}`;
    porChave.set(k, [...(porChave.get(k) || []), l]);
  }
  const duplicadas: ErroLinha[] = [];
  const linhas: LinhaPonto[] = [];
  for (const grupo of porChave.values()) {
    if (grupo.length > 1) {
      const nums = grupo.map((g) => g.linha).join(", ");
      grupo.forEach((g) => duplicadas.push({ linha: g.linha, motivo: `Matrícula e data repetidas (linhas ${nums})` }));
    } else linhas.push(grupo[0]);
  }
  linhas.sort((a, b) => a.linha - b.linha);
  duplicadas.sort((a, b) => a.linha - b.linha);

  return {
    linhaCabecalho: idxCab + 1,
    colunasAusentesOpcionais: OPCIONAIS.filter((k) => mapa![k] === undefined),
    linhas, erros, duplicadas, foraDoPeriodo,
    datasNoArquivo: { min, max },
    alertas: linhas.flatMap(analisarBatidas),
  };
}

// ─── Batidas suspeitas (apenas sinaliza) ─────────────────────────────────────

const fmtMin = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const fmtH = (h: number) => `${Math.floor(h)}h${pad(Math.round((h % 1) * 60))}`;

/** Minutos dentro de 22:00–05:00 no intervalo absoluto [a, b) (minutos desde 00:00 do dia da linha). */
function minutosNoturnos(a: number, b: number): number {
  let total = 0;
  for (let dia = -1; dia <= 2; dia += 1) {
    const base = dia * 1440;
    for (const [s, e] of [[base, base + 300], [base + 1320, base + 1440]]) {
      total += Math.max(0, Math.min(b, e) - Math.max(a, s));
    }
  }
  return total;
}

export function analisarBatidas(l: LinhaPonto): AlertaBatida[] {
  const out: AlertaBatida[] = [];
  const add = (tipo: TipoAlerta, detalhe: string, severidade: "suspeita" | "info" = "suspeita") =>
    out.push({ linha: l.linha, data: l.data, matricula: l.matricula, nome: l.nome, tipo, detalhe, severidade });

  const invalidas = l.batidas.map((b, i) => (b !== null && Number.isNaN(b) ? i : -1)).filter((i) => i >= 0);
  if (invalidas.length) {
    add("BATIDA_INVALIDA", invalidas.map((i) => `${Math.floor(i / 2) + 1}ª ${i % 2 ? "saída" : "entrada"}`).join(", "));
    return out; // sem sequência confiável, as demais checagens seriam enganosas
  }

  const presentes = l.batidas.map((b, i) => ({ b, i })).filter((x): x is { b: number; i: number } => x.b !== null);
  const he = l.he70 + l.he100;

  if (presentes.length === 0) {
    if (he > 0) add("HE_SEM_BATIDA", `HE ${fmtH(he)} sem batidas`);
    if (l.noturno > 0) add("ADICIONAL_SEM_HORARIO_NOTURNO", `Adicional ${fmtH(l.noturno)} sem batidas`);
    return out;
  }

  const ultimoIdx = presentes[presentes.length - 1].i;
  if (presentes.length !== ultimoIdx + 1) add("BATIDA_VAZIA_NO_MEIO", "Há posição vazia antes da última batida");
  if (presentes.length % 2 === 1) add("BATIDAS_IMPARES", `${presentes.length} batidas`);

  // Linha do tempo absoluta: cada vez que o horário "volta", assume-se virada de dia.
  const abs: number[] = [];
  let viradas = 0;
  let repetida = false;
  for (const { b } of presentes) {
    let t = b + viradas * 1440;
    const ant = abs[abs.length - 1];
    if (ant !== undefined && t === ant) repetida = true;
    if (ant !== undefined && t < ant) { viradas += 1; t += 1440; }
    abs.push(t);
  }
  if (repetida) add("BATIDAS_REPETIDAS", "Duas batidas consecutivas com o mesmo horário");
  if (viradas > 1) add("VIRADA_MULTIPLA", `${viradas} viradas de dia na mesma linha`);
  else if (viradas === 1) add("VIRADA_DIA", `${fmtMin(presentes[0].b)} → ${fmtMin(presentes[presentes.length - 1].b)}`, "info");

  // Pares só quando a sequência está completa e consistente.
  const sequenciaOk = presentes.length % 2 === 0 && presentes.length === ultimoIdx + 1 && viradas <= 1 && !repetida;
  if (!sequenciaOk) return out;

  let trabalhado = 0;
  let intervalo = 0;
  let noturnoMin = 0;
  for (let p = 0; p < abs.length; p += 2) {
    trabalhado += abs[p + 1] - abs[p];
    noturnoMin += minutosNoturnos(abs[p], abs[p + 1]);
    if (p + 2 < abs.length) intervalo += abs[p + 2] - abs[p + 1];
  }
  const trabH = trabalhado / 60;
  if (trabH > 12) add("JORNADA_LONGA", `${fmtH(trabH)} pelas batidas`);
  if (trabH > 6 && intervalo < 60) add("INTERVALO_CURTO", intervalo === 0 ? "Sem intervalo registrado" : `Intervalo de ${intervalo} min`);
  if (he > trabH + 0.1) add("HE_ACIMA_DO_TRABALHADO", `HE ${fmtH(he)} > batidas ${fmtH(trabH)}`);
  if (noturnoMin >= 30 && l.noturno === 0) add("NOTURNO_SEM_ADICIONAL", `${noturnoMin} min entre 22h e 5h`);
  if (noturnoMin === 0 && l.noturno > 0) add("ADICIONAL_SEM_HORARIO_NOTURNO", `Adicional ${fmtH(l.noturno)}`);
  return out;
}

// ─── Vínculo com RDO (matrícula + data) ──────────────────────────────────────

export interface EmpregadoRef { id: string; matricula: string | null; equipe?: string | null }
export interface RdoRef {
  id: string; data: string | null; equipe: string | null;
  status_validacao?: string | null; tipo_rdo?: string | null;
  encarregado_employee_id?: string | null;
}
export interface EfetivoRef { rdo_id: string; employee_id: string | null; matricula: string | null; nome?: string | null }

export type StatusVinculo =
  | "ok"
  | "sem_rdo"
  | "equipes_multiplas"
  | "rdo_sem_equipe"
  | "conflito_matricula"
  | "matricula_repetida_cadastro"
  | "conflito_versao";

export const STATUS_VINCULO_LABEL: Record<StatusVinculo, string> = {
  ok: "Equipe definida pelo RDO",
  sem_rdo: "Sem RDO com esta matrícula na data",
  equipes_multiplas: "RDOs de equipes diferentes na mesma data",
  rdo_sem_equipe: "RDO sem equipe preenchida",
  conflito_matricula: "Matrícula do RDO diverge do cadastro da pessoa",
  matricula_repetida_cadastro: "Matrícula repetida no cadastro de funcionários",
  conflito_versao: "Dia reenviado com valores diferentes (conflito pendente)",
};

/** Mesma regra da Central de Operações: rascunho e RDO automático não contam como lançamento. */
export function rdoValido(r: RdoRef): boolean {
  const s = normalizarEquipe(r.status_validacao);
  const t = normalizarEquipe(r.tipo_rdo);
  return !!r.data && s !== "RASCUNHO" && t !== "AUTOMATICO";
}

export interface IndiceRdo {
  equipesPorChave: Map<string, Map<string, string>>; // "mat|data" → equipeNorm → rótulo
  semEquipe: Set<string>;
  conflitos: Set<string>;
  matriculasRepetidas: Set<string>;
  /**
   * Pessoas citadas no efetivo de RDO válido sem matrícula utilizável (nem funcionário vinculado, quando a linha
   * é de uma pessoa só). Não são usadas: não há vínculo por nome.
   */
  efetivoSemChave: number;
}

/** Separador usado pelo RDO para agrupar várias pessoas da mesma função numa linha de efetivo. */
export const SEPARADOR_AGRUPADO = "|||";

const partesAgrupadas = (v: string | null | undefined): string[] =>
  v ? String(v).split(SEPARADOR_AGRUPADO).map((s) => s.trim()) : [];

export function indexarRdo(empregados: EmpregadoRef[], rdos: RdoRef[], efetivo: EfetivoRef[]): IndiceRdo {
  const matPorEmp = new Map<string, string>();
  const contMat = new Map<string, number>();
  for (const e of empregados) {
    const k = normalizarMatricula(e.matricula);
    if (!k) continue;
    matPorEmp.set(e.id, k);
    contMat.set(k, (contMat.get(k) || 0) + 1);
  }
  const matriculasRepetidas = new Set([...contMat].filter(([, n]) => n > 1).map(([k]) => k));

  const rdoPorId = new Map(rdos.filter(rdoValido).map((r) => [r.id, r]));
  const equipesPorChave = new Map<string, Map<string, string>>();
  const semEquipe = new Set<string>();
  const conflitos = new Set<string>();
  let efetivoSemChave = 0;

  const registrar = (mat: string, r: RdoRef) => {
    const chave = `${mat}|${r.data}`;
    const rot = String(r.equipe ?? "").trim();
    const n = normalizarEquipe(rot);
    if (!n) { semEquipe.add(chave); return; }
    const m = equipesPorChave.get(chave) || new Map<string, string>();
    if (!m.has(n)) m.set(n, rot);
    equipesPorChave.set(chave, m);
  };

  for (const ef of efetivo) {
    const r = rdoPorId.get(ef.rdo_id);
    if (!r) continue;
    // Linha agrupada ("A|||B"): matrícula e nome são listas alinhadas por posição. Cada matrícula é uma pessoa;
    // normalizar o texto inteiro juntaria os números ("0123|||0456" → "1230456"). O employee_id não vale aqui
    // (o RDO só o grava quando a linha tem uma pessoa).
    const mats = partesAgrupadas(ef.matricula);
    const nomes = partesAgrupadas(ef.nome);
    if (mats.length > 1 || nomes.length > 1) {
      const chaves = mats.map(normalizarMatricula);
      const pessoas = Math.max(chaves.length, nomes.length);
      for (let i = 0; i < pessoas; i++) {
        const mat = chaves[i] || "";
        if (mat) registrar(mat, r);
        else if (nomes[i] || mats[i]) efetivoSemChave += 1; // posição vazia dos dois lados não é pessoa
      }
      continue;
    }
    const doRdo = normalizarMatricula(ef.matricula);
    const doCadastro = ef.employee_id ? matPorEmp.get(ef.employee_id) || "" : "";
    if (doRdo && doCadastro && doRdo !== doCadastro) {
      conflitos.add(`${doRdo}|${r.data}`);
      conflitos.add(`${doCadastro}|${r.data}`);
      continue;
    }
    const mat = doRdo || doCadastro;
    if (!mat) { efetivoSemChave += 1; continue; }
    registrar(mat, r);
  }
  for (const r of rdoPorId.values()) {
    const mat = r.encarregado_employee_id ? matPorEmp.get(r.encarregado_employee_id) : undefined;
    if (mat) registrar(mat, r);
  }
  return { equipesPorChave, semEquipe, conflitos, matriculasRepetidas, efetivoSemChave };
}

export interface LinhaVinculada extends LinhaPonto {
  status: StatusVinculo;
  equipe: string | null;
  /** Equipes candidatas quando há mais de uma (para conferência humana). */
  equipesCandidatas: string[];
}

/**
 * `conflitosPendentes`: chaves "matricula_key|data" com versão divergente aguardando decisão.
 * Esses dias ficam fora do ranking até a decisão (não se escolhe uma versão automaticamente).
 */
export function vincularEquipes(linhas: LinhaPonto[], idx: IndiceRdo, conflitosPendentes: Set<string> = new Set()): LinhaVinculada[] {
  return linhas.map((l) => {
    const chave = `${l.matriculaKey}|${l.data}`;
    const equipes = idx.equipesPorChave.get(chave);
    const candidatas = equipes ? [...equipes.values()].sort((a, b) => a.localeCompare(b, "pt-BR")) : [];
    let status: StatusVinculo;
    if (conflitosPendentes.has(chave)) status = "conflito_versao";
    else if (idx.matriculasRepetidas.has(l.matriculaKey)) status = "matricula_repetida_cadastro";
    else if (idx.conflitos.has(chave)) status = "conflito_matricula";
    else if (candidatas.length > 1 || (candidatas.length === 1 && idx.semEquipe.has(chave))) status = "equipes_multiplas";
    else if (candidatas.length === 1) status = "ok";
    else if (idx.semEquipe.has(chave)) status = "rdo_sem_equipe";
    else status = "sem_rdo";
    return { ...l, status, equipe: status === "ok" ? candidatas[0] : null, equipesCandidatas: candidatas };
  });
}

// ─── Totais e ranking pelo período selecionado ───────────────────────────────

export interface TotalEquipe {
  equipe: string; he70: number; he100: number; heTotal: number; noturno: number;
  pessoas: number; dias: number;
}
export interface TotalPendencia { status: StatusVinculo; he70: number; he100: number; heTotal: number; linhas: number; pessoas: number }

export interface RankingPeriodo {
  inicio: string; fim: string;
  ranking: TotalEquipe[];
  pendencias: TotalPendencia[];
  heVinculada: number;
  hePendente: number;
  /** false quando as horas pendentes poderiam mudar quem está em 1º lugar. */
  liderConfirmado: boolean;
}

const r2 = (n: number) => Number(n.toFixed(2));

export function calcularRanking(linhas: LinhaVinculada[], inicio: string, fim: string): RankingPeriodo {
  const noPeriodo = linhas.filter((l) => l.data >= inicio && l.data <= fim);
  const porEquipe = new Map<string, { rot: string; he70: number; he100: number; not: number; pessoas: Set<string>; dias: number }>();
  const porPend = new Map<StatusVinculo, { he70: number; he100: number; linhas: number; pessoas: Set<string> }>();

  for (const l of noPeriodo) {
    if (l.status === "ok" && l.equipe) {
      const k = normalizarEquipe(l.equipe);
      const a = porEquipe.get(k) || { rot: l.equipe, he70: 0, he100: 0, not: 0, pessoas: new Set<string>(), dias: 0 };
      a.he70 += l.he70; a.he100 += l.he100; a.not += l.noturno; a.pessoas.add(l.matriculaKey); a.dias += 1;
      porEquipe.set(k, a);
    } else {
      const a = porPend.get(l.status) || { he70: 0, he100: 0, linhas: 0, pessoas: new Set<string>() };
      a.he70 += l.he70; a.he100 += l.he100; a.linhas += 1; a.pessoas.add(l.matriculaKey);
      porPend.set(l.status, a);
    }
  }

  const ranking: TotalEquipe[] = [...porEquipe.values()].map((a) => ({
    equipe: a.rot, he70: r2(a.he70), he100: r2(a.he100), heTotal: r2(a.he70 + a.he100),
    noturno: r2(a.not), pessoas: a.pessoas.size, dias: a.dias,
  })).sort((a, b) => b.heTotal - a.heTotal || a.equipe.localeCompare(b.equipe, "pt-BR"));

  const pendencias: TotalPendencia[] = [...porPend.entries()].map(([status, a]) => ({
    status, he70: r2(a.he70), he100: r2(a.he100), heTotal: r2(a.he70 + a.he100), linhas: a.linhas, pessoas: a.pessoas.size,
  })).sort((a, b) => b.heTotal - a.heTotal);

  const heVinculada = r2(ranking.reduce((s, t) => s + t.heTotal, 0));
  const hePendente = r2(pendencias.reduce((s, t) => s + t.heTotal, 0));
  const vantagem = ranking.length === 0 ? 0 : ranking.length === 1 ? ranking[0].heTotal : ranking[0].heTotal - ranking[1].heTotal;
  const liderConfirmado = ranking.length > 0 && ranking[0].heTotal > 0 && hePendente < vantagem;

  return { inicio, fim, ranking, pendencias, heVinculada, hePendente, liderConfirmado };
}

// ─── Workbook → matriz de células ────────────────────────────────────────────

/** Converte a 1ª aba que tiver cabeçalho reconhecível em matriz de células (mantém w/z para horas). */
export function matrizDaAba(sheet: Record<string, unknown> | undefined, decodeRange: (r: string) => { s: { r: number; c: number }; e: { r: number; c: number } }, encodeCell: (a: { r: number; c: number }) => string): CelulaPlanilha[][] {
  if (!sheet?.["!ref"]) return [];
  const range = decodeRange(String(sheet["!ref"]));
  const maxLinhas = Math.min(range.e.r, range.s.r + 20000);
  const out: CelulaPlanilha[][] = [];
  for (let r = 0; r <= maxLinhas; r += 1) {
    const row: CelulaPlanilha[] = [];
    if (r >= range.s.r) {
      for (let c = 0; c <= Math.min(range.e.c, 60); c += 1) row[c] = (sheet[encodeCell({ r, c })] as CelulaPlanilha) || null;
    }
    out.push(row);
  }
  return out;
}

export const LIMITE_BYTES_EXCEL = 10 * 1024 * 1024;

export function validarArquivoExcel(f: { name: string; size: number }): string | null {
  if (!/\.xlsx$/i.test(f.name)) return "Envie um arquivo .xlsx (Excel).";
  if (f.size <= 0) return "Arquivo vazio.";
  if (f.size > LIMITE_BYTES_EXCEL) return "Arquivo acima de 10 MB.";
  return null;
}

export function diasNoPeriodo(inicio: string, fim: string): number {
  const a = Date.parse(`${inicio}T00:00:00Z`);
  const b = Date.parse(`${fim}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

// ─── Carga de referências (somente SELECT) ───────────────────────────────────

type RespostaLeitura = { data: unknown[] | null; error: unknown };
/** Somente os métodos de leitura usados aqui (nenhum insert/update/delete). */
export interface ConsultaLeitura {
  select(colunas: string): ConsultaLeitura;
  eq(coluna: string, valor: string | boolean): ConsultaLeitura;
  gte(coluna: string, valor: string): ConsultaLeitura;
  lte(coluna: string, valor: string): ConsultaLeitura;
  in(coluna: string, valores: string[]): ConsultaLeitura;
  order(coluna: string): ConsultaLeitura;
  range(de: number, ate: number): PromiseLike<RespostaLeitura>;
}
export interface ClienteLeitura { from(tabela: string): ConsultaLeitura }

async function lerTudo<T>(build: (from: number, to: number) => PromiseLike<RespostaLeitura>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...((data || []) as T[]));
    if ((data || []).length < 1000) return out;
    if (out.length >= 50000) throw new Error("Volume de RDO acima do limite da conferência.");
  }
}

export interface ReferenciasRdo { empregados: EmpregadoRef[]; rdos: RdoRef[]; efetivo: EfetivoRef[] }

/** Apenas leituras. Empregados de todos os status (a matrícula pode ser de demitido no período). */
export async function carregarReferenciasRdo(sb: ClienteLeitura, companyId: string, inicio: string, fim: string): Promise<ReferenciasRdo> {
  const [empregados, rdos] = await Promise.all([
    lerTudo<EmpregadoRef>((f, t) => sb.from("employees").select("id,matricula,equipe").eq("company_id", companyId).order("id").range(f, t)),
    lerTudo<RdoRef>((f, t) => sb.from("rdo_diarios").select("id,data,equipe,status_validacao,tipo_rdo,encarregado_employee_id")
      .eq("company_id", companyId).gte("data", inicio).lte("data", fim).order("data").order("id").range(f, t)),
  ]);
  const ids = rdos.filter(rdoValido).map((r) => r.id);
  const lotes: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) lotes.push(ids.slice(i, i + 100));
  const efetivo = (await Promise.all(lotes.map((lote) =>
    lerTudo<EfetivoRef>((f, t) => sb.from("rdo_efetivo").select("rdo_id,employee_id,matricula,nome").in("rdo_id", lote).order("id").range(f, t))))).flat();
  return { empregados, rdos, efetivo };
}
