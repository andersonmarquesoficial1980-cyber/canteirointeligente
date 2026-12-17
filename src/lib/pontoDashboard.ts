/**
 * Dashboard da Conferência de Ponto (WF Dashboards → Gestão de Pessoas).
 *
 * Só organiza para exibição o que a apuração existente já calcula (pontoExcelConferencia / pontoExcelHistorico):
 * vínculo de equipe pelo RDO (matrícula + data), ranking, pendências e avisos de batidas.
 * Não recalcula horas, não muda vínculos e não infere equipe de outro dia.
 */
import {
  ALERTA_LABEL, STATUS_VINCULO_LABEL,
  type AlertaBatida, type LinhaVinculada, type RankingPeriodo, type StatusVinculo, type TipoAlerta, type TotalEquipe,
} from "@/lib/pontoExcelConferencia";

// ─── Período ────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
export const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export type PresetPeriodo = "semana_anterior" | "semana_atual" | "mes_atual" | "mes_anterior";
export const PRESET_LABEL: Record<PresetPeriodo, string> = {
  semana_anterior: "Semana anterior",
  semana_atual: "Semana atual",
  mes_atual: "Mês atual",
  mes_anterior: "Mês anterior",
};

/** Semanas de segunda a domingo; meses do dia 1 ao último dia. Datas locais (sem deslocamento de fuso). */
export function periodoDoPreset(preset: PresetPeriodo, hoje = new Date()): { inicio: string; fim: string } {
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  if (preset === "semana_atual" || preset === "semana_anterior") {
    const desdeSegunda = (base.getDay() + 6) % 7;
    const seg = new Date(base); seg.setDate(base.getDate() - desdeSegunda - (preset === "semana_anterior" ? 7 : 0));
    const dom = new Date(seg); dom.setDate(seg.getDate() + 6);
    return { inicio: isoLocal(seg), fim: isoLocal(dom) };
  }
  const desloc = preset === "mes_anterior" ? -1 : 0;
  const ini = new Date(base.getFullYear(), base.getMonth() + desloc, 1);
  const fim = new Date(base.getFullYear(), base.getMonth() + desloc + 1, 0);
  return { inicio: isoLocal(ini), fim: isoLocal(fim) };
}

export const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Todas as datas do intervalo, inclusive. Vazio se o intervalo for inválido. */
export function datasDoPeriodo(inicio: string, fim: string): string[] {
  if (!ISO_RE.test(inicio) || !ISO_RE.test(fim) || inicio > fim) return [];
  const out: string[] = [];
  const [y, m, d] = inicio.split("-").map(Number);
  const cur = new Date(y, m - 1, d);
  for (let i = 0; i < 400; i += 1) {
    const iso = isoLocal(cur);
    if (iso > fim) break;
    out.push(iso);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

// ─── Acesso ─────────────────────────────────────────────────────────────────

/**
 * Espelha a regra do banco (fn_ponto_he_can_write_company) que libera a leitura do histórico de ponto.
 * Só serve para explicar na tela por que não há dados; quem decide o acesso continua sendo o banco (RLS).
 */
export function podeVerHistoricoPonto(role: string | null | undefined, perfil: string | null | undefined): boolean {
  const r = (role || "").toLowerCase();
  if (r === "superadmin" || r === "admin") return true;
  return ["Administrador", "Gerente", "RH", "Gestão de Pessoas"].includes(perfil || "");
}

// ─── Evidência por motivo (o que o sistema sabe, sem hipótese) ──────────────

export const MOTIVO_EXPLICACAO: Record<StatusVinculo, string> = {
  ok: "Um RDO válido da data cita esta matrícula e informa a equipe.",
  sem_rdo: "Nenhum RDO válido (enviado ou validado; rascunho e RDO automático não contam) cita esta matrícula nesta data. A equipe não é informada: não se usa a equipe de outro dia.",
  equipes_multiplas: "RDOs de equipes diferentes citam esta matrícula na mesma data. O sistema não escolhe uma delas.",
  rdo_sem_equipe: "Um RDO da data cita esta matrícula, mas está sem equipe preenchida.",
  conflito_matricula: "A matrícula escrita no RDO é diferente da matrícula do cadastro da pessoa vinculada.",
  matricula_repetida_cadastro: "Esta matrícula aparece em mais de um funcionário no cadastro; não dá para saber de quem é.",
  conflito_versao: "O dia foi reenviado com valores diferentes e aguarda decisão na Conferência de Ponto. Fica fora dos totais até a decisão.",
};

export function evidenciaDaLinha(l: LinhaVinculada): string {
  switch (l.status) {
    case "ok": return `RDO válido de ${l.equipe} em ${br(l.data)} cita a matrícula.`;
    case "equipes_multiplas":
      return l.equipesCandidatas.length
        ? `Equipes nos RDOs da data: ${l.equipesCandidatas.join(", ")}${l.equipesCandidatas.length === 1 ? " e um RDO sem equipe" : ""}. Nenhuma foi escolhida.`
        : MOTIVO_EXPLICACAO.equipes_multiplas;
    default: return MOTIVO_EXPLICACAO[l.status];
  }
}

// ─── Modelo do painel ───────────────────────────────────────────────────────

export const br = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "—");
export const brCurto = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
/** Horas decimais → "h:mm" (mesma convenção da Conferência). */
export const hm = (n: number) => {
  const neg = n < 0; const m = Math.round(Math.abs(n) * 60);
  return `${neg ? "-" : ""}${Math.floor(m / 60)}:${pad(m % 60)}`;
};

const r2 = (n: number) => Number(n.toFixed(2));
const chave = (matriculaKey: string, data: string) => `${matriculaKey}|${data}`;

export interface LinhaDetalhe {
  chave: string;
  data: string;
  matricula: string;
  nome: string;
  cargo: string;
  /** Equipe só quando o vínculo é "ok"; nos demais casos é null (não informada). */
  equipe: string | null;
  equipesCandidatas: string[];
  status: StatusVinculo;
  motivo: string;
  evidencia: string;
  he70: number; he100: number; heTotal: number; noturno: number;
  batidasTexto: Array<string | null>;
  alertas: AlertaBatida[];
  /** Jornada que atravessa a meia-noite (aviso informativo, não erro). */
  viraDia: boolean;
}

export interface MotivoPendencia { status: StatusVinculo; rotulo: string; explicacao: string; linhas: number; pessoas: number; he70: number; he100: number; heTotal: number }
export interface GrupoAviso { tipo: TipoAlerta; rotulo: string; severidade: "suspeita" | "info"; ocorrencias: number; pessoas: number; heTotal: number }

export type Lideranca =
  | { tipo: "sem_he" }
  | { tipo: "sem_ranking"; hePendente: number }
  | { tipo: "confirmada"; lider: TotalEquipe; vantagem: number; hePendente: number }
  | { tipo: "em_aberto"; lider: TotalEquipe; vantagem: number; hePendente: number; segundo?: TotalEquipe };

export interface PainelPonto {
  datasPeriodo: string[];
  datasComDados: string[];
  datasSemDados: string[];
  linhas: number;
  pessoas: number;
  he70: number; he100: number; heTotal: number; noturno: number;
  heVinculada: number; hePendente: number;
  ranking: TotalEquipe[];
  lideranca: Lideranca;
  pendencias: MotivoPendencia[];
  linhasPendentes: number;
  avisos: GrupoAviso[];
  suspeitas: number;
  informativos: number;
  detalhes: LinhaDetalhe[];
  efetivoSemChave: number;
}

/**
 * Monta o painel a partir do resultado da apuração existente. `ranking` vem de calcularRanking e
 * `vinculadas` de vincularEquipes, sem alteração: totais e liderança são os mesmos da Conferência.
 */
export function montarPainelPonto(input: {
  inicio: string; fim: string;
  vinculadas: LinhaVinculada[];
  alertas: AlertaBatida[];
  ranking: RankingPeriodo;
  efetivoSemChave: number;
}): PainelPonto {
  const { inicio, fim, ranking } = input;
  const vinculadas = input.vinculadas.filter((l) => l.data >= inicio && l.data <= fim);
  const alertas = input.alertas.filter((a) => a.data >= inicio && a.data <= fim);

  const datasPeriodo = datasDoPeriodo(inicio, fim);
  const comDados = new Set(vinculadas.map((l) => l.data));
  const datasComDados = datasPeriodo.filter((d) => comDados.has(d));
  const datasSemDados = datasPeriodo.filter((d) => !comDados.has(d));

  // analisarBatidas grava a matrícula como veio na linha; casa alerta e linha por (matrícula original, data).
  const chavePorOriginal = new Map(vinculadas.map((l) => [`${l.matricula}|${l.data}`, chave(l.matriculaKey, l.data)]));
  const alertasPorLinha = new Map<string, AlertaBatida[]>();
  for (const a of alertas) {
    const k = chavePorOriginal.get(`${a.matricula}|${a.data}`);
    if (!k) continue;
    alertasPorLinha.set(k, [...(alertasPorLinha.get(k) || []), a]);
  }

  const detalhes: LinhaDetalhe[] = vinculadas.map((l) => {
    const k = chave(l.matriculaKey, l.data);
    const al = alertasPorLinha.get(k) || [];
    return {
      chave: k, data: l.data, matricula: l.matricula, nome: l.nome, cargo: l.cargo,
      equipe: l.status === "ok" ? l.equipe : null,
      equipesCandidatas: l.equipesCandidatas,
      status: l.status, motivo: STATUS_VINCULO_LABEL[l.status], evidencia: evidenciaDaLinha(l),
      he70: l.he70, he100: l.he100, heTotal: r2(l.he70 + l.he100), noturno: l.noturno,
      batidasTexto: l.batidasTexto, alertas: al,
      viraDia: al.some((a) => a.tipo === "VIRADA_DIA" || a.tipo === "VIRADA_MULTIPLA"),
    };
  }).sort((a, b) => a.data.localeCompare(b.data) || a.nome.localeCompare(b.nome, "pt-BR") || a.matricula.localeCompare(b.matricula));

  const heDaLinha = new Map(detalhes.map((d) => [d.chave, d.heTotal]));
  const avisosMap = new Map<TipoAlerta, { sev: "suspeita" | "info"; n: number; pessoas: Set<string>; linhas: Set<string> }>();
  for (const [k, lista] of alertasPorLinha) {
    for (const a of lista) {
      const g = avisosMap.get(a.tipo) || { sev: a.severidade, n: 0, pessoas: new Set<string>(), linhas: new Set<string>() };
      g.n += 1; g.pessoas.add(k.split("|")[0]); g.linhas.add(k);
      avisosMap.set(a.tipo, g);
    }
  }
  const avisos: GrupoAviso[] = [...avisosMap.entries()].map(([tipo, g]) => ({
    tipo, rotulo: ALERTA_LABEL[tipo], severidade: g.sev, ocorrencias: g.n, pessoas: g.pessoas.size,
    heTotal: r2([...g.linhas].reduce((s, k) => s + (heDaLinha.get(k) || 0), 0)),
  })).sort((a, b) => (a.severidade === b.severidade ? b.ocorrencias - a.ocorrencias : a.severidade === "suspeita" ? -1 : 1));

  const pendencias: MotivoPendencia[] = ranking.pendencias.map((p) => ({
    status: p.status, rotulo: STATUS_VINCULO_LABEL[p.status], explicacao: MOTIVO_EXPLICACAO[p.status],
    linhas: p.linhas, pessoas: p.pessoas, he70: p.he70, he100: p.he100, heTotal: p.heTotal,
  }));

  const he70 = r2(vinculadas.reduce((s, l) => s + l.he70, 0));
  const he100 = r2(vinculadas.reduce((s, l) => s + l.he100, 0));

  return {
    datasPeriodo, datasComDados, datasSemDados,
    linhas: vinculadas.length,
    pessoas: new Set(vinculadas.map((l) => l.matriculaKey)).size,
    he70, he100, heTotal: r2(he70 + he100),
    noturno: r2(vinculadas.reduce((s, l) => s + l.noturno, 0)),
    heVinculada: ranking.heVinculada, hePendente: ranking.hePendente,
    ranking: ranking.ranking,
    lideranca: lideranca(ranking),
    pendencias,
    linhasPendentes: vinculadas.filter((l) => l.status !== "ok").length,
    avisos,
    suspeitas: alertas.filter((a) => a.severidade === "suspeita").length,
    informativos: alertas.filter((a) => a.severidade === "info").length,
    detalhes,
    efetivoSemChave: input.efetivoSemChave,
  };
}

/** Usa o mesmo critério de calcularRanking (liderConfirmado); só descreve o caso. */
export function lideranca(r: RankingPeriodo): Lideranca {
  const [lider, segundo] = r.ranking;
  if (!lider) return { tipo: "sem_ranking", hePendente: r.hePendente };
  if (lider.heTotal <= 0 && r.hePendente <= 0) return { tipo: "sem_he" };
  const vantagem = r2(segundo ? lider.heTotal - segundo.heTotal : lider.heTotal);
  return r.liderConfirmado
    ? { tipo: "confirmada", lider, vantagem, hePendente: r.hePendente }
    : { tipo: "em_aberto", lider, vantagem, hePendente: r.hePendente, segundo };
}

/** Filtro dos detalhes (não muda totais nem ranking). */
export function filtrarDetalhes(linhas: LinhaDetalhe[], f: { busca?: string; filtro?: "todas" | "pendentes" | "avisos" | StatusVinculo }): LinhaDetalhe[] {
  const q = (f.busca || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return linhas.filter((l) => {
    const filtro = f.filtro || "todas";
    if (filtro === "pendentes" && l.status === "ok") return false;
    if (filtro === "avisos" && !l.alertas.some((a) => a.severidade === "suspeita")) return false;
    if (filtro !== "todas" && filtro !== "pendentes" && filtro !== "avisos" && l.status !== filtro) return false;
    if (!q) return true;
    const alvo = [l.nome, l.matricula, l.equipe || "", ...l.equipesCandidatas, br(l.data), l.data]
      .join(" ").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
    return alvo.includes(q);
  });
}
