/**
 * BancoHoras — Saldo por funcionário
 *
 * Modo A (preferencial): resumo importado de jornada (ponto_he_resumo_mensal)
 * Modo B (fallback): cálculo a partir de ponto_registros
 */
import { useState, useEffect, useMemo } from "react";
import { ArrowLeft, Clock, TrendingUp, TrendingDown, Search, FileSpreadsheet, Lock, Unlock, RotateCcw, X, Printer, SlidersHorizontal, Upload, CheckCircle2, AlertTriangle } from "lucide-react";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { escapeHtml } from "@/lib/escapeHtml";
import { Link } from "react-router-dom";
import { ConferenciaPontoExcelPainel, useConferenciaPontoExcel } from "@/components/gestaoPessoas/ConferenciaPontoExcel";
import type { ClienteLeitura } from "@/lib/pontoExcelConferencia";
import type { ClienteEscrita } from "@/lib/pontoExcelHistorico";
import { HistoricoPontoExcelProcessamento, ImportarSemanaExcel, useHistoricoPontoExcel } from "@/components/gestaoPessoas/HistoricoPontoExcel";

interface Funcionario { id: string; nome: string; funcao: string; matricula: string; equipe: string; }
interface Registro {
  id?: string;
  staff_id: string;
  data: string;
  hora: string;
  tipo: string;
  turno: string | null;
  metodo?: string | null;
}

interface SaldoFuncionario {
  funcionario: Funcionario;
  horasTrabalhadas: number;
  horasPrevistas: number;
  saldo: number;
  diasTrabalhados: number;
}

interface AjusteSnapshot {
  he_70_horas: number;
  he_100_horas: number;
  total_horas_extras_horas: number;
  credito_horas: number;
  debito_horas: number;
  at: string;
  by?: string | null;
  motivo?: string | null;
}

interface AjusteDiario {
  data: string;
  he70_reducao: number;
  he100_reducao: number;
  motivo: string;
  at: string;
  by?: string | null;
  entrada1_antes?: string;
  saida1_antes?: string;
  entrada2_antes?: string;
  saida2_antes?: string;
  entrada1_depois?: string;
  saida1_depois?: string;
  entrada2_depois?: string;
  saida2_depois?: string;
  he_dia_antes?: number;
  he_dia_depois?: number;
}

interface LinhaHistoricoDiario {
  data: string;
  entrada1Id?: string | null;
  saida1Id?: string | null;
  entrada2Id?: string | null;
  saida2Id?: string | null;
  entrada1: string;
  saida1: string;
  entrada2: string;
  saida2: string;
  entrada1Original: string;
  saida1Original: string;
  entrada2Original: string;
  saida2Original: string;
  horasOriginais: number;
  horasTrabalhadas: number;
  saldoEstimado: number;
  motivo: string;
}

interface ResumoImportado {
  id: string;
  employee_id?: string | null;
  colaborador_nome: string;
  equipe_nome: string | null;
  periodo_inicio?: string | null;
  periodo_fim?: string | null;
  credito_horas: number;
  debito_horas: number;
  horas_normais: number;
  he_70_horas: number;
  he_100_horas: number;
  adicional_noturno_horas: number;
  total_horas_extras_horas: number;
  updated_at?: string | null;
  payload?: {
    he_manual?: {
      initial?: AjusteSnapshot;
      last?: AjusteSnapshot;
      history?: AjusteSnapshot[];
      daily_adjustments?: AjusteDiario[];
    };
    he_before?: {
      he_70_horas?: number;
      he_100_horas?: number;
      total_horas_extras_horas?: number;
      credito_horas?: number;
      debito_horas?: number;
      at?: string;
      source?: string;
    };
    [key: string]: any;
  } | null;
}

interface CompetenciaStatus {
  status: "aberto" | "fechado";
  observacao: string | null;
  fechado_em: string | null;
  reaberto_em: string | null;
}

interface ImportPdfJob {
  id: string;
  competencia: string;
  equipe_nome: string | null;
  status: string;
  metadata?: Record<string, any> | null;
  created_at: string;
  applied_at?: string | null;
}

type FiltroSaldo = "TODOS" | "POSITIVOS" | "NEGATIVOS";
interface ResumoImportadoEnriquecido extends ResumoImportado {
  equipe_label: string;
  funcao_label: string;
  saldo: number;
  resumo_estimado_por_batidas?: boolean;
}

interface ComparativoAjuste {
  colaborador: string;
  equipe: string;
  funcao: string;
  he70_antes: number;
  he70_depois: number;
  he100_antes: number;
  he100_depois: number;
  total_antes: number;
  total_depois: number;
  reducao_total: number;
  credito_antes: number;
  credito_depois: number;
  debito_antes: number;
  debito_depois: number;
  atualizado_em: string;
  motivo: string;
}

interface AnaliseEquipeAlerta {
  equipe: string;
  colaborador: string;
  funcao: string;
  he_total: number;
  credito_horas: number;
  debito_horas: number;
  saldo: number;
  mediana_equipe: number;
  desvio_abs_horas: number;
  score_robusto: number;
  severidade: "CRITICO" | "ALERTA" | "ATENCAO";
  acao_prioritaria: string;
  recomendacao: string;
}

interface AnaliseEquipeResumo {
  equipe: string;
  colaboradores: number;
  media_he: number;
  mediana_he: number;
  minimo_he: number;
  maximo_he: number;
  amplitude_he: number;
  desvio_padrao_he: number;
  cv_percent: number;
  alertas: number;
  risco_score: number;
  risco_nivel: "BAIXO" | "MEDIO" | "ALTO" | "CRITICO";
}

function fmtHoras(h: number): string {
  const abs = Math.abs(h);
  const hh = Math.floor(abs);
  const mm = Math.round((abs - hh) * 60);
  const sinal = h < 0 ? "-" : h > 0 ? "+" : "";
  return `${sinal}${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function fmtDec(v: number): string {
  return Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function calcMedia(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((acc, n) => acc + n, 0) / nums.length;
}

function calcMediana(nums: number[]): number {
  if (nums.length === 0) return 0;
  const arr = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 0 ? (arr[mid - 1] + arr[mid]) / 2 : arr[mid];
}

function calcDesvioPadrao(nums: number[]): number {
  if (nums.length <= 1) return 0;
  const media = calcMedia(nums);
  const variancia = nums.reduce((acc, n) => acc + ((n - media) ** 2), 0) / nums.length;
  return Math.sqrt(variancia);
}

function sugerirAcaoAlerta(a: {
  severidade: "CRITICO" | "ALERTA" | "ATENCAO";
  saldo: number;
  desvio_abs_horas: number;
}): { acao: string; recomendacao: string } {
  if (a.severidade === "CRITICO") {
    if (a.saldo >= 0) {
      return {
        acao: "Auditar batidas e autorização de H.E.",
        recomendacao: "Comparar histórico diário com escala/equipe e validar se houve evento operacional excepcional.",
      };
    }
    return {
      acao: "Revisar faltas/jornada do período",
      recomendacao: "Conferir ausência, erro de marcação ou alocação indevida na equipe antes de fechar competência.",
    };
  }

  if (a.severidade === "ALERTA") {
    if (a.desvio_abs_horas >= 5) {
      return {
        acao: "Validar coerência com líderes da equipe",
        recomendacao: "Confirmar se a diferença era esperada pela operação (cobertura, apoio, plantão, deslocamento).",
      };
    }
    return {
      acao: "Monitorar próximos fechamentos",
      recomendacao: "Se repetir por 2 competências, abrir revisão de escala e distribuição de carga na equipe.",
    };
  }

  return {
    acao: "Acompanhar tendência",
    recomendacao: "Discrepância leve; manter observação e priorizar casos críticos/alerta nesta rodada.",
  };
}

function toMin(hora: string): number {
  const [h, m] = hora.split(":").map(Number);
  return h * 60 + (m || 0);
}

function fmtDateTime(dt: string | null): string {
  if (!dt) return "";
  return new Date(dt).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeText(v: string): string {
  // Evita \p{Diacritic} por compatibilidade com WebView/Safari antigos
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizeMatricula(v: string): string {
  const raw = String(v || "").replace(/[^0-9a-zA-Z]/g, "").toLowerCase();
  if (!raw) return "";
  if (/^\d+$/.test(raw)) {
    const semZero = raw.replace(/^0+/, "");
    return semZero || "0";
  }
  return raw;
}

function fmtDate(d: string): string {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  if (!y || !m || !day) return d;
  return `${day}/${m}/${y}`;
}

function excelDateSerial(isoDate: string): number | null {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utc = Date.UTC(year, month - 1, day);
  if (Number.isNaN(utc)) return null;
  // Excel epoch (Windows): 1899-12-30
  return (utc - Date.UTC(1899, 11, 30)) / 86400000;
}

function excelTimeFraction(hora: string): number | null {
  const h = normalizarHoraInput(hora);
  if (!h) return null;
  const [hh, mm] = h.split(":").map(Number);
  return ((hh * 60) + mm) / 1440;
}

function parseHorasInput(v: string): number {
  const raw = String(v || "").trim();
  if (!raw) return NaN;

  const clean = raw.includes(",")
    ? raw.replace(/\./g, "").replace(",", ".")
    : raw.replace(/\s+/g, "");

  const n = Number(clean);
  return Number.isFinite(n) ? n : NaN;
}

function eachDateIso(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  const start = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return out;

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    out.push(`${y}-${m}-${day}`);
  }
  return out;
}

function fmtHoraCurta(hora: string | null | undefined): string {
  if (!hora) return "-";
  const [h, m] = hora.split(":");
  if (h == null || m == null) return "-";
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
}

function normalizarHoraInput(v: string): string | null {
  const raw = String(v || "").trim();
  if (!raw || raw === "-") return null;
  const m = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function horaOuTraco(v?: string | null): string {
  if (!v || v === "-") return "-";
  return normalizarHoraInput(v) || "-";
}

function calcHorasPorBatidasDiretas(entrada1: string, saida1: string, entrada2: string, saida2: string): number {
  const pares: Array<[string, string]> = [];
  const p1e = normalizarHoraInput(entrada1);
  const p1s = normalizarHoraInput(saida1);
  const p2e = normalizarHoraInput(entrada2);
  const p2s = normalizarHoraInput(saida2);
  if (p1e && p1s) pares.push([p1e, p1s]);
  if (p2e && p2s) pares.push([p2e, p2s]);
  if (pares.length === 0) return 0;

  let totalMin = 0;
  for (const [ent, sai] of pares) {
    let diff = toMin(sai) - toMin(ent);
    if (diff < 0) diff += 24 * 60;
    totalMin += diff;
  }
  return Number((totalMin / 60).toFixed(2));
}

function calcHorasTrabalhadasPorDia(regs: Registro[]): number {
  const entradas = regs.filter((r) => r.tipo === "entrada").sort((a, b) => a.hora.localeCompare(b.hora));
  const saidas = regs.filter((r) => r.tipo === "saida").sort((a, b) => a.hora.localeCompare(b.hora));
  return calcHorasPorBatidasDiretas(
    entradas[0]?.hora || "",
    saidas[0]?.hora || "",
    entradas[1]?.hora || "",
    saidas[1]?.hora || "",
  );
}

function extrairBatidasPorDia(regs: Registro[]): {
  entrada1Id?: string | null;
  saida1Id?: string | null;
  entrada2Id?: string | null;
  saida2Id?: string | null;
  entrada1: string;
  saida1: string;
  entrada2: string;
  saida2: string;
} {
  const entradas = regs.filter((r) => r.tipo === "entrada").sort((a, b) => a.hora.localeCompare(b.hora));
  const saidas = regs.filter((r) => r.tipo === "saida").sort((a, b) => a.hora.localeCompare(b.hora));
  return {
    entrada1Id: entradas[0]?.id || null,
    saida1Id: saidas[0]?.id || null,
    entrada2Id: entradas[1]?.id || null,
    saida2Id: saidas[1]?.id || null,
    entrada1: fmtHoraCurta(entradas[0]?.hora),
    saida1: fmtHoraCurta(saidas[0]?.hora),
    entrada2: fmtHoraCurta(entradas[1]?.hora),
    saida2: fmtHoraCurta(saidas[1]?.hora),
  };
}

if (typeof window !== "undefined") {
  try {
    GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).toString();
  } catch {
    // fallback: em alguns ambientes sem import.meta.url, o pdf.js tenta worker default
  }
}

type ParsedBatidaPdf = {
  data: string;
  entrada1?: string;
  saida1?: string;
  entrada2?: string;
  saida2?: string;
  entrada3?: string;
  saida3?: string;
  credito_horas?: number;
  debito_horas?: number;
  horas_normais?: number;
  he_70_horas?: number;
  he_100_horas?: number;
  adicional_noturno_horas?: number;
  linha_origem?: string;
};

type ParsedColaboradorPdf = {
  nome: string;
  matricula?: string;
  equipe?: string;
  funcao?: string;
  periodo_inicio: string;
  periodo_fim: string;
  credito_horas: number;
  debito_horas: number;
  horas_normais: number;
  he_70_horas: number;
  he_100_horas: number;
  adicional_noturno_horas: number;
  total_horas_extras_horas: number;
  batidas: ParsedBatidaPdf[];
};

function parseHoraTokenParaDecimal(token: string | null | undefined): number {
  const raw = String(token || "").trim();
  if (!raw) return 0;

  const hhmm = raw.match(/^(\d{1,3}):(\d{2})$/);
  if (hhmm) {
    const hh = Number(hhmm[1]);
    const mm = Number(hhmm[2]);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 0;
    return Number((hh + (mm / 60)).toFixed(2));
  }

  const dec = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const num = Number(dec);
  return Number.isFinite(num) ? Number(num.toFixed(2)) : 0;
}

function brDateToIso(raw: string): string | null {
  const m = String(raw || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function sanitizeTextForJson(raw: string | null | undefined): string {
  return String(raw || "")
    // remove controles não imprimíveis (exceto tab/newline/cr)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    // remove surrogates isolados que podem quebrar jsonb no Postgres
    .replace(/[\uD800-\uDFFF]/g, "")
    .trim();
}

function sanitizeParsedPayload(colaboradores: ParsedColaboradorPdf[]): ParsedColaboradorPdf[] {
  return colaboradores.map((c) => ({
    ...c,
    nome: sanitizeTextForJson(c.nome),
    matricula: c.matricula ? sanitizeTextForJson(c.matricula) : undefined,
    equipe: c.equipe ? sanitizeTextForJson(c.equipe) : undefined,
    funcao: c.funcao ? sanitizeTextForJson(c.funcao) : undefined,
    batidas: (c.batidas || []).map((b) => ({
      ...b,
      linha_origem: b.linha_origem ? sanitizeTextForJson(b.linha_origem) : undefined,
    })),
  }));
}

function linhaPareceNomeColaborador(line: string): boolean {
  const raw = String(line || "").trim();
  if (raw.length < 8) return false;
  if (/\d{2}\/\d{2}\/\d{4}/.test(raw)) return false;
  if (/^(cr[eé]dito|d[eé]bito|he\s*70|he\s*100|ad\.?\s*noturno|horas\s+normais|saldo)/i.test(raw)) return false;

  const semPontuacao = raw.replace(/[0-9:.,;()\[\]{}\-_/\\]/g, "").trim();
  return semPontuacao.split(" ").length >= 2 && semPontuacao === semPontuacao.toUpperCase();
}

async function extrairColaboradoresDoPdfPontoMais(files: File[], periodoInicioRef: string, periodoFimRef: string, equipePadrao?: string): Promise<{ colaboradores: ParsedColaboradorPdf[]; totalBatidas: number }> {
  const periodoInicio = periodoInicioRef;
  const periodoFim = periodoFimRef;

  const byKey = new Map<string, ParsedColaboradorPdf>();
  let totalBatidas = 0;

  const garantirColaborador = (nome: string, matricula?: string | null): ParsedColaboradorPdf => {
    const nomeLimpo = String(nome || "").trim();
    const mat = String(matricula || "").trim();
    const key = `${normalizeText(nomeLimpo)}|${normalizeMatricula(mat)}`;

    const existente = byKey.get(key);
    if (existente) return existente;

    const novo: ParsedColaboradorPdf = {
      nome: nomeLimpo,
      matricula: mat || undefined,
      equipe: equipePadrao || undefined,
      funcao: undefined,
      periodo_inicio: periodoInicio,
      periodo_fim: periodoFim,
      credito_horas: 0,
      debito_horas: 0,
      horas_normais: 0,
      he_70_horas: 0,
      he_100_horas: 0,
      adicional_noturno_horas: 0,
      total_horas_extras_horas: 0,
      batidas: [],
    };

    byKey.set(key, novo);
    return novo;
  };

  const HORA_RE = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g;
  const DATA_RE = /\b(\d{2}\/\d{2}\/\d{4})\b/;

  for (const file of files) {
    const ab = await file.arrayBuffer();
    const pdf = await getDocument({ data: ab }).promise;

    let atual: ParsedColaboradorPdf | null = null;

    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      const page = await pdf.getPage(pageNo);
      const tc = await page.getTextContent();
      const items = (tc.items || []) as any[];

      const linhasMap = new Map<number, Array<{ x: number; s: string }>>();
      for (const item of items) {
        const s = String(item?.str || "").trim();
        if (!s) continue;
        const y = Math.round(Number(item?.transform?.[5] || 0));
        const x = Number(item?.transform?.[4] || 0);
        if (!linhasMap.has(y)) linhasMap.set(y, []);
        linhasMap.get(y)!.push({ x, s });
      }

      const ys = Array.from(linhasMap.keys()).sort((a, b) => b - a);
      const linhas = ys.map((y) => {
        const parts = (linhasMap.get(y) || []).sort((a, b) => a.x - b.x).map((p) => p.s);
        return parts.join(" ").replace(/\s+/g, " ").trim();
      }).filter(Boolean);

      for (const line of linhas) {
        const nomeMatch = line.match(/(?:colaborador|funcion[aá]rio|nome)\s*[:\-]\s*(.+)$/i);
        if (nomeMatch?.[1]) {
          atual = garantirColaborador(nomeMatch[1]);
          continue;
        }

        const matMatch = line.match(/(?:matr[ií]cula|registro|c[oó]d(?:igo)?)\s*[:\-]\s*([A-Za-z0-9.\-/_]+)/i);
        if (matMatch?.[1] && atual) {
          const novo = garantirColaborador(atual.nome, matMatch[1]);
          novo.equipe = atual.equipe || novo.equipe;
          novo.funcao = atual.funcao || novo.funcao;
          atual = novo;
          continue;
        }

        const equipeMatch = line.match(/equipe\s*[:\-]\s*(.+)$/i);
        if (equipeMatch?.[1] && atual) {
          atual.equipe = equipeMatch[1].trim();
          continue;
        }

        const funcaoMatch = line.match(/fun[cç][aã]o\s*[:\-]\s*(.+)$/i);
        if (funcaoMatch?.[1] && atual) {
          atual.funcao = funcaoMatch[1].trim();
          continue;
        }

        if (!atual && linhaPareceNomeColaborador(line)) {
          atual = garantirColaborador(line);
          continue;
        }

        if (!atual) continue;

        const dataMatch = line.match(DATA_RE);
        const horas = Array.from(line.matchAll(HORA_RE)).map((m) => m[0]);
        if (dataMatch?.[1] && horas.length > 0) {
          const iso = brDateToIso(dataMatch[1]);
          if (iso && iso >= periodoInicio && iso <= periodoFim) {
            let entrada1: string | undefined;
            let saida1: string | undefined;
            let entrada2: string | undefined;
            let saida2: string | undefined;
            let entrada3: string | undefined;
            let saida3: string | undefined;

            let creditoDia = 0;
            let debitoDia = 0;
            let horasNormaisDia = 0;
            let he70Dia = 0;
            let he100Dia = 0;
            let adicionalNoturnoDia = 0;

            // Layout PontoMais: [batidas...][credito][debito][intervalo][normais][he70][he100][noturno]
            // Correção crítica:
            // - não pré-preencher saída com tokens brutos (evita confundir 1ª saída com Horas Normais)
            // - aceitar 0..6 batidas antes dos 7 totais
            // - ignorar horários extras em observações (limite das 13 primeiras ocorrências = 6 batidas + 7 totais)
            const tokens = horas.slice(0, 13);
            const possiblePunchCount = tokens.length - 7;
            if (possiblePunchCount >= 0 && possiblePunchCount <= 6) {
              const punches = tokens.slice(0, possiblePunchCount);
              const dur = tokens.slice(possiblePunchCount, possiblePunchCount + 7);

              entrada1 = punches[0];
              saida1 = punches[1];
              entrada2 = punches[2];
              saida2 = punches[3];
              entrada3 = punches[4];
              saida3 = punches[5];

              creditoDia = parseHoraTokenParaDecimal(dur[0]);
              debitoDia = parseHoraTokenParaDecimal(dur[1]);
              horasNormaisDia = parseHoraTokenParaDecimal(dur[3]);
              he70Dia = parseHoraTokenParaDecimal(dur[4]);
              he100Dia = parseHoraTokenParaDecimal(dur[5]);
              adicionalNoturnoDia = parseHoraTokenParaDecimal(dur[6]);
            } else if (tokens.length > 0 && tokens.length <= 6) {
              // fallback defensivo para linhas sem bloco completo de totais
              entrada1 = tokens[0];
              saida1 = tokens[1];
              entrada2 = tokens[2];
              saida2 = tokens[3];
              entrada3 = tokens[4];
              saida3 = tokens[5];
            }

            atual.batidas.push({
              data: iso,
              entrada1,
              saida1,
              entrada2,
              saida2,
              entrada3,
              saida3,
              credito_horas: creditoDia,
              debito_horas: debitoDia,
              horas_normais: horasNormaisDia,
              he_70_horas: he70Dia,
              he_100_horas: he100Dia,
              adicional_noturno_horas: adicionalNoturnoDia,
              linha_origem: line,
            });
            totalBatidas += 1;
          }
          continue;
        }
      }
    }
  }

  const colaboradores = Array.from(byKey.values())
    .map((c) => {
      const batidasUnicas = new Map<string, ParsedBatidaPdf>();
      for (const b of c.batidas) {
        const key = `${b.data}|${b.entrada1 || ""}|${b.saida1 || ""}|${b.entrada2 || ""}|${b.saida2 || ""}|${b.entrada3 || ""}|${b.saida3 || ""}`;
        if (!batidasUnicas.has(key)) batidasUnicas.set(key, b);
      }

      const batidasOrdenadas = Array.from(batidasUnicas.values()).sort((a, b) => a.data.localeCompare(b.data));

      const creditoHoras = Number(batidasOrdenadas.reduce((acc, b) => acc + Number(b.credito_horas || 0), 0).toFixed(2));
      const debitoHoras = Number(batidasOrdenadas.reduce((acc, b) => acc + Number(b.debito_horas || 0), 0).toFixed(2));
      const horasNormais = Number(batidasOrdenadas.reduce((acc, b) => acc + Number(b.horas_normais || 0), 0).toFixed(2));
      const he70Horas = Number(batidasOrdenadas.reduce((acc, b) => acc + Number(b.he_70_horas || 0), 0).toFixed(2));
      const he100Horas = Number(batidasOrdenadas.reduce((acc, b) => acc + Number(b.he_100_horas || 0), 0).toFixed(2));
      const adicionalNoturnoHoras = Number(batidasOrdenadas.reduce((acc, b) => acc + Number(b.adicional_noturno_horas || 0), 0).toFixed(2));

      const heTotalCalculado = Number((he70Horas + he100Horas).toFixed(2));
      const heTotal = heTotalCalculado > 0 ? heTotalCalculado : creditoHoras;

      return {
        ...c,
        credito_horas: creditoHoras,
        debito_horas: debitoHoras,
        horas_normais: horasNormais,
        he_70_horas: he70Horas,
        he_100_horas: he100Horas,
        adicional_noturno_horas: adicionalNoturnoHoras,
        total_horas_extras_horas: heTotal,
        batidas: batidasOrdenadas,
      };
    })
    .filter((c) => c.nome && c.nome.length > 2);

  return { colaboradores, totalBatidas };
}

export default function BancoHoras() {
  const goBack = useSmartBack("/rh");
  const { profile } = useUserProfile();
  const { toast } = useToast();

  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [resumosImportados, setResumosImportados] = useState<ResumoImportado[]>([]);
  const [competenciaStatus, setCompetenciaStatus] = useState<CompetenciaStatus>({ status: "aberto", observacao: null, fechado_em: null, reaberto_em: null });

  const periodoPadraoAtual = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const inicio = `${y}-${String(m).padStart(2, "0")}-01`;
    const fim = `${y}-${String(m).padStart(2, "0")}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    return { inicio, fim };
  }, []);

  const [periodoInicio, setPeriodoInicio] = useState(periodoPadraoAtual.inicio);
  const [periodoFim, setPeriodoFim] = useState(periodoPadraoAtual.fim);

  const mes = useMemo(() => {
    const base = periodoFim || periodoInicio || periodoPadraoAtual.fim;
    return base.slice(0, 7);
  }, [periodoFim, periodoInicio, periodoPadraoAtual.fim]);

  const competenciaAtual = `${mes}-01`;

  // Conferência por Excel: somente leitura, totais pelas datas selecionadas (não grava nada).
  const conferenciaExcel = useConferenciaPontoExcel({ sb: supabase as unknown as ClienteLeitura, companyId: profile?.company_id, inicio: periodoInicio, fim: periodoFim });
  // Histórico acumulado por Excel (desligado até a migração ser aplicada): consulta qualquer período pelos dias importados.
  const sbHistoricoPonto = supabase as unknown as ClienteLeitura & ClienteEscrita;
  const historicoExcel = useHistoricoPontoExcel({ sb: sbHistoricoPonto, companyId: profile?.company_id, inicio: periodoInicio, fim: periodoFim });

  const [jornadaPadrao, setJornadaPadrao] = useState(8);
  const [busca, setBusca] = useState("");
  const [equipeFiltro, setEquipeFiltro] = useState<string>("TODAS");
  const [funcaoFiltro, setFuncaoFiltro] = useState<string>("TODAS");
  const [saldoFiltro, setSaldoFiltro] = useState<FiltroSaldo>("TODOS");
  const [somenteDivergencias, setSomenteDivergencias] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingFechamento, setLoadingFechamento] = useState(false);
  const [loadingSyncPontomais, setLoadingSyncPontomais] = useState(false);
  const [ultimaSyncPontomais, setUltimaSyncPontomais] = useState<string | null>(null);
  const [importJobAtual, setImportJobAtual] = useState<ImportPdfJob | null>(null);
  const [loadingImportPdf, setLoadingImportPdf] = useState(false);
  const [loadingPrecheckPdf, setLoadingPrecheckPdf] = useState(false);
  const [loadingAplicarPdf, setLoadingAplicarPdf] = useState(false);
  const [loadingCancelarImportacao, setLoadingCancelarImportacao] = useState(false);
  const [rolePerfil, setRolePerfil] = useState<{ role: string | null; perfil: string | null }>({ role: null, perfil: null });
  const [salvandoAjusteId, setSalvandoAjusteId] = useState<string | null>(null);
  const [historicoAbertoId, setHistoricoAbertoId] = useState<string | null>(null);
  const [historicoDias, setHistoricoDias] = useState<LinhaHistoricoDiario[]>([]);
  const [loadingHistoricoId, setLoadingHistoricoId] = useState<string | null>(null);
  const [loadingRevalidarResumo, setLoadingRevalidarResumo] = useState(false);
  const [ultimaValidacaoResumo, setUltimaValidacaoResumo] = useState<string | null>(null);

  useEffect(() => {
    if (!periodoInicio || !periodoFim) return;
    if (periodoInicio > periodoFim) setPeriodoFim(periodoInicio);
  }, [periodoInicio, periodoFim]);

  useEffect(() => {
    const loadAcl = async () => {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (!uid) return;

      const { data } = await (supabase as any)
        .from("profiles")
        .select("role, perfil")
        .eq("user_id", uid)
        .maybeSingle();

      if (data) {
        setRolePerfil({ role: data.role ?? null, perfil: data.perfil ?? null });
      }
    };
    loadAcl();
  }, []);

  const canManageFechamento = useMemo(() => {
    const role = (rolePerfil.role || "").toLowerCase();
    const perfil = rolePerfil.perfil || "";
    if (role === "superadmin" || role === "admin") return true;
    return ["Administrador", "Gerente", "RH", "Gestão de Pessoas"].includes(perfil);
  }, [rolePerfil]);

  const canManageAjustes = canManageFechamento;

  const irPeriodoAtual = () => {
    setPeriodoInicio(periodoPadraoAtual.inicio);
    setPeriodoFim(periodoPadraoAtual.fim);
  };

  const carregarDados = async () => {
    if (!periodoInicio || !periodoFim || !profile?.company_id) return;
    setLoading(true);
    setResumosImportados([]);

    const ini = periodoInicio;
    const fim = periodoFim;
    const competenciaRef = `${mes}-01`;

    // 1) Tenta resumo importado (PDF)
    const { data: imported } = await (supabase as any)
      .from("ponto_he_resumo_mensal")
      .select("id, employee_id, colaborador_nome, equipe_nome, periodo_inicio, periodo_fim, credito_horas, debito_horas, horas_normais, he_70_horas, he_100_horas, adicional_noturno_horas, total_horas_extras_horas, updated_at, payload")
      .eq("company_id", profile.company_id)
      .eq("competencia", competenciaRef)
      .order("colaborador_nome", { ascending: true });

    setResumosImportados((imported || []) as ResumoImportado[]);

    // 2) Status da competência (aberto/fechado)
    const { data: statusData } = await (supabase as any)
      .from("ponto_he_competencias")
      .select("status, observacao, fechado_em, reaberto_em")
      .eq("company_id", profile.company_id)
      .eq("competencia", competenciaRef)
      .maybeSingle();

    if (statusData?.status) {
      setCompetenciaStatus({
        status: statusData.status,
        observacao: statusData.observacao || null,
        fechado_em: statusData.fechado_em || null,
        reaberto_em: statusData.reaberto_em || null,
      });
    } else {
      setCompetenciaStatus({ status: "aberto", observacao: null, fechado_em: null, reaberto_em: null });
    }

    const { data: lastSync } = await (supabase as any)
      .from("pontomais_sync_runs")
      .select("created_at")
      .eq("company_id", profile.company_id)
      .eq("competencia", competenciaRef)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    setUltimaSyncPontomais(lastSync?.created_at || null);

    const { data: lastImportJob } = await (supabase as any)
      .from("ponto_he_import_jobs")
      .select("id, competencia, equipe_nome, status, metadata, created_at, applied_at")
      .eq("company_id", profile.company_id)
      .eq("competencia", competenciaRef)
      .in("status", ["criado", "arquivos_enviados", "parseado", "precheck_pendente", "precheck_ok"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    setImportJobAtual((lastImportJob || null) as ImportPdfJob | null);

    // 3) Fallback para cálculo no ponto bruto
    const { data: regs } = await (supabase as any)
      .from("ponto_registros")
      .select("id, staff_id, data, hora, tipo, turno, metodo")
      .eq("company_id", profile.company_id)
      .gte("data", ini)
      .lte("data", fim)
      .order("data")
      .order("hora");

    if (regs) setRegistros(regs);
    setLoading(false);
  };

  const revalidarResumoNoBanco = async () => {
    if (!profile?.company_id || !mes) return;
    setLoadingRevalidarResumo(true);
    try {
      await carregarDados();

      const competenciaRef = `${mes}-01`;

      const { data, error } = await (supabase as any)
        .from("ponto_he_resumo_mensal")
        .select("id, total_horas_extras_horas")
        .eq("company_id", profile.company_id)
        .eq("competencia", competenciaRef);

      if (error) {
        toast({ title: "Falha na revalidação", description: error.message, variant: "destructive" });
        return;
      }

      const rows = (data || []) as Array<{ id: string; total_horas_extras_horas: number }>;
      const zeros = rows.filter((r) => Number(r.total_horas_extras_horas || 0) === 0).length;
      const positivos = rows.filter((r) => Number(r.total_horas_extras_horas || 0) > 0).length;

      setUltimaValidacaoResumo(new Date().toISOString());
      toast({
        title: "Revalidação concluída",
        description: `Resumo no banco: ${rows.length} colaboradores · ${positivos} com H.E. > 0 · ${zeros} zerados.`,
      });
    } finally {
      setLoadingRevalidarResumo(false);
    }
  };

  useEffect(() => {
    if (!profile?.company_id) return;
    (supabase as any)
      .from("employees")
      .select("id, name, role, matricula, status, equipe")
      .eq("company_id", profile.company_id)
      .eq("status", "ativo")
      .order("name")
      .then(({ data }: any) => {
        if (data) {
          setFuncionarios(
            data.map((f: any) => ({ id: f.id, nome: f.name, funcao: f.role ?? "", matricula: f.matricula ?? "", equipe: f.equipe ?? "" }))
          );
        }
      });
  }, [profile?.company_id]);

  useEffect(() => {
    carregarDados();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodoInicio, periodoFim, profile?.company_id]);

  const fecharCompetencia = async () => {
    if (!profile?.company_id) return;
    if (!window.confirm(`Confirmar FECHAMENTO da competência ${mes}?`)) return;

    setLoadingFechamento(true);
    const { error } = await (supabase as any).rpc("fn_ponto_he_fechar_competencia", {
      p_company_id: profile.company_id,
      p_competencia: competenciaAtual,
      p_observacao: `Fechado via UI em ${new Date().toISOString()}`,
    });

    if (error) {
      toast({ title: "Erro ao fechar competência", description: error.message, variant: "destructive" });
      setLoadingFechamento(false);
      return;
    }

    toast({ title: "✅ Competência fechada com sucesso" });
    await carregarDados();
    setLoadingFechamento(false);
  };

  const reabrirCompetencia = async () => {
    if (!profile?.company_id) return;
    if (!window.confirm(`Confirmar REABERTURA da competência ${mes}?`)) return;

    setLoadingFechamento(true);
    const { error } = await (supabase as any).rpc("fn_ponto_he_reabrir_competencia", {
      p_company_id: profile.company_id,
      p_competencia: competenciaAtual,
      p_observacao: `Reaberto via UI em ${new Date().toISOString()}`,
    });

    if (error) {
      toast({ title: "Erro ao reabrir competência", description: error.message, variant: "destructive" });
      setLoadingFechamento(false);
      return;
    }

    toast({ title: "✅ Competência reaberta com sucesso" });
    await carregarDados();
    setLoadingFechamento(false);
  };

  const sincronizarPontomais = async () => {
    if (!profile?.company_id) return;

    setLoadingSyncPontomais(true);
    const { data, error } = await (supabase as any).functions.invoke("rh-pontomais-sync", {
      body: {
        company_id: profile.company_id,
        competencia: competenciaAtual,
        dry_run: false,
      },
    });

    if (error || !data?.ok) {
      toast({
        title: "Falha na sincronização PontoMais",
        description: error?.message || data?.error || "Não foi possível consultar a API neste momento.",
        variant: "destructive",
      });
      setLoadingSyncPontomais(false);
      return;
    }

    const rowSource = String(data.row_source || "");
    const fallbackZero = rowSource === "employees_fallback_zero_balances";
    const punchesInseridas = Number(data.punches_inseridas || 0);
    const punchesRowsLidas = Number(data.punches_rows_lidas || 0);
    const skipNoEmployee = Number(data.punches_skip_no_employee || 0);
    const recalcAdded = Number(data.recalc_added_from_registros || 0);
    const activeAdded = Number(data.active_employees_added || 0);

    toast({
      title: fallbackZero ? "⚠️ Sync concluída com base sem saldo" : "✅ Sincronização PontoMais concluída",
      description: fallbackZero
        ? `Foram importados ${Number(data.imported_count || 0)} colaboradores, mas a API não retornou horas do mês ${mes}.`
        : punchesInseridas > 0
          ? `${Number(data.imported_count || 0)} colaboradores importados e ${punchesInseridas} batidas sincronizadas para ${mes}.`
          : punchesRowsLidas > 0
            ? `Resumo importado (${Number(data.imported_count || 0)} colabs), porém 0 batidas persistidas. Sem vínculo: ${skipNoEmployee}.`
            : `${Number(data.imported_count || 0)} colaboradores importados para a competência ${mes}${recalcAdded > 0 ? ` (+${recalcAdded} via ponto_registros)` : ""}${activeAdded > 0 ? ` (+${activeAdded} ativos com saldo 0)` : ""}.`,
    });

    await carregarDados();
    setLoadingSyncPontomais(false);
  };

  const ensureImportJobAberto = async (): Promise<ImportPdfJob | null> => {
    if (!profile?.company_id) return null;

    // Sempre cria novo job para não reaproveitar anexos anteriores.
    const { data: created, error } = await (supabase as any)
      .from("ponto_he_import_jobs")
      .insert({
        company_id: profile.company_id,
        competencia: competenciaAtual,
        equipe_nome: equipeFiltro !== "TODAS" ? equipeFiltro : null,
        origem: "pdf",
        status: "criado",
      })
      .select("id, competencia, equipe_nome, status, metadata, created_at, applied_at")
      .single();

    if (error || !created) {
      toast({ title: "Erro ao criar job de importação", description: error?.message || "Falha ao iniciar importação PDF.", variant: "destructive" });
      return null;
    }

    setImportJobAtual(created as ImportPdfJob);
    return created as ImportPdfJob;
  };

  const cancelarImportacaoAtual = async () => {
    if (!profile?.company_id || !importJobAtual?.id) return;
    if (!window.confirm(`Cancelar o job ${importJobAtual.id.slice(0, 8)} e descartar este anexo da tela?`)) return;

    setLoadingCancelarImportacao(true);
    const { error } = await (supabase as any)
      .from("ponto_he_import_jobs")
      .update({
        status: "erro",
        metadata: {
          ...(importJobAtual.metadata || {}),
          canceled_at: new Date().toISOString(),
          canceled_via: "ui",
          canceled: true,
        },
      })
      .eq("id", importJobAtual.id)
      .eq("company_id", profile.company_id);

    if (error) {
      toast({ title: "Erro ao cancelar job", description: error.message, variant: "destructive" });
      setLoadingCancelarImportacao(false);
      return;
    }

    toast({ title: "Job cancelado", description: "Anexo/etapas deste job não aparecerão mais como job atual." });
    setImportJobAtual(null);
    await carregarDados();
    setLoadingCancelarImportacao(false);
  };

  const selecionarPdfParaImportacao = async () => {
    if (!profile?.company_id) return;
    if (competenciaStatus.status === "fechado") {
      toast({ title: "Competência fechada", description: "Reabra a competência antes de importar PDF.", variant: "destructive" });
      return;
    }

    // Agora permite upload com "Todas as equipes": a equipe será inferida pelo conteúdo do PDF.

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf";
    input.multiple = true;
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.width = "1px";
    input.style.height = "1px";
    input.value = "";
    document.body.appendChild(input);

    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (files.length === 0) {
        input.remove();
        return;
      }

      setLoadingImportPdf(true);
      try {
        const job = await ensureImportJobAberto();
        if (!job) return;

        for (const file of files) {
          const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
          const storagePath = `${profile.company_id}/${competenciaAtual}/${job.id}/${safeName}`;

          const { error: uploadError } = await (supabase as any)
            .storage
            .from("ponto-he-imports")
            .upload(storagePath, file, { upsert: true, contentType: "application/pdf" });

          if (uploadError) throw new Error(`Falha upload ${file.name}: ${uploadError.message}`);

          const { error: fileRowError } = await (supabase as any)
            .from("ponto_he_import_arquivos")
            .upsert({
              company_id: profile.company_id,
              job_id: job.id,
              file_name: file.name,
              storage_path: storagePath,
              status: "enviado",
              parser_payload: {
                size_bytes: file.size,
                mime: file.type || "application/pdf",
                uploaded_at: new Date().toISOString(),
              },
            }, {
              onConflict: "company_id,job_id,file_name",
              ignoreDuplicates: false,
            });

          if (fileRowError) throw new Error(`Falha registro ${file.name}: ${fileRowError.message}`);
        }

        await (supabase as any)
          .from("ponto_he_import_jobs")
          .update({ status: "arquivos_enviados" })
          .eq("id", job.id)
          .eq("company_id", profile.company_id);

        let seededEquipe = 0;
        if (equipeFiltro !== "TODAS") {
          const { data: seedData, error: seedError } = await (supabase as any).rpc("fn_ponto_he_pdf_seed_job_team", {
            p_job_id: job.id,
          });
          if (seedError || !seedData?.ok) {
            throw new Error(seedError?.message || "Falha ao pré-carregar colaboradores da equipe.");
          }
          seededEquipe = Number(seedData.seeded || 0);
        }

        const parsed = await extrairColaboradoresDoPdfPontoMais(files as File[], periodoInicio, periodoFim, equipeFiltro !== "TODAS" ? equipeFiltro : undefined);
        const colaboradoresSanitizados = sanitizeParsedPayload(parsed.colaboradores);
        if (colaboradoresSanitizados.length === 0) {
          throw new Error("Não consegui extrair colaboradores do PDF. O arquivo pode estar em imagem/scan sem texto selecionável. Me envie esse PDF para calibrar OCR/parser.");
        }

        let stagedColaboradores = 0;
        {
          const { data: stageData, error: stageError } = await (supabase as any).rpc("fn_ponto_he_pdf_stage_payload", {
            p_job_id: job.id,
            p_payload: { colaboradores: colaboradoresSanitizados },
          });
          if (stageError || !stageData?.ok) {
            throw new Error(stageError?.message || stageData?.error || "Falha ao gravar parser de PDF no staging.");
          }
          stagedColaboradores = Number(stageData.staged_colaboradores || parsed.colaboradores.length || 0);
        }

        const { data: preData, error: preError } = await (supabase as any).rpc("fn_ponto_he_pdf_precheck", { p_job_id: job.id });
        if (preError || !preData?.ok) {
          throw new Error(preError?.message || preData?.error || "Falha no pré-check da importação.");
        }

        const { data: applyData, error: applyError } = await (supabase as any).rpc("fn_ponto_he_pdf_apply", {
          p_job_id: job.id,
          p_observacao: `Apply automático no upload (${equipeFiltro}) em ${new Date().toISOString()}`,
        });
        if (applyError || !applyData?.ok) {
          throw new Error(applyError?.message || applyData?.error || "Falha ao aplicar importação da equipe.");
        }

        toast({
          title: "Equipe importada com sucesso",
          description: `${files.length} PDF(s) enviado(s) · ${stagedColaboradores > 0 ? `${stagedColaboradores} colaborador(es) parseado(s) com ${parsed.totalBatidas} dia(s) com batidas` : "sem parsing detalhado"}${seededEquipe > 0 ? ` · ${seededEquipe} colaborador(es) pré-carregado(s) da equipe` : ""} · referência: ${equipeFiltro === "TODAS" ? "equipes inferidas do PDF" : `equipe ${equipeFiltro}`} no mês ${mes}.`,
        });

        await carregarDados();
      } catch (e: any) {
        toast({ title: "Erro no upload de PDF", description: e?.message || "Falha ao anexar arquivos.", variant: "destructive" });
      } finally {
        setLoadingImportPdf(false);
        input.remove();
      }
    };

    input.click();
  };

  const rodarPrecheckPdf = async () => {
    if (!importJobAtual?.id) {
      toast({ title: "Sem job ativo", description: "Anexe PDF(s) para criar um job de importação.", variant: "destructive" });
      return;
    }

    setLoadingPrecheckPdf(true);
    const { data, error } = await (supabase as any).rpc("fn_ponto_he_pdf_precheck", { p_job_id: importJobAtual.id });

    if (error || !data?.ok) {
      toast({ title: "Pré-check falhou", description: error?.message || data?.error || "Erro ao validar importação PDF.", variant: "destructive" });
      setLoadingPrecheckPdf(false);
      return;
    }

    toast({
      title: data.nao_mapeados > 0 ? "Pré-check com pendências" : "Pré-check OK",
      description: `Mapeados: ${Number(data.mapeados || 0)} · Não mapeados: ${Number(data.nao_mapeados || 0)} · Batidas: ${Number(data.total_batidas || 0)}`,
      variant: data.nao_mapeados > 0 ? "destructive" : undefined,
    });

    await carregarDados();
    setLoadingPrecheckPdf(false);
  };

  const aplicarImportacaoPdf = async () => {
    if (!importJobAtual?.id) {
      toast({ title: "Sem job ativo", description: "Anexe PDF(s) e execute o pré-check antes de aplicar.", variant: "destructive" });
      return;
    }

    if (!window.confirm(`Aplicar importação PDF na competência ${mes}?`)) return;

    setLoadingAplicarPdf(true);
    const { data, error } = await (supabase as any).rpc("fn_ponto_he_pdf_apply", {
      p_job_id: importJobAtual.id,
      p_observacao: `Apply via UI em ${new Date().toISOString()}`,
    });

    if (error || !data?.ok) {
      toast({ title: "Falha no apply", description: error?.message || data?.error || "Erro ao aplicar importação PDF.", variant: "destructive" });
      setLoadingAplicarPdf(false);
      return;
    }

    toast({
      title: "Importação aplicada",
      description: `Resumo: ${Number(data.upsert_resumo || 0)} · Batidas inseridas: ${Number(data.batidas_inseridas || 0)}.`,
    });

    await carregarDados();
    setLoadingAplicarPdf(false);
  };

  const saldosCalculados = useMemo((): SaldoFuncionario[] => {
    const byFunc = new Map<string, Map<string, Registro[]>>();
    for (const r of registros) {
      if (!byFunc.has(r.staff_id)) byFunc.set(r.staff_id, new Map());
      const byData = byFunc.get(r.staff_id)!;
      if (!byData.has(r.data)) byData.set(r.data, []);
      byData.get(r.data)!.push(r);
    }

    return funcionarios
      .map((func) => {
        const byData = byFunc.get(func.id);
        if (!byData) return { funcionario: func, horasTrabalhadas: 0, horasPrevistas: 0, saldo: 0, diasTrabalhados: 0 };

        let totalMin = 0;
        let diasTrabalhados = 0;

        for (const [, regs] of byData) {
          const entradas = regs.filter((r) => r.tipo === "entrada").sort((a, b) => a.hora.localeCompare(b.hora));
          const saidas = regs.filter((r) => r.tipo === "saida").sort((a, b) => a.hora.localeCompare(b.hora));
          const pairs = Math.min(entradas.length, saidas.length);
          if (pairs === 0) continue;
          diasTrabalhados++;
          for (let i = 0; i < pairs; i++) {
            let diff = toMin(saidas[i].hora) - toMin(entradas[i].hora);
            if (diff < 0) diff += 24 * 60;
            totalMin += diff;
          }
        }

        const horasTrabalhadas = totalMin / 60;
        const horasPrevistas = diasTrabalhados * jornadaPadrao;
        const saldo = horasTrabalhadas - horasPrevistas;
        return { funcionario: func, horasTrabalhadas, horasPrevistas, saldo, diasTrabalhados };
      })
      .filter((s) => s.diasTrabalhados > 0 || busca);
  }, [funcionarios, registros, jornadaPadrao, busca]);

  const isFallbackZeroResumo = (r: ResumoImportado) => {
    const rowSource = String(r.payload?.row_source || "");
    const onlyZeros = Number(r.credito_horas || 0) === 0
      && Number(r.debito_horas || 0) === 0
      && Number(r.he_70_horas || 0) === 0
      && Number(r.he_100_horas || 0) === 0
      && Number(r.total_horas_extras_horas || 0) === 0
      && Number(r.horas_normais || 0) === 0;
    return rowSource === "employees_fallback_zero_balances" && onlyZeros;
  };

  const onlyFallbackZeros = resumosImportados.length > 0 && resumosImportados.every(isFallbackZeroResumo);
  const temImportado = resumosImportados.length > 0;

  const funcaoByNome = useMemo(() => {
    return new Map(funcionarios.map((f) => [normalizeText(f.nome), f.funcao || "Sem função"]));
  }, [funcionarios]);

  const equipeByEmployeeId = useMemo(() => {
    return new Map(funcionarios.map((f) => [f.id, (f.equipe || "").trim()]));
  }, [funcionarios]);

  const equipeByNome = useMemo(() => {
    return new Map(funcionarios.map((f) => [normalizeText(f.nome), (f.equipe || "").trim()]));
  }, [funcionarios]);

  const saldoCalcByEmployeeId = useMemo(() => {
    const map = new Map<string, { horasTrabalhadas: number; saldo: number; diasTrabalhados: number }>();
    for (const s of saldosCalculados) {
      map.set(s.funcionario.id, {
        horasTrabalhadas: Number(s.horasTrabalhadas || 0),
        saldo: Number(s.saldo || 0),
        diasTrabalhados: Number(s.diasTrabalhados || 0),
      });
    }
    return map;
  }, [saldosCalculados]);

  const saldoCalcByNome = useMemo(() => {
    const map = new Map<string, { horasTrabalhadas: number; saldo: number; diasTrabalhados: number }>();
    for (const s of saldosCalculados) {
      map.set(normalizeText(s.funcionario.nome), {
        horasTrabalhadas: Number(s.horasTrabalhadas || 0),
        saldo: Number(s.saldo || 0),
        diasTrabalhados: Number(s.diasTrabalhados || 0),
      });
    }
    return map;
  }, [saldosCalculados]);

  const resumosEnriquecidos = useMemo<ResumoImportadoEnriquecido[]>(() => {
    return resumosImportados.map((r) => {
      const equipeWf = (r.employee_id && equipeByEmployeeId.get(r.employee_id)) || equipeByNome.get(normalizeText(r.colaborador_nome)) || "";
      const equipe = (equipeWf || "Sem equipe").trim();
      const funcao = funcaoByNome.get(normalizeText(r.colaborador_nome)) || "Sem função";

      const resumoZerado = Number(r.credito_horas || 0) === 0
        && Number(r.debito_horas || 0) === 0
        && Number(r.he_70_horas || 0) === 0
        && Number(r.he_100_horas || 0) === 0
        && Number(r.total_horas_extras_horas || 0) === 0
        && Number(r.horas_normais || 0) === 0;

      const fallbackCalc = (r.employee_id && saldoCalcByEmployeeId.get(r.employee_id))
        || saldoCalcByNome.get(normalizeText(r.colaborador_nome));

      const podeAplicarFallback = resumoZerado
        && Boolean(fallbackCalc)
        && Number(fallbackCalc?.diasTrabalhados || 0) > 0
        && (Math.abs(Number(fallbackCalc?.saldo || 0)) > 0 || Number(fallbackCalc?.horasTrabalhadas || 0) > 0);

      const creditoFallback = podeAplicarFallback ? Number(Math.max(Number(fallbackCalc?.saldo || 0), 0).toFixed(2)) : Number(r.credito_horas || 0);
      const debitoFallback = podeAplicarFallback ? Number(Math.max(-Number(fallbackCalc?.saldo || 0), 0).toFixed(2)) : Number(r.debito_horas || 0);
      const horasNormaisFallback = podeAplicarFallback ? Number(Number(fallbackCalc?.horasTrabalhadas || 0).toFixed(2)) : Number(r.horas_normais || 0);
      const saldo = Number((creditoFallback - debitoFallback).toFixed(2));

      return {
        ...r,
        credito_horas: creditoFallback,
        debito_horas: debitoFallback,
        horas_normais: horasNormaisFallback,
        equipe_label: equipe,
        funcao_label: funcao,
        saldo,
        resumo_estimado_por_batidas: podeAplicarFallback,
      };
    });
  }, [resumosImportados, funcaoByNome, equipeByEmployeeId, equipeByNome, saldoCalcByEmployeeId, saldoCalcByNome]);

  const employeeIdByNome = useMemo(() => {
    return new Map(funcionarios.map((f) => [normalizeText(f.nome), f.id]));
  }, [funcionarios]);

  const employeeIdByMatricula = useMemo(() => {
    return new Map(
      funcionarios
        .map((f) => [normalizeMatricula(f.matricula || ""), f.id] as const)
        .filter(([mat]) => Boolean(mat))
    );
  }, [funcionarios]);

  const aliasColaboradorParaEmployee = useMemo(() => new Map<string, string>([
    [normalizeText("RAFAEL DAVID MATOS DOS SANTOS"), normalizeText("RAFAEL DAVID M DOS SANTOS")],
    [normalizeText("JONATHAN APARECIDO PEREIRA MARQUES"), normalizeText("JONATHAN APARECIDO P MARQUES")],
    [normalizeText("UANGLAS FRANCISCO DE SOUSA"), normalizeText("UANGLAS FRANCISCO DE S SANTANA")],
  ]), []);

  const resolverEmployeeId = (r: ResumoImportadoEnriquecido): string | undefined => {
    if (r.employee_id) return r.employee_id;

    const regPayload = normalizeMatricula(String(r.payload?.registration_number || ""));
    if (regPayload) {
      const byReg = employeeIdByMatricula.get(regPayload);
      if (byReg) return byReg;
    }

    const direto = employeeIdByNome.get(normalizeText(r.colaborador_nome));
    if (direto) return direto;

    const alias = aliasColaboradorParaEmployee.get(normalizeText(r.colaborador_nome));
    if (!alias) return undefined;
    return employeeIdByNome.get(alias);
  };

  const abrirHistoricoDiario = async (r: ResumoImportadoEnriquecido) => {
    if (!profile?.company_id) return;

    const employeeId = resolverEmployeeId(r);
    if (!employeeId) {
      toast({ title: "Funcionário sem vínculo", description: "Não foi possível localizar o employee_id para este colaborador.", variant: "destructive" });
      return;
    }

    const inicio = periodoInicio || r.periodo_inicio || `${mes}-01`;
    const fim = periodoFim || r.periodo_fim || `${mes}-${new Date(Number(mes.split("-")[0]), Number(mes.split("-")[1]), 0).getDate()}`;

    setLoadingHistoricoId(r.id);

    const { data, error } = await (supabase as any)
      .from("ponto_registros")
      .select("id, staff_id, data, hora, tipo, turno, metodo")
      .eq("company_id", profile.company_id)
      .eq("staff_id", employeeId)
      .gte("data", inicio)
      .lte("data", fim)
      .order("data")
      .order("hora");

    if (error) {
      toast({ title: "Erro ao abrir histórico", description: error.message, variant: "destructive" });
      setLoadingHistoricoId(null);
      return;
    }

    const regs = (data || []) as Registro[];
    if (regs.length === 0) {
      toast({
        title: "Sem batidas no período",
        description: "Ainda não há batidas dia-a-dia gravadas para este colaborador nesta competência.",
      });
    }

    const byDate = new Map<string, Registro[]>();
    for (const reg of regs) {
      const arr = byDate.get(reg.data) || [];
      arr.push(reg);
      byDate.set(reg.data, arr);
    }

    const ajustesExistentes = (r.payload?.he_manual?.daily_adjustments || []) as AjusteDiario[];
    const ajusteMap = new Map(ajustesExistentes.map((a) => [a.data, a]));

    const datasHistorico = regs.length > 0
      ? Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b))
      : [];

    const linhas = datasHistorico.map((dataIso) => {
      const regsDia = byDate.get(dataIso) || [];
      const horasDia = calcHorasTrabalhadasPorDia(regsDia);
      const saldoEstimado = Number((horasDia - jornadaPadrao).toFixed(2));
      const ajuste = ajusteMap.get(dataIso);
      const batidas = extrairBatidasPorDia(regsDia);
      return {
        data: dataIso,
        entrada1Id: batidas.entrada1Id,
        saida1Id: batidas.saida1Id,
        entrada2Id: batidas.entrada2Id,
        saida2Id: batidas.saida2Id,
        entrada1: batidas.entrada1,
        saida1: batidas.saida1,
        entrada2: batidas.entrada2,
        saida2: batidas.saida2,
        entrada1Original: batidas.entrada1,
        saida1Original: batidas.saida1,
        entrada2Original: batidas.entrada2,
        saida2Original: batidas.saida2,
        horasOriginais: horasDia,
        horasTrabalhadas: horasDia,
        saldoEstimado,
        motivo: ajuste?.motivo || "",
      };
    });

    setHistoricoDias(linhas);
    setHistoricoAbertoId(r.id);
    setLoadingHistoricoId(null);
  };

  const salvarAjustePorDia = async (r: ResumoImportadoEnriquecido) => {
    if (!profile?.company_id) return;
    if (!canManageAjustes) {
      toast({ title: "Sem permissão para ajustar H.E.", variant: "destructive" });
      return;
    }
    if (competenciaStatus.status === "fechado") {
      toast({ title: "Competência fechada", description: "Reabra a competência para ajustar horas.", variant: "destructive" });
      return;
    }

    const employeeId = resolverEmployeeId(r);
    if (!employeeId) {
      toast({ title: "Funcionário sem vínculo", description: "Não foi possível localizar o employee_id para este colaborador.", variant: "destructive" });
      return;
    }

    setSalvandoAjusteId(r.id);

    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id || null;
      const nowIso = new Date().toISOString();

      const payloadAtual = (r.payload || {}) as Record<string, any>;
      const manualAtual = (payloadAtual.he_manual || {}) as {
        initial?: AjusteSnapshot;
        history?: AjusteSnapshot[];
        daily_adjustments?: AjusteDiario[];
      };

      const initial: AjusteSnapshot = manualAtual.initial || {
        he_70_horas: Number(r.he_70_horas || 0),
        he_100_horas: Number(r.he_100_horas || 0),
        total_horas_extras_horas: Number(r.total_horas_extras_horas || 0),
        credito_horas: Number(r.credito_horas || 0),
        debito_horas: Number(r.debito_horas || 0),
        at: nowIso,
        motivo: "Snapshot inicial para ajuste por batidas",
      };

      let heAntesTotal = 0;
      let heDepoisTotal = 0;
      let diasAlterados = 0;
      const ajustesLimpos: AjusteDiario[] = [];

      for (const linha of historicoDias) {
        const nEntrada1 = normalizarHoraInput(linha.entrada1);
        const nSaida1 = normalizarHoraInput(linha.saida1);
        const nEntrada2 = normalizarHoraInput(linha.entrada2);
        const nSaida2 = normalizarHoraInput(linha.saida2);

        for (const [label, valor] of [["1ª Entrada", linha.entrada1], ["1ª Saída", linha.saida1], ["2ª Entrada", linha.entrada2], ["2ª Saída", linha.saida2]] as Array<[string, string]>) {
          const raw = String(valor || "").trim();
          if (raw && raw !== "-" && !normalizarHoraInput(raw)) {
            toast({ title: "Hora inválida", description: `${fmtDate(linha.data)} · ${label} inválida. Use HH:MM.`, variant: "destructive" });
            return;
          }
        }

        if ((Boolean(nEntrada1) !== Boolean(nSaida1)) || (Boolean(nEntrada2) !== Boolean(nSaida2))) {
          toast({ title: "Par incompleto", description: `${fmtDate(linha.data)} deve ter entrada e saída no mesmo par.`, variant: "destructive" });
          return;
        }

        const novaHoraDia = calcHorasPorBatidasDiretas(nEntrada1 || "", nSaida1 || "", nEntrada2 || "", nSaida2 || "");

        const antesE1 = normalizarHoraInput(linha.entrada1Original);
        const antesS1 = normalizarHoraInput(linha.saida1Original);
        const antesE2 = normalizarHoraInput(linha.entrada2Original);
        const antesS2 = normalizarHoraInput(linha.saida2Original);

        const mudou = (antesE1 || "") !== (nEntrada1 || "")
          || (antesS1 || "") !== (nSaida1 || "")
          || (antesE2 || "") !== (nEntrada2 || "")
          || (antesS2 || "") !== (nSaida2 || "");

        heAntesTotal += Math.max(Number(linha.horasOriginais || 0) - jornadaPadrao, 0);
        heDepoisTotal += Math.max(novaHoraDia - jornadaPadrao, 0);

        if (!mudou) continue;

        const motivo = (linha.motivo || "").trim();
        if (motivo.length < 3) {
          toast({ title: "Motivo obrigatório", description: `Preencha motivo na data ${fmtDate(linha.data)}.`, variant: "destructive" });
          return;
        }

        const aplicarBatidas = async (tipo: "entrada" | "saida", ids: Array<string | null | undefined>, novas: Array<string | null>) => {
          const atuais = ids.filter((v): v is string => Boolean(v));
          const alvo = novas.filter((v): v is string => Boolean(v));
          const totalOps = Math.max(atuais.length, alvo.length);

          for (let i = 0; i < totalOps; i += 1) {
            const idAtual = atuais[i];
            const horaAlvo = alvo[i];

            if (idAtual && horaAlvo) {
              const { error: errUpd } = await (supabase as any)
                .from("ponto_registros")
                .update({ hora: `${horaAlvo}:00`, metodo: "ajuste_manual_banco_horas" })
                .eq("id", idAtual)
                .eq("company_id", profile.company_id);
              if (errUpd) throw new Error(errUpd.message);
            } else if (idAtual && !horaAlvo) {
              const { error: errDel } = await (supabase as any)
                .from("ponto_registros")
                .delete()
                .eq("id", idAtual)
                .eq("company_id", profile.company_id);
              if (errDel) throw new Error(errDel.message);
            } else if (!idAtual && horaAlvo) {
              const { error: errIns } = await (supabase as any)
                .from("ponto_registros")
                .insert({
                  staff_id: employeeId,
                  tipo,
                  data: linha.data,
                  hora: `${horaAlvo}:00`,
                  turno: null,
                  company_id: profile.company_id,
                  metodo: "ajuste_manual_banco_horas",
                });
              if (errIns) throw new Error(errIns.message);
            }
          }
        };

        await aplicarBatidas("entrada", [linha.entrada1Id, linha.entrada2Id], [nEntrada1, nEntrada2]);
        await aplicarBatidas("saida", [linha.saida1Id, linha.saida2Id], [nSaida1, nSaida2]);

        const heAntesDia = Math.max(Number(linha.horasOriginais || 0) - jornadaPadrao, 0);
        const heDepoisDia = Math.max(novaHoraDia - jornadaPadrao, 0);

        ajustesLimpos.push({
          data: linha.data,
          he70_reducao: 0,
          he100_reducao: 0,
          motivo,
          at: nowIso,
          by: uid,
          entrada1_antes: horaOuTraco(linha.entrada1Original),
          saida1_antes: horaOuTraco(linha.saida1Original),
          entrada2_antes: horaOuTraco(linha.entrada2Original),
          saida2_antes: horaOuTraco(linha.saida2Original),
          entrada1_depois: horaOuTraco(nEntrada1),
          saida1_depois: horaOuTraco(nSaida1),
          entrada2_depois: horaOuTraco(nEntrada2),
          saida2_depois: horaOuTraco(nSaida2),
          he_dia_antes: Number(heAntesDia.toFixed(2)),
          he_dia_depois: Number(heDepoisDia.toFixed(2)),
        });

        diasAlterados += 1;
      }

      if (diasAlterados === 0) {
        toast({ title: "Sem alterações", description: "Nenhuma batida foi alterada." });
        setSalvandoAjusteId(null);
        return;
      }

      const heBase70 = Number(initial.he_70_horas || 0);
      const heBase100 = Number(initial.he_100_horas || 0);
      const heBaseTotal = Number((heBase70 + heBase100).toFixed(2));
      const share70 = heBaseTotal > 0 ? heBase70 / heBaseTotal : 0.5;

      const deltaHeTotal = Number((heDepoisTotal - heAntesTotal).toFixed(2));
      const delta70 = Number((deltaHeTotal * share70).toFixed(2));
      const delta100 = Number((deltaHeTotal - delta70).toFixed(2));

      const he70Novo = Number((heBase70 + delta70).toFixed(2));
      const he100Novo = Number((heBase100 + delta100).toFixed(2));

      if (he70Novo < 0 || he100Novo < 0) {
        toast({
          title: "Ajuste inválido",
          description: "As alterações de batida reduziram H.E. abaixo de zero. Revise os horários editados.",
          variant: "destructive",
        });
        return;
      }

      const totalNovo = Number((he70Novo + he100Novo).toFixed(2));
      const last: AjusteSnapshot = {
        he_70_horas: he70Novo,
        he_100_horas: he100Novo,
        total_horas_extras_horas: totalNovo,
        credito_horas: Number(r.credito_horas || 0),
        debito_horas: Number(r.debito_horas || 0),
        at: nowIso,
        by: uid,
        motivo: `Ajuste por batidas (${diasAlterados} dias alterados)` ,
      };

      const payloadNovo = {
        ...payloadAtual,
        he_manual: {
          ...manualAtual,
          initial,
          last,
          history: [...(Array.isArray(manualAtual.history) ? manualAtual.history : []), last],
          daily_adjustments: ajustesLimpos,
        },
      };

      const { error } = await (supabase as any)
        .from("ponto_he_resumo_mensal")
        .update({
          he_70_horas: he70Novo,
          he_100_horas: he100Novo,
          total_horas_extras_horas: totalNovo,
          payload: payloadNovo,
        })
        .eq("id", r.id)
        .eq("company_id", profile.company_id);

      if (error) throw new Error(error.message);

      const variacao = Number((totalNovo - Number(initial.total_horas_extras_horas || 0)).toFixed(2));
      toast({
        title: "✅ Histórico salvo",
        description: `${r.colaborador_nome}: H.E. total ${variacao >= 0 ? "aumentou" : "reduziu"} ${fmtDec(Math.abs(variacao))} h após edição das batidas.`,
      });

      setHistoricoAbertoId(null);
      setHistoricoDias([]);
      await carregarDados();
    } catch (e: any) {
      toast({ title: "Erro ao salvar histórico", description: e?.message || "Falha ao aplicar ajustes de batida.", variant: "destructive" });
    } finally {
      setSalvandoAjusteId(null);
    }
  };

  const equipesDisponiveis = useMemo(() => {
    return Array.from(new Set(resumosEnriquecidos.map((r) => r.equipe_label))).sort();
  }, [resumosEnriquecidos]);

  const funcoesDisponiveis = useMemo(() => {
    const base = equipeFiltro === "TODAS"
      ? resumosEnriquecidos
      : resumosEnriquecidos.filter((r) => r.equipe_label === equipeFiltro);
    return Array.from(new Set(base.map((r) => r.funcao_label))).sort();
  }, [resumosEnriquecidos, equipeFiltro]);

  useEffect(() => {
    if (equipeFiltro !== "TODAS" && !equipesDisponiveis.includes(equipeFiltro)) {
      setEquipeFiltro("TODAS");
    }
  }, [equipesDisponiveis, equipeFiltro]);

  useEffect(() => {
    if (funcaoFiltro !== "TODAS" && !funcoesDisponiveis.includes(funcaoFiltro)) {
      setFuncaoFiltro("TODAS");
    }
  }, [funcoesDisponiveis, funcaoFiltro]);

  const importadosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return resumosEnriquecidos.filter((r) => {
      const matchEquipe = equipeFiltro === "TODAS" || r.equipe_label === equipeFiltro;
      const matchFuncao = funcaoFiltro === "TODAS" || r.funcao_label === funcaoFiltro;
      const matchSaldo = saldoFiltro === "TODOS"
        ? true
        : saldoFiltro === "POSITIVOS"
          ? r.saldo > 0
          : r.saldo < 0;

      if (!matchEquipe || !matchFuncao || !matchSaldo) return false;
      if (!q) return true;

      return [r.colaborador_nome, r.equipe_label, r.funcao_label].join(" ").toLowerCase().includes(q);
    });
  }, [resumosEnriquecidos, busca, equipeFiltro, funcaoFiltro, saldoFiltro]);

  const totalCredito = useMemo(() => importadosFiltrados.reduce((a, b) => a + Number(b.credito_horas || 0), 0), [importadosFiltrados]);
  const totalDebito = useMemo(() => importadosFiltrados.reduce((a, b) => a + Number(b.debito_horas || 0), 0), [importadosFiltrados]);
  const totalHE = useMemo(() => importadosFiltrados.reduce((a, b) => a + Number(b.total_horas_extras_horas || 0), 0), [importadosFiltrados]);

  const filtradosCalc = busca.trim()
    ? saldosCalculados.filter((s) => {
      const matchBusca = s.funcionario.nome.toLowerCase().includes(busca.toLowerCase()) || s.funcionario.matricula?.includes(busca);
      const matchSaldo = saldoFiltro === "TODOS"
        ? true
        : saldoFiltro === "POSITIVOS"
          ? s.saldo > 0
          : s.saldo < 0;
      return matchBusca && matchSaldo;
    })
    : saldosCalculados.filter((s) => {
      if (saldoFiltro === "TODOS") return true;
      if (saldoFiltro === "POSITIVOS") return s.saldo > 0;
      return s.saldo < 0;
    });

  const totalPositivo = saldosCalculados.filter((s) => s.saldo > 0).reduce((acc, s) => acc + s.saldo, 0);
  const totalNegativo = saldosCalculados.filter((s) => s.saldo < 0).reduce((acc, s) => acc + s.saldo, 0);

  const totalBaseAtual = temImportado ? resumosImportados.length : saldosCalculados.length;
  const totalFiltradoAtual = temImportado ? importadosFiltrados.length : filtradosCalc.length;
  const equipeSelecionada = equipeFiltro !== "TODAS";

  const importStats = {
    totalColaboradores: Number(importJobAtual?.metadata?.total_colaboradores || 0),
    mapeados: Number(importJobAtual?.metadata?.mapeados || 0),
    naoMapeados: Number(importJobAtual?.metadata?.nao_mapeados || 0),
    totalBatidas: Number(importJobAtual?.metadata?.total_batidas || 0),
  };

  const comparativoAjustes = useMemo<ComparativoAjuste[]>(() => {
    return resumosEnriquecidos
      .map((r) => {
        const initial = r.payload?.he_manual?.initial;
        const last = r.payload?.he_manual?.last;
        if (!initial || !last) return null;

        const totalAntes = Number(initial.total_horas_extras_horas || 0);
        const totalDepois = Number(last.total_horas_extras_horas || 0);
        const reducao = Number((totalAntes - totalDepois).toFixed(2));
        if (reducao <= 0) return null;

        return {
          colaborador: r.colaborador_nome,
          equipe: r.equipe_label,
          funcao: r.funcao_label,
          he70_antes: Number(initial.he_70_horas || 0),
          he70_depois: Number(last.he_70_horas || 0),
          he100_antes: Number(initial.he_100_horas || 0),
          he100_depois: Number(last.he_100_horas || 0),
          total_antes: totalAntes,
          total_depois: totalDepois,
          reducao_total: reducao,
          credito_antes: Number(initial.credito_horas || 0),
          credito_depois: Number(last.credito_horas || 0),
          debito_antes: Number(initial.debito_horas || 0),
          debito_depois: Number(last.debito_horas || 0),
          atualizado_em: last.at || "",
          motivo: last.motivo || "Ajuste manual de H.E.",
        };
      })
      .filter((v): v is ComparativoAjuste => Boolean(v))
      .sort((a, b) => a.colaborador.localeCompare(b.colaborador));
  }, [resumosEnriquecidos]);

  const analiseEquipes = useMemo(() => {
    const grupos = new Map<string, ResumoImportadoEnriquecido[]>();
    for (const r of importadosFiltrados) {
      const equipe = (r.equipe_label || "Sem equipe").trim();
      if (!grupos.has(equipe)) grupos.set(equipe, []);
      grupos.get(equipe)!.push(r);
    }

    const resumoPorEquipe: AnaliseEquipeResumo[] = [];
    const alertas: AnaliseEquipeAlerta[] = [];

    for (const [equipe, membros] of grupos.entries()) {
      const heVals = membros.map((m) => Number(m.total_horas_extras_horas || 0));
      const media = calcMedia(heVals);
      const mediana = calcMediana(heVals);
      const minimo = Math.min(...heVals);
      const maximo = Math.max(...heVals);
      const amplitude = maximo - minimo;
      const desvio = calcDesvioPadrao(heVals);
      const cvPercent = media > 0 ? Number(((desvio / media) * 100).toFixed(2)) : 0;

      const absDesvios = heVals.map((v) => Math.abs(v - mediana));
      const mad = calcMediana(absDesvios);

      let alertasEquipe = 0;
      let alertasCriticosEquipe = 0;
      for (const m of membros) {
        const he = Number(m.total_horas_extras_horas || 0);
        const desvioAbs = Math.abs(he - mediana);
        const scoreRobusto = mad > 0 ? desvioAbs / (1.4826 * mad) : (desvio > 0 ? desvioAbs / desvio : 0);

        let severidade: AnaliseEquipeAlerta["severidade"] | null = null;
        if (membros.length >= 2 && (desvioAbs >= 8 || scoreRobusto >= 3.5)) severidade = "CRITICO";
        else if (membros.length >= 2 && (desvioAbs >= 4 || scoreRobusto >= 2.5)) severidade = "ALERTA";
        else if (membros.length >= 3 && (desvioAbs >= 2 || scoreRobusto >= 1.8)) severidade = "ATENCAO";

        if (severidade) {
          const acaoSug = sugerirAcaoAlerta({
            severidade,
            saldo: Number(m.saldo || 0),
            desvio_abs_horas: Number(desvioAbs.toFixed(2)),
          });

          alertas.push({
            equipe,
            colaborador: m.colaborador_nome,
            funcao: m.funcao_label,
            he_total: he,
            credito_horas: Number(m.credito_horas || 0),
            debito_horas: Number(m.debito_horas || 0),
            saldo: Number(m.saldo || 0),
            mediana_equipe: mediana,
            desvio_abs_horas: Number(desvioAbs.toFixed(2)),
            score_robusto: Number(scoreRobusto.toFixed(2)),
            severidade,
            acao_prioritaria: acaoSug.acao,
            recomendacao: acaoSug.recomendacao,
          });
          alertasEquipe += 1;
          if (severidade === "CRITICO") alertasCriticosEquipe += 1;
        }
      }

      const riscoBruto =
        (cvPercent * 0.9)
        + (amplitude * 2)
        + ((membros.length > 0 ? alertasEquipe / membros.length : 0) * 40)
        + (alertasCriticosEquipe * 15);
      const riscoScore = Number(Math.max(0, Math.min(100, riscoBruto)).toFixed(1));
      const riscoNivel: AnaliseEquipeResumo["risco_nivel"] = riscoScore >= 75
        ? "CRITICO"
        : riscoScore >= 55
          ? "ALTO"
          : riscoScore >= 35
            ? "MEDIO"
            : "BAIXO";

      resumoPorEquipe.push({
        equipe,
        colaboradores: membros.length,
        media_he: Number(media.toFixed(2)),
        mediana_he: Number(mediana.toFixed(2)),
        minimo_he: Number(minimo.toFixed(2)),
        maximo_he: Number(maximo.toFixed(2)),
        amplitude_he: Number(amplitude.toFixed(2)),
        desvio_padrao_he: Number(desvio.toFixed(2)),
        cv_percent: cvPercent,
        alertas: alertasEquipe,
        risco_score: riscoScore,
        risco_nivel: riscoNivel,
      });
    }

    const severidadePeso = { CRITICO: 3, ALERTA: 2, ATENCAO: 1 } as const;
    alertas.sort((a, b) => {
      const diffSev = severidadePeso[b.severidade] - severidadePeso[a.severidade];
      if (diffSev !== 0) return diffSev;
      return b.desvio_abs_horas - a.desvio_abs_horas;
    });

    resumoPorEquipe.sort((a, b) => b.amplitude_he - a.amplitude_he);

    const medias = resumoPorEquipe.map((r) => r.media_he);
    const discrepanciaEntreEquipes = medias.length >= 2
      ? Number((Math.max(...medias) - Math.min(...medias)).toFixed(2))
      : 0;

    return {
      resumoPorEquipe,
      alertas,
      totalEquipes: resumoPorEquipe.length,
      totalAlertasCriticos: alertas.filter((a) => a.severidade === "CRITICO").length,
      totalAlertas: alertas.length,
      discrepanciaEntreEquipes,
    };
  }, [importadosFiltrados]);

  const alertasPorColaborador = useMemo(() => {
    const map = new Map<string, AnaliseEquipeAlerta>();
    for (const a of analiseEquipes.alertas) {
      const key = normalizeText(a.colaborador);
      const atual = map.get(key);
      const peso = (s: AnaliseEquipeAlerta["severidade"]) => (s === "CRITICO" ? 3 : s === "ALERTA" ? 2 : 1);
      if (!atual || peso(a.severidade) > peso(atual.severidade) || a.desvio_abs_horas > atual.desvio_abs_horas) {
        map.set(key, a);
      }
    }
    return map;
  }, [analiseEquipes.alertas]);

  const nomesComAlerta = useMemo(() => {
    return new Set(alertasPorColaborador.keys());
  }, [alertasPorColaborador]);

  const importadosVisiveis = useMemo(() => {
    if (!somenteDivergencias) return importadosFiltrados;
    return importadosFiltrados.filter((r) => nomesComAlerta.has(normalizeText(r.colaborador_nome)));
  }, [importadosFiltrados, nomesComAlerta, somenteDivergencias]);

  const planoAcaoEquipe = useMemo(() => {
    const byEq = new Map<string, AnaliseEquipeAlerta[]>();
    for (const a of analiseEquipes.alertas) {
      if (!byEq.has(a.equipe)) byEq.set(a.equipe, []);
      byEq.get(a.equipe)!.push(a);
    }

    const peso = (s: AnaliseEquipeAlerta["severidade"]) => (s === "CRITICO" ? 3 : s === "ALERTA" ? 2 : 1);

    return Array.from(byEq.entries()).map(([equipe, arr]) => {
      const ordenados = [...arr].sort((x, y) => {
        const p = peso(y.severidade) - peso(x.severidade);
        if (p !== 0) return p;
        return y.desvio_abs_horas - x.desvio_abs_horas;
      });
      const topo = ordenados[0];
      return {
        equipe,
        alertas: arr.length,
        criticos: arr.filter((x) => x.severidade === "CRITICO").length,
        topo,
      };
    }).sort((a, b) => {
      if (b.criticos !== a.criticos) return b.criticos - a.criticos;
      return b.alertas - a.alertas;
    });
  }, [analiseEquipes.alertas]);

  const exportarComparativoExcel = async () => {
    if (!profile?.company_id || importadosVisiveis.length === 0) return;

    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();

    const selecionados = importadosVisiveis
      .map((r) => ({ r, staff_id: resolverEmployeeId(r) }))
      .filter((x) => Boolean(x.staff_id));

    if (selecionados.length === 0) {
      toast({ title: "Sem vínculo de funcionário", description: "Não foi possível vincular os colaboradores filtrados ao cadastro de funcionários.", variant: "destructive" });
      return;
    }

    const staffIds = Array.from(new Set(selecionados.map((x) => x.staff_id as string)));
    const ini = selecionados
      .map((x) => x.r.periodo_inicio || `${mes}-01`)
      .sort()[0];
    const fim = selecionados
      .map((x) => x.r.periodo_fim || competenciaAtual)
      .sort()
      .reverse()[0];

    const { data: regsData, error: regsError } = await (supabase as any)
      .from("ponto_registros")
      .select("staff_id, data, hora, tipo")
      .eq("company_id", profile.company_id)
      .in("staff_id", staffIds)
      .gte("data", ini)
      .lte("data", fim)
      .order("staff_id")
      .order("data")
      .order("hora");

    if (regsError) {
      toast({ title: "Erro ao gerar relatório", description: regsError.message, variant: "destructive" });
      return;
    }

    const regs = (regsData || []) as Registro[];
    const byStaffDate = new Map<string, Registro[]>();
    for (const rg of regs) {
      const key = `${rg.staff_id}|${rg.data}`;
      const arr = byStaffDate.get(key) || [];
      arr.push(rg);
      byStaffDate.set(key, arr);
    }

    const jornada = jornadaPadrao;
    const detalheRows: Array<Record<string, any>> = [];
    const resumoRows: Array<Record<string, any>> = [];

    for (const { r, staff_id } of selecionados) {
      const inicio = r.periodo_inicio || `${mes}-01`;
      const fimColab = r.periodo_fim || competenciaAtual;
      const datas = eachDateIso(inicio, fimColab);
      const freqTurno = new Map<string, number>();
      const ajustesDiarios = Array.isArray(r.payload?.he_manual?.daily_adjustments)
        ? (r.payload?.he_manual?.daily_adjustments as AjusteDiario[])
        : [];
      const ajustePorData = new Map(ajustesDiarios.map((a) => [a.data, a]));

      const initial = r.payload?.he_manual?.initial;
      const heBefore = r.payload?.he_before;
      const he70Antes = Number(initial?.he_70_horas ?? heBefore?.he_70_horas ?? r.he_70_horas);
      const he100Antes = Number(initial?.he_100_horas ?? heBefore?.he_100_horas ?? r.he_100_horas);
      const heTotalAntes = Number(initial?.total_horas_extras_horas ?? heBefore?.total_horas_extras_horas ?? (he70Antes + he100Antes));
      const he70Atual = Number(Number(r.he_70_horas || 0).toFixed(2));
      const he100Atual = Number(Number(r.he_100_horas || 0).toFixed(2));
      const heTotalAtual = Number(Number(r.total_horas_extras_horas || 0).toFixed(2));
      const fatorAproxAntes = heTotalAtual > 0 ? Number((heTotalAntes / heTotalAtual).toFixed(4)) : 1;

      for (const dataIso of datas) {
        const diaRegs = byStaffDate.get(`${staff_id}|${dataIso}`) || [];
        const batidas = extrairBatidasPorDia(diaRegs);
        const horas = calcHorasTrabalhadasPorDia(diaRegs);
        const heDia = Number(Math.max(horas - jornada, 0).toFixed(2));

        const ajusteDia = ajustePorData.get(dataIso);
        const possuiAntesReal = Boolean(
          ajusteDia && (
            ajusteDia.entrada1_antes ||
            ajusteDia.saida1_antes ||
            ajusteDia.entrada2_antes ||
            ajusteDia.saida2_antes ||
            ajusteDia.he_dia_antes !== undefined
          )
        );

        const heDiaAntesAprox = Number((heDia * fatorAproxAntes).toFixed(2));
        const usarAprox = !possuiAntesReal && heTotalAntes > 0;

        const entradaAntes = possuiAntesReal
          ? horaOuTraco(ajusteDia?.entrada1_antes)
          : usarAprox
            ? batidas.entrada1
            : "";
        const saidaAntes = possuiAntesReal
          ? horaOuTraco(ajusteDia?.saida1_antes)
          : usarAprox
            ? batidas.saida1
            : "";
        const entrada2Antes = possuiAntesReal
          ? horaOuTraco(ajusteDia?.entrada2_antes)
          : usarAprox
            ? batidas.entrada2
            : "";
        const saida2Antes = possuiAntesReal
          ? horaOuTraco(ajusteDia?.saida2_antes)
          : usarAprox
            ? batidas.saida2
            : "";
        const heDiaAntes = possuiAntesReal
          ? Number(Number(ajusteDia?.he_dia_antes || 0).toFixed(2))
          : usarAprox
            ? heDiaAntesAprox
            : null;

        const entradaRef = batidas.entrada1 === "-" ? "" : batidas.entrada1;
        const saidaRef = batidas.saida1 === "-" ? "" : batidas.saida1;
        if (entradaRef || saidaRef) {
          const chaveTurno = `${entradaRef}-${saidaRef}`;
          freqTurno.set(chaveTurno, (freqTurno.get(chaveTurno) || 0) + 1);
        }

        detalheRows.push({
          Colaborador: r.colaborador_nome,
          Equipe: r.equipe_label,
          Data: dataIso,
          "Entrada antes": entradaAntes,
          "Saída antes": saidaAntes,
          "2ª Entrada antes": entrada2Antes,
          "2ª Saída antes": saida2Antes,
          "H.E. dia antes": heDiaAntes,
          "Entrada atualizada": batidas.entrada1,
          "Saída atualizada": batidas.saida1,
          "2ª Entrada": batidas.entrada2,
          "2ª Saída": batidas.saida2,
          "Horas trabalhadas (dia)": Number(horas.toFixed(2)),
          "H.E. dia": heDia,
          "Antes disponível": possuiAntesReal ? "SIM" : usarAprox ? "APROX" : "NÃO",
        });
      }

      const turnoMaisFrequente = Array.from(freqTurno.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "-";
      const [entradaPadrao, saidaPadrao] = turnoMaisFrequente.includes("-") ? turnoMaisFrequente.split("-") : ["-", "-"];

      resumoRows.push({
        Colaborador: r.colaborador_nome,
        Equipe: r.equipe_label,
        Função: r.funcao_label,
        "HE total antes (70%+100%)": Number(heTotalAntes.toFixed(2)),
        "HE 70% antes": Number(he70Antes.toFixed(2)),
        "HE 100% antes": Number(he100Antes.toFixed(2)),
        "HE 70% atualizada": he70Atual,
        "HE 100% atualizada": he100Atual,
        "HE total atualizada (70%+100%)": heTotalAtual,
        "Diferença HE total (atual - antes)": Number((heTotalAtual - heTotalAntes).toFixed(2)),
        "Entrada padrão atualizada": entradaPadrao || "-",
        "Saída padrão atualizada": saidaPadrao || "-",
        "Fonte horas antes": initial ? "payload.he_manual.initial" : heBefore ? "payload.he_before" : "sem_snapshot",
      });
    }

    const wsResumo = XLSX.utils.json_to_sheet(resumoRows);
    wsResumo["!cols"] = Object.keys(resumoRows[0] || {}).map((k) => ({ wch: Math.max(18, k.length + 2) }));

    const wsDetalhe = XLSX.utils.json_to_sheet(detalheRows);
    wsDetalhe["!cols"] = Object.keys(detalheRows[0] || {}).map((k) => ({ wch: Math.max(16, k.length + 2) }));

    const aplicarTiposExcel = (
      ws: any,
      opts: {
        numeros?: string[];
        datasIso?: string[];
        horas?: string[];
      }
    ) => {
      if (!ws?.["!ref"]) return;
      const range = XLSX.utils.decode_range(ws["!ref"]);
      const headers: string[] = [];
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        const addr = XLSX.utils.encode_cell({ r: 0, c });
        headers[c] = String(ws[addr]?.v || "").trim();
      }

      const idx = (name: string) => headers.findIndex((h) => h === name);

      const setNumber = (row: number, colName: string, numFmt = "0.00") => {
        const c = idx(colName);
        if (c < 0) return;
        const addr = XLSX.utils.encode_cell({ r: row, c });
        const raw = ws[addr]?.v;
        if (raw === "" || raw == null || Number.isNaN(Number(raw))) return;
        ws[addr] = {
          t: "n",
          v: Number(raw),
          z: numFmt,
          s: { numFmt },
        };
      };

      const setDateIso = (row: number, colName: string) => {
        const c = idx(colName);
        if (c < 0) return;
        const addr = XLSX.utils.encode_cell({ r: row, c });
        const raw = String(ws[addr]?.v || "");
        const serial = excelDateSerial(raw);
        if (serial == null) return;
        ws[addr] = {
          t: "n",
          v: serial,
          z: "dd/mm/yyyy",
          s: { numFmt: "dd/mm/yyyy" },
        };
      };

      const setHora = (row: number, colName: string) => {
        const c = idx(colName);
        if (c < 0) return;
        const addr = XLSX.utils.encode_cell({ r: row, c });
        const raw = String(ws[addr]?.v || "");
        const frac = excelTimeFraction(raw);
        if (frac == null) return;
        ws[addr] = {
          t: "n",
          v: frac,
          z: "hh:mm",
          s: { numFmt: "hh:mm" },
        };
      };

      for (let rIx = 1; rIx <= range.e.r; rIx += 1) {
        (opts.numeros || []).forEach((col) => setNumber(rIx, col));
        (opts.datasIso || []).forEach((col) => setDateIso(rIx, col));
        (opts.horas || []).forEach((col) => setHora(rIx, col));
      }

      ws["!autofilter"] = {
        ref: XLSX.utils.encode_range({ s: { r: 0, c: range.s.c }, e: { r: range.e.r, c: range.e.c } }),
      };
    };

    aplicarTiposExcel(wsResumo, {
      numeros: [
        "HE total antes (70%+100%)",
        "HE 70% antes",
        "HE 100% antes",
        "HE 70% atualizada",
        "HE 100% atualizada",
        "HE total atualizada (70%+100%)",
        "Diferença HE total (atual - antes)",
      ],
      horas: ["Entrada padrão atualizada", "Saída padrão atualizada"],
    });

    aplicarTiposExcel(wsDetalhe, {
      numeros: ["H.E. dia antes", "Horas trabalhadas (dia)", "H.E. dia"],
      datasIso: ["Data"],
      horas: [
        "Entrada antes",
        "Saída antes",
        "2ª Entrada antes",
        "2ª Saída antes",
        "Entrada atualizada",
        "Saída atualizada",
        "2ª Entrada",
        "2ª Saída",
      ],
    });

    XLSX.utils.book_append_sheet(wb, wsResumo, "Resumo Nome a Nome");
    XLSX.utils.book_append_sheet(wb, wsDetalhe, "Batidas Atualizadas");

    XLSX.writeFile(wb, `WF_BancoHoras_Relatorio_Ajustado_${mes}.xlsx`, {
      cellStyles: true,
    });
  };

  const exportarComparativoPdf = () => {
    if (comparativoAjustes.length === 0) return;

    const totalAntes = Number(comparativoAjustes.reduce((a, b) => a + b.total_antes, 0).toFixed(2));
    const totalDepois = Number(comparativoAjustes.reduce((a, b) => a + b.total_depois, 0).toFixed(2));
    const reducaoTotal = Number(comparativoAjustes.reduce((a, b) => a + b.reducao_total, 0).toFixed(2));

    let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Conferência de Ponto PDF - Antes/Depois ${escapeHtml(mes)}</title><style>
      body{font-family:Arial,sans-serif;padding:16px;color:#111827;font-size:12px}
      h1{font-size:18px;color:#1d4ed8;margin:0 0 6px 0}
      p{margin:2px 0 10px 0;color:#374151}
      .kpi{display:flex;gap:8px;margin:10px 0 12px 0}
      .kpi div{border:1px solid #d1d5db;border-radius:8px;padding:8px 10px;min-width:150px}
      table{width:100%;border-collapse:collapse;font-size:10px}
      th,td{border:1px solid #d1d5db;padding:4px 6px;text-align:left}
      th{background:#f3f4f6}
      td.num{text-align:right}
      @media print{body{padding:8px}}
    </style></head><body>`;

    html += `<h1>Conferência de Ponto PDF — Comparativo Antes/Depois</h1>`;
    html += `<p><strong>Competência:</strong> ${escapeHtml(mes)} (${escapeHtml(fmtDate(competenciaAtual))})</p>`;
    html += `<div class="kpi">
      <div><strong>Colaboradores ajustados</strong><br/>${escapeHtml(comparativoAjustes.length)}</div>
      <div><strong>HE Antes</strong><br/>${escapeHtml(fmtDec(totalAntes))} h</div>
      <div><strong>HE Depois</strong><br/>${escapeHtml(fmtDec(totalDepois))} h</div>
      <div><strong>Redução Total</strong><br/>${escapeHtml(fmtDec(reducaoTotal))} h</div>
    </div>`;

    html += `<table><tr>
      <th>Colaborador</th><th>Equipe/Função</th>
      <th>HE 70 Antes</th><th>HE 70 Depois</th>
      <th>HE 100 Antes</th><th>HE 100 Depois</th>
      <th>Total Antes</th><th>Total Depois</th><th>Redução</th><th>Motivo</th><th>Ajustado em</th>
    </tr>`;

    comparativoAjustes.forEach((r) => {
      html += `<tr>
        <td>${escapeHtml(r.colaborador)}</td>
        <td>${escapeHtml(r.equipe)} · ${escapeHtml(r.funcao)}</td>
        <td class="num">${escapeHtml(fmtDec(r.he70_antes))}</td>
        <td class="num">${escapeHtml(fmtDec(r.he70_depois))}</td>
        <td class="num">${escapeHtml(fmtDec(r.he100_antes))}</td>
        <td class="num">${escapeHtml(fmtDec(r.he100_depois))}</td>
        <td class="num">${escapeHtml(fmtDec(r.total_antes))}</td>
        <td class="num">${escapeHtml(fmtDec(r.total_depois))}</td>
        <td class="num">${escapeHtml(fmtDec(r.reducao_total))}</td>
        <td>${escapeHtml(r.motivo)}</td>
        <td>${escapeHtml(fmtDateTime(r.atualizado_em))}</td>
      </tr>`;
    });

    html += `</table></body></html>`;

    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 350);
  };

  const exportarPlanoAuditoriaExcel = async () => {
    if (analiseEquipes.alertas.length === 0) return;

    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();

    const linhasPlano = planoAcaoEquipe.map((p, idx) => ({
      Prioridade: idx + 1,
      Equipe: p.equipe,
      "Alertas na equipe": p.alertas,
      "Críticos na equipe": p.criticos,
      "Colaborador foco": p.topo?.colaborador || "",
      "Severidade foco": p.topo?.severidade || "",
      "Desvio foco (h)": Number(p.topo?.desvio_abs_horas || 0),
      "Ação prioritária": p.topo?.acao_prioritaria || "",
      "Recomendação": p.topo?.recomendacao || "",
      Responsavel: "",
      Prazo: "",
      Status: "PENDENTE",
      Período: `${periodoInicio || "-"} a ${periodoFim || "-"}`,
    }));

    const linhasAlertas = analiseEquipes.alertas.map((a) => ({
      Equipe: a.equipe,
      Colaborador: a.colaborador,
      Função: a.funcao,
      Severidade: a.severidade,
      "HE total": Number(a.he_total),
      "Mediana equipe": Number(a.mediana_equipe),
      "Desvio (h)": Number(a.desvio_abs_horas),
      "Score robusto": Number(a.score_robusto),
      "Crédito (h)": Number(a.credito_horas),
      "Débito (h)": Number(a.debito_horas),
      "Saldo (h)": Number(a.saldo),
      "Ação prioritária": a.acao_prioritaria,
      Recomendação: a.recomendacao,
    }));

    const wsPlano = XLSX.utils.json_to_sheet(linhasPlano);
    const wsAlertas = XLSX.utils.json_to_sheet(linhasAlertas);

    wsPlano["!autofilter"] = { ref: wsPlano["!ref"] };
    wsAlertas["!autofilter"] = { ref: wsAlertas["!ref"] };

    wsPlano["!cols"] = [
      { wch: 10 }, { wch: 22 }, { wch: 16 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 14 },
      { wch: 34 }, { wch: 50 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 24 },
    ];
    wsAlertas["!cols"] = [
      { wch: 20 }, { wch: 26 }, { wch: 18 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 12 },
      { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 30 }, { wch: 45 },
    ];

    XLSX.utils.book_append_sheet(wb, wsPlano, "Plano Auditoria");
    XLSX.utils.book_append_sheet(wb, wsAlertas, "Alertas Detalhados");

    XLSX.writeFile(wb, `WF_Plano_Auditoria_HE_${mes}.xlsx`, { cellStyles: true });
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 bg-header-gradient text-primary-foreground px-4 py-3 flex items-center gap-3 shadow-md">
        <button onClick={goBack} className="p-1.5 rounded-lg hover:bg-white/10 transition">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex-1">
          <h1 className="font-display font-bold text-base">Conferência de Ponto (PDF RH)</h1>
          <p className="text-[10px] text-primary-foreground/70">
            {temImportado ? "Resumo importado da Jornada (PontoMais PDF)" : "Conferência mensal por colaborador"}
          </p>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-4 space-y-4 pb-10">
        <div className="sticky top-[58px] z-20 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 -mx-4 px-4 py-2 space-y-3 border-b border-border/40">
          {/* Filtro por período (não por mês) */}
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-card p-2">
            <label className="flex-1 min-w-[170px] rounded-lg border border-border bg-secondary px-3 py-1.5">
              <span className="text-[10px] uppercase font-semibold text-muted-foreground">Início</span>
              <input
                type="date"
                value={periodoInicio}
                onChange={(e) => setPeriodoInicio(e.target.value)}
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>

            <label className="flex-1 min-w-[170px] rounded-lg border border-border bg-secondary px-3 py-1.5">
              <span className="text-[10px] uppercase font-semibold text-muted-foreground">Fim</span>
              <input
                type="date"
                value={periodoFim}
                onChange={(e) => setPeriodoFim(e.target.value)}
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>

            <button
              type="button"
              onClick={irPeriodoAtual}
              className="h-9 px-3 shrink-0 rounded-lg border border-border bg-secondary hover:bg-muted text-xs font-semibold flex items-center gap-1"
              aria-label="Ir para período atual"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Atual
            </button>
          </div>

          {/* Busca */}
          <div className="relative">
            <Search className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={temImportado ? "Buscar colaborador/equipe..." : "Buscar funcionário..."}
              className="w-full h-10 pl-9 pr-9 rounded-xl border border-border bg-secondary text-sm focus:outline-none focus:ring-1 focus:ring-primary"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca("")}
                className="absolute right-2 top-2 h-6 w-6 rounded-md hover:bg-muted flex items-center justify-center"
                aria-label="Limpar busca"
              >
                <X className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
            )}
          </div>

          {/* Filtros suspensos */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <div className="rounded-xl border border-border bg-card px-3 py-2">
              <label className="text-[10px] font-semibold uppercase text-muted-foreground">Equipe</label>
              <select
                value={equipeFiltro}
                onChange={(e) => {
                  const valor = e.target.value;
                  setEquipeFiltro(valor);
                  setFuncaoFiltro("TODAS");
                }}
                className="w-full mt-1 h-8 bg-transparent text-sm outline-none"
              >
                <option value="TODAS">Todas as equipes</option>
                {equipesDisponiveis.map((eq) => (
                  <option key={eq} value={eq}>{eq}</option>
                ))}
              </select>
            </div>

            <div className="rounded-xl border border-border bg-card px-3 py-2">
              <label className="text-[10px] font-semibold uppercase text-muted-foreground">Função</label>
              <select
                value={funcaoFiltro}
                onChange={(e) => setFuncaoFiltro(e.target.value)}
                disabled={!equipeSelecionada}
                className="w-full mt-1 h-8 bg-transparent text-sm outline-none disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <option value="TODAS">
                  {equipeSelecionada ? "Todas as funções" : "Selecione uma equipe primeiro"}
                </option>
                {equipeSelecionada && funcoesDisponiveis.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
              {!equipeSelecionada && (
                <p className="text-[10px] text-muted-foreground mt-1">Escolha a equipe para liberar as funções.</p>
              )}
            </div>

            <div className="rounded-xl border border-border bg-card px-3 py-2">
              <label className="text-[10px] font-semibold uppercase text-muted-foreground">Saldo</label>
              <select
                value={saldoFiltro}
                onChange={(e) => setSaldoFiltro(e.target.value as FiltroSaldo)}
                className="w-full mt-1 h-8 bg-transparent text-sm outline-none"
              >
                <option value="TODOS">Todos</option>
                <option value="POSITIVOS">Somente positivos</option>
                <option value="NEGATIVOS">Somente negativos</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground px-1">
            <span>
              Mostrando <b>{temImportado ? importadosVisiveis.length : totalFiltradoAtual}</b> de <b>{totalBaseAtual}</b>
              {temImportado && somenteDivergencias && " · somente divergências"}
            </span>
            <div className="flex items-center gap-3">
              {temImportado && (
                <Button
                  type="button"
                  variant={somenteDivergencias ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSomenteDivergencias((v) => !v)}
                  className="h-7 text-[11px]"
                >
                  {somenteDivergencias ? "Exibir todos" : "Somente divergências"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={revalidarResumoNoBanco}
                disabled={loadingRevalidarResumo || loading}
                className="h-7 text-[11px]"
              >
                <RotateCcw className={`w-3 h-3 mr-1 ${loadingRevalidarResumo ? "animate-spin" : ""}`} />
                {loadingRevalidarResumo ? "Revalidando..." : "Revalidar resumo no banco"}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setEquipeFiltro("TODAS");
                  setFuncaoFiltro("TODAS");
                  setSaldoFiltro("TODOS");
                  setBusca("");
                  setSomenteDivergencias(false);
                }}
                className="underline underline-offset-2"
              >
                Limpar filtros
              </button>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground px-1">
            Última validação de confiança: {ultimaValidacaoResumo ? fmtDateTime(ultimaValidacaoResumo) : "ainda não executada"}
          </p>
        </div>

        {/* Esta tela: envio e processamento. Análise (ranking, pendências, avisos) no WF Dashboards. */}
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2" data-testid="aviso-area-envio">
          <p className="text-xs text-indigo-950">
            <b>Área de envio e processamento do ponto:</b> anexar PDF, conferir e importar a planilha Excel, decidir conflitos e fechar a competência.
            A análise de HE por equipe, as pendências de vínculo e os avisos de batidas ficam no dashboard.
          </p>
          <Link
            to={`/dashboards/conferencia-ponto?${new URLSearchParams({ inicio: periodoInicio, fim: periodoFim }).toString()}`}
            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50"
          >
            Abrir análise no dashboard →
          </Link>
        </div>

        {/* Fechamento da competência */}
        <div className={`rounded-xl border p-3 ${competenciaStatus.status === "fechado" ? "bg-red-50 border-red-200" : "bg-green-50 border-green-200"}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold flex items-center gap-2">
                {competenciaStatus.status === "fechado" ? <Lock className="w-4 h-4 text-red-600" /> : <Unlock className="w-4 h-4 text-green-600" />}
                Competência {mes} — {competenciaStatus.status === "fechado" ? "FECHADA" : "ABERTA"}
              </p>
              <p className="text-xs text-muted-foreground">
                {competenciaStatus.status === "fechado"
                  ? `Fechada em ${fmtDateTime(competenciaStatus.fechado_em)}`
                  : competenciaStatus.reaberto_em
                    ? `Reaberta em ${fmtDateTime(competenciaStatus.reaberto_em)}`
                    : "Ainda sem fechamento"}
              </p>
            </div>

            {canManageFechamento && (
              <div className="flex flex-col items-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={sincronizarPontomais}
                  disabled={loadingSyncPontomais}
                >
                  <RotateCcw className={`w-3.5 h-3.5 mr-1 ${loadingSyncPontomais ? "animate-spin" : ""}`} />
                  {loadingSyncPontomais ? "Sincronizando..." : "Sincronizar PontoMais"}
                </Button>

                {competenciaStatus.status === "aberto" ? (
                  <Button size="sm" onClick={fecharCompetencia} disabled={loadingFechamento} className="bg-red-600 hover:bg-red-700">
                    <Lock className="w-3.5 h-3.5 mr-1" /> Fechar Competência
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={reabrirCompetencia} disabled={loadingFechamento}>
                    <Unlock className="w-3.5 h-3.5 mr-1" /> Reabrir Competência
                  </Button>
                )}

                <p className="text-[10px] text-muted-foreground text-right">
                  Última sync API: {ultimaSyncPontomais ? fmtDateTime(ultimaSyncPontomais) : "—"}
                </p>
              </div>
            )}
          </div>
        </div>

        {canManageFechamento && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold flex items-center gap-2">
                  <Upload className="w-4 h-4 text-blue-700" />
                  Importação oficial via PDF PontoMais
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Fluxo recomendado: anexar PDF(s) → pré-check de vínculo/cobertura → aplicar importação.
                </p>
                <p className="text-[11px] mt-2 text-blue-900">
                  Job atual: <b>{importJobAtual?.id ? importJobAtual.id.slice(0, 8) : "—"}</b> · Status: <b>{importJobAtual?.status || "sem job"}</b>
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={selecionarPdfParaImportacao} disabled={loadingImportPdf || competenciaStatus.status === "fechado"}>
                  <Upload className="w-3.5 h-3.5 mr-1" />
                  {loadingImportPdf ? "Enviando..." : "Anexar PDF(s)"}
                </Button>
                <Button size="sm" variant="outline" onClick={conferenciaExcel.selecionarArquivo} disabled={conferenciaExcel.carregando} title="Conferência somente leitura: não grava no banco">
                  <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
                  {conferenciaExcel.carregando ? "Lendo Excel..." : "Conferir Excel (.xlsx)"}
                </Button>
                <ImportarSemanaExcel sb={sbHistoricoPonto} companyId={profile?.company_id} podeGravar={canManageAjustes} onImportado={historicoExcel.recarregar} />
                <Button size="sm" variant="outline" onClick={rodarPrecheckPdf} disabled={loadingPrecheckPdf || !importJobAtual?.id || competenciaStatus.status === "fechado"}>
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                  {loadingPrecheckPdf ? "Validando..." : "Rodar pré-check"}
                </Button>
                <Button size="sm" onClick={aplicarImportacaoPdf} disabled={loadingAplicarPdf || !importJobAtual?.id || competenciaStatus.status === "fechado"}>
                  <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
                  {loadingAplicarPdf ? "Aplicando..." : "Aplicar importação"}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={cancelarImportacaoAtual}
                  disabled={loadingCancelarImportacao || !importJobAtual?.id || competenciaStatus.status === "fechado"}
                >
                  {loadingCancelarImportacao ? "Cancelando..." : "Cancelar job"}
                </Button>
              </div>
            </div>

            <ConferenciaPontoExcelPainel estado={conferenciaExcel.estado} inicio={periodoInicio} fim={periodoFim} onFechar={conferenciaExcel.limpar} />
            <HistoricoPontoExcelProcessamento
              estado={historicoExcel.estado} conflitos={historicoExcel.conflitos} inicio={periodoInicio} fim={periodoFim}
              podeGravar={canManageAjustes} sb={sbHistoricoPonto} onAlterado={historicoExcel.recarregar}
            />

            <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <div className="rounded-lg border border-blue-200 bg-white/70 px-2 py-1.5">
                <span className="text-muted-foreground">Colaboradores no job</span>
                <p className="font-semibold">{importStats.totalColaboradores}</p>
              </div>
              <div className="rounded-lg border border-green-200 bg-white/70 px-2 py-1.5">
                <span className="text-muted-foreground">Mapeados</span>
                <p className="font-semibold text-green-700">{importStats.mapeados}</p>
              </div>
              <div className="rounded-lg border border-red-200 bg-white/70 px-2 py-1.5">
                <span className="text-muted-foreground">Não mapeados</span>
                <p className="font-semibold text-red-700">{importStats.naoMapeados}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white/70 px-2 py-1.5">
                <span className="text-muted-foreground">Batidas válidas</span>
                <p className="font-semibold">{importStats.totalBatidas}</p>
              </div>
            </div>

            {importStats.naoMapeados > 0 && (
              <p className="mt-2 text-xs text-amber-700 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Existem colaboradores sem vínculo. Corrija no staging antes de aplicar/fechar competência.
              </p>
            )}
          </div>
        )}

        {temImportado ? (
          <>
            {onlyFallbackZeros && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                A competência {mes} foi sincronizada com base de colaboradores, mas a API não retornou horas/saldos.
                O histórico está visível abaixo para conferência, porém os valores ficam zerados até entrarem batidas/horas no PontoMais.
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-green-50 border border-green-200 rounded-xl p-3 text-center">
                <TrendingUp className="w-4 h-4 text-green-600 mx-auto mb-1" />
                <p className="text-base font-bold text-green-700">{fmtDec(totalCredito)} h</p>
                <p className="text-[10px] text-green-600">Crédito total</p>
              </div>
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-center">
                <TrendingDown className="w-4 h-4 text-red-500 mx-auto mb-1" />
                <p className="text-base font-bold text-red-600">{fmtDec(totalDebito)} h</p>
                <p className="text-[10px] text-red-500">Débito total</p>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-center">
                <FileSpreadsheet className="w-4 h-4 text-blue-600 mx-auto mb-1" />
                <p className="text-base font-bold text-blue-700">{fmtDec(totalHE)} h</p>
                <p className="text-[10px] text-blue-600">H.E. total (70%+100%)</p>
              </div>
            </div>

            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Análise inteligente por equipe (discrepância de H.E.)</p>
                  <p className="text-xs text-muted-foreground">
                    Detecta colaboradores fora do padrão da própria equipe, considerando mediana e dispersão da H.E. total.
                  </p>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs min-w-[280px]">
                  <div className="rounded-md border bg-white/80 px-2 py-1.5">
                    <span className="text-muted-foreground">Equipes</span>
                    <p className="font-semibold">{analiseEquipes.totalEquipes}</p>
                  </div>
                  <div className="rounded-md border bg-white/80 px-2 py-1.5">
                    <span className="text-muted-foreground">Alertas críticos</span>
                    <p className="font-semibold text-red-700">{analiseEquipes.totalAlertasCriticos}</p>
                  </div>
                  <div className="rounded-md border bg-white/80 px-2 py-1.5">
                    <span className="text-muted-foreground">Total de alertas</span>
                    <p className="font-semibold text-amber-700">{analiseEquipes.totalAlertas}</p>
                  </div>
                  <div className="rounded-md border bg-white/80 px-2 py-1.5">
                    <span className="text-muted-foreground">Dif. média entre equipes</span>
                    <p className="font-semibold">{fmtDec(analiseEquipes.discrepanciaEntreEquipes)} h</p>
                  </div>
                </div>
              </div>

              <div className="overflow-auto rounded-lg border bg-white/80">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="text-left p-2">Equipe</th>
                      <th className="text-right p-2">Colabs</th>
                      <th className="text-right p-2">HE média</th>
                      <th className="text-right p-2">HE mediana</th>
                      <th className="text-right p-2">Faixa min→max</th>
                      <th className="text-right p-2">Amplitude</th>
                      <th className="text-right p-2">CV %</th>
                      <th className="text-right p-2">Risco</th>
                      <th className="text-right p-2">Alertas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analiseEquipes.resumoPorEquipe.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-3 text-center text-muted-foreground">Sem dados para análise no filtro atual.</td>
                      </tr>
                    ) : analiseEquipes.resumoPorEquipe.map((eq) => (
                      <tr key={eq.equipe} className="border-t">
                        <td className="p-2 font-medium">{eq.equipe}</td>
                        <td className="p-2 text-right">{eq.colaboradores}</td>
                        <td className="p-2 text-right">{fmtDec(eq.media_he)}</td>
                        <td className="p-2 text-right">{fmtDec(eq.mediana_he)}</td>
                        <td className="p-2 text-right">{fmtDec(eq.minimo_he)} → {fmtDec(eq.maximo_he)}</td>
                        <td className="p-2 text-right font-semibold">{fmtDec(eq.amplitude_he)}</td>
                        <td className={`p-2 text-right ${eq.cv_percent >= 35 ? "text-red-700 font-semibold" : eq.cv_percent >= 20 ? "text-amber-700 font-semibold" : "text-green-700"}`}>
                          {fmtDec(eq.cv_percent)}%
                        </td>
                        <td className={`p-2 text-right font-semibold ${eq.risco_nivel === "CRITICO" ? "text-red-700" : eq.risco_nivel === "ALTO" ? "text-amber-700" : eq.risco_nivel === "MEDIO" ? "text-blue-700" : "text-green-700"}`}>
                          {fmtDec(eq.risco_score)} ({eq.risco_nivel})
                        </td>
                        <td className="p-2 text-right">{eq.alertas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium">Plano de ação prioritário por equipe</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={exportarPlanoAuditoriaExcel}
                    disabled={analiseEquipes.alertas.length === 0}
                    className="h-7 text-[11px]"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
                    Gerar plano de auditoria (.xlsx)
                  </Button>
                </div>
                {planoAcaoEquipe.length === 0 ? (
                  <p className="text-xs text-muted-foreground rounded-md border bg-white px-2 py-1.5">
                    Sem ações pendentes no filtro atual.
                  </p>
                ) : (
                  planoAcaoEquipe.map((p) => (
                    <div key={p.equipe} className="rounded-md border bg-white px-2 py-1.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{p.equipe}</span>
                        <span className="text-muted-foreground">alertas: {p.alertas}</span>
                        {p.criticos > 0 && <span className="text-red-700 font-semibold">críticos: {p.criticos}</span>}
                      </div>
                      {p.topo && (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          <b>Ação:</b> {p.topo.acao_prioritaria} · <b>Foco:</b> {p.topo.colaborador} ({fmtDec(p.topo.desvio_abs_horas)}h de desvio)
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium">Top discrepâncias (fora do padrão da equipe)</p>
                {analiseEquipes.alertas.length === 0 ? (
                  <p className="text-xs text-green-700 rounded-md border border-green-200 bg-green-50 px-2 py-1.5">
                    Nenhum colaborador fora da curva relevante no filtro atual.
                  </p>
                ) : (
                  analiseEquipes.alertas.slice(0, 10).map((a, idx) => (
                    <div key={`${a.equipe}-${a.colaborador}-${idx}`} className="rounded-md border bg-white px-2 py-2 text-xs space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${a.severidade === "CRITICO" ? "bg-red-100 text-red-700" : a.severidade === "ALERTA" ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"}`}>
                          {a.severidade}
                        </span>
                        <span className="font-semibold">{a.colaborador}</span>
                        <span className="text-muted-foreground">({a.equipe})</span>
                        <span>HE: <b>{fmtDec(a.he_total)}h</b></span>
                        <span>Mediana equipe: <b>{fmtDec(a.mediana_equipe)}h</b></span>
                        <span>Desvio: <b>{fmtDec(a.desvio_abs_horas)}h</b></span>
                      </div>
                      <div className="text-[11px] rounded bg-muted/50 px-2 py-1">
                        <b>Ação prioritária:</b> {a.acao_prioritaria}
                      </div>
                      <div className="text-[11px] text-muted-foreground px-1">
                        {a.recomendacao}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold flex items-center gap-2"><SlidersHorizontal className="w-4 h-4" /> Ajuste individual de H.E.</p>
                <p className="text-xs text-muted-foreground">
                  Edite colaborador por colaborador, registrando motivo. Depois exporte comparativo de antes/depois.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={exportarComparativoExcel} disabled={importadosVisiveis.length === 0}>
                  <FileSpreadsheet className="w-3.5 h-3.5 mr-1" /> Excel nome a nome
                </Button>
                <Button variant="outline" size="sm" onClick={exportarComparativoPdf} disabled={comparativoAjustes.length === 0}>
                  <Printer className="w-3.5 h-3.5 mr-1" /> PDF antes/depois
                </Button>
              </div>
            </div>

            {!loading && importadosVisiveis.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-6">
                {somenteDivergencias
                  ? "Nenhuma discrepância detectada para os filtros atuais."
                  : "Nenhum resumo importado para o período selecionado."}
              </p>
            )}

            <div className="space-y-2">
              {importadosVisiveis.map((r) => {
                const alertaAtual = alertasPorColaborador.get(normalizeText(r.colaborador_nome));
                return (
                  <div key={r.id} className="bg-card rounded-xl border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div>
                        <p className="font-semibold text-sm">{r.colaborador_nome}</p>
                        <p className="text-xs text-muted-foreground">{r.equipe_label} · {r.funcao_label}</p>
                        <p className="text-[10px] text-muted-foreground">
                          Atualizado em: {fmtDateTime(r.updated_at || null)}
                        </p>
                        {r.resumo_estimado_por_batidas && (
                          <p className="text-[10px] text-amber-700">
                            Resumo estimado pelas batidas do período (importação veio zerada).
                          </p>
                        )}
                      </div>
                      <span className={`text-xs font-bold ${r.saldo >= 0 ? "text-green-600" : "text-red-600"}`}>
                        Saldo {r.saldo >= 0 ? "+" : ""}{fmtDec(r.saldo)} h
                      </span>
                    </div>

                    {alertaAtual && (
                      <div className={`mb-2 rounded-md px-2 py-1 text-[11px] border ${
                        alertaAtual.severidade === "CRITICO"
                          ? "bg-red-50 border-red-200 text-red-700"
                          : alertaAtual.severidade === "ALERTA"
                            ? "bg-amber-50 border-amber-200 text-amber-700"
                            : "bg-blue-50 border-blue-200 text-blue-700"
                      }`}>
                        <b>{alertaAtual.severidade}</b> · {alertaAtual.acao_prioritaria}
                      </div>
                    )}

                    <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs">
                      <div className="rounded-lg bg-muted/40 p-2"><b>Crédito</b><br />{fmtDec(r.credito_horas)} h</div>
                      <div className="rounded-lg bg-muted/40 p-2"><b>Débito</b><br />{fmtDec(r.debito_horas)} h</div>
                      <div className="rounded-lg bg-muted/40 p-2"><b>H.E. 70%</b><br />{fmtDec(r.he_70_horas)} h</div>
                      <div className="rounded-lg bg-muted/40 p-2"><b>H.E. 100%</b><br />{fmtDec(r.he_100_horas)} h</div>
                      <div className="rounded-lg bg-muted/40 p-2"><b>Ad. Noturno</b><br />{fmtDec(r.adicional_noturno_horas)} h</div>
                      <div className="rounded-lg bg-muted/40 p-2"><b>Horas Normais</b><br />{fmtDec(r.horas_normais)} h</div>
                    </div>

                    {canManageAjustes && (
                      <div className="mt-3 pt-3 border-t border-border/60 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-muted-foreground">
                            {competenciaStatus.status === "fechado"
                              ? "Competência fechada: reabra para editar H.E."
                              : "Clique em Histórico diário para editar entrada/saída e recalcular H.E."}
                          </p>

                          <div className="flex gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant={historicoAbertoId === r.id ? "secondary" : "outline"}
                              onClick={() => {
                                if (historicoAbertoId === r.id) {
                                  setHistoricoAbertoId(null);
                                  setHistoricoDias([]);
                                  return;
                                }
                                abrirHistoricoDiario(r);
                              }}
                              disabled={competenciaStatus.status === "fechado" || loadingHistoricoId === r.id}
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 mr-1" />
                              {loadingHistoricoId === r.id ? "Carregando..." : historicoAbertoId === r.id ? "Fechar histórico" : "Histórico diário"}
                            </Button>
                          </div>
                        </div>

                        {historicoAbertoId === r.id && (
                          <div className="rounded-lg bg-muted/30 p-3 border border-border/60">
                            <p className="text-xs text-muted-foreground mb-2">
                              Período: {fmtDate(periodoInicio || r.periodo_inicio || `${mes}-01`)} a {fmtDate(periodoFim || r.periodo_fim || competenciaAtual)} · Jornada padrão {jornadaPadrao}h
                            </p>

                            <div className="overflow-auto max-h-[420px] border rounded-md bg-background">
                              <table className="w-full text-xs">
                                <thead className="sticky top-0 bg-muted">
                                  <tr>
                                    <th className="text-left p-2">Data</th>
                                    <th className="text-center p-2">1ª Entrada</th>
                                    <th className="text-center p-2">1ª Saída</th>
                                    <th className="text-center p-2">2ª Entrada</th>
                                    <th className="text-center p-2">2ª Saída</th>
                                    <th className="text-right p-2">Trab. (h)</th>
                                    <th className="text-right p-2">Saldo estimado</th>
                                    <th className="text-left p-2">Motivo da alteração</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {historicoDias.length === 0 ? (
                                    <tr>
                                      <td colSpan={8} className="p-4 text-center text-muted-foreground">
                                        Sem batidas dia-a-dia gravadas para este colaborador nesta competência.
                                      </td>
                                    </tr>
                                  ) : historicoDias.map((linha, idx) => (
                                    <tr key={linha.data} className="border-t">
                                      <td className="p-2 whitespace-nowrap">{fmtDate(linha.data)}</td>
                                      <td className="p-2">
                                        <input
                                          type="time"
                                          step={60}
                                          autoComplete="off"
                                          name={`entrada1-${linha.data}`}
                                          value={normalizarHoraInput(linha.entrada1) || ""}
                                          onChange={(e) => {
                                            const val = e.target.value || "-";
                                            setHistoricoDias((prev) => prev.map((d, i) => {
                                              if (i !== idx) return d;
                                              const next = { ...d, entrada1: val };
                                              const horas = calcHorasPorBatidasDiretas(next.entrada1, next.saida1, next.entrada2, next.saida2);
                                              return { ...next, horasTrabalhadas: horas, saldoEstimado: Number((horas - jornadaPadrao).toFixed(2)) };
                                            }));
                                          }}
                                          className="w-28 h-8 rounded border px-2"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="time"
                                          step={60}
                                          autoComplete="off"
                                          name={`saida1-${linha.data}`}
                                          value={normalizarHoraInput(linha.saida1) || ""}
                                          onChange={(e) => {
                                            const val = e.target.value || "-";
                                            setHistoricoDias((prev) => prev.map((d, i) => {
                                              if (i !== idx) return d;
                                              const next = { ...d, saida1: val };
                                              const horas = calcHorasPorBatidasDiretas(next.entrada1, next.saida1, next.entrada2, next.saida2);
                                              return { ...next, horasTrabalhadas: horas, saldoEstimado: Number((horas - jornadaPadrao).toFixed(2)) };
                                            }));
                                          }}
                                          className="w-28 h-8 rounded border px-2"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="time"
                                          step={60}
                                          autoComplete="off"
                                          name={`entrada2-${linha.data}`}
                                          value={normalizarHoraInput(linha.entrada2) || ""}
                                          onChange={(e) => {
                                            const val = e.target.value || "-";
                                            setHistoricoDias((prev) => prev.map((d, i) => {
                                              if (i !== idx) return d;
                                              const next = { ...d, entrada2: val };
                                              const horas = calcHorasPorBatidasDiretas(next.entrada1, next.saida1, next.entrada2, next.saida2);
                                              return { ...next, horasTrabalhadas: horas, saldoEstimado: Number((horas - jornadaPadrao).toFixed(2)) };
                                            }));
                                          }}
                                          className="w-28 h-8 rounded border px-2"
                                        />
                                      </td>
                                      <td className="p-2">
                                        <input
                                          type="time"
                                          step={60}
                                          autoComplete="off"
                                          name={`saida2-${linha.data}`}
                                          value={normalizarHoraInput(linha.saida2) || ""}
                                          onChange={(e) => {
                                            const val = e.target.value || "-";
                                            setHistoricoDias((prev) => prev.map((d, i) => {
                                              if (i !== idx) return d;
                                              const next = { ...d, saida2: val };
                                              const horas = calcHorasPorBatidasDiretas(next.entrada1, next.saida1, next.entrada2, next.saida2);
                                              return { ...next, horasTrabalhadas: horas, saldoEstimado: Number((horas - jornadaPadrao).toFixed(2)) };
                                            }));
                                          }}
                                          className="w-28 h-8 rounded border px-2"
                                        />
                                      </td>
                                      <td className="p-2 text-right">{fmtDec(linha.horasTrabalhadas)}</td>
                                      <td className={`p-2 text-right ${linha.saldoEstimado >= 0 ? "text-green-700" : "text-red-700"}`}>
                                        {linha.saldoEstimado >= 0 ? "+" : ""}{fmtDec(linha.saldoEstimado)}
                                      </td>
                                      <td className="p-2">
                                        <input
                                          value={linha.motivo}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setHistoricoDias((prev) => prev.map((d, i) => (i === idx ? { ...d, motivo: val } : d)));
                                          }}
                                          className="w-full min-w-[220px] h-8 rounded border px-2"
                                          placeholder="obrigatório quando alterar batida"
                                        />
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>

                            <div className="mt-2 flex justify-end gap-2">
                              <Button type="button" variant="outline" size="sm" onClick={() => { setHistoricoAbertoId(null); setHistoricoDias([]); }}>
                                Cancelar
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => salvarAjustePorDia(r)}
                                disabled={salvandoAjusteId === r.id || competenciaStatus.status === "fechado"}
                              >
                                {salvandoAjusteId === r.id ? "Salvando..." : "Salvar batidas do histórico"}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 bg-secondary rounded-xl border border-border px-3 py-2.5 max-w-sm">
              <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="text-xs text-muted-foreground">Jornada padrão</span>
              <div className="flex items-center gap-1 ml-auto">
                <button onClick={() => setJornadaPadrao((j) => Math.max(4, j - 0.5))} className="w-6 h-6 rounded-full text-sm font-bold hover:bg-muted flex items-center justify-center">−</button>
                <span className="text-sm font-bold w-8 text-center">{jornadaPadrao}h</span>
                <button onClick={() => setJornadaPadrao((j) => Math.min(12, j + 0.5))} className="w-6 h-6 rounded-full text-sm font-bold hover:bg-muted flex items-center justify-center">+</button>
              </div>
            </div>

            {!loading && saldosCalculados.length > 0 && (
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <div className="bg-green-50 border border-green-200 rounded-xl p-3 text-center">
                  <TrendingUp className="w-4 h-4 text-green-600 mx-auto mb-1" />
                  <p className="text-base font-bold text-green-700">{fmtHoras(totalPositivo)}</p>
                  <p className="text-[10px] text-green-600">Horas positivas</p>
                </div>
                <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-center">
                  <TrendingDown className="w-4 h-4 text-red-500 mx-auto mb-1" />
                  <p className="text-base font-bold text-red-600">{fmtHoras(totalNegativo)}</p>
                  <p className="text-[10px] text-red-500">Horas negativas</p>
                </div>
              </div>
            )}

            {loading && <p className="text-center text-sm text-muted-foreground py-6">Calculando saldos...</p>}
            {!loading && filtradosCalc.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-6">Nenhum registro encontrado para este mês.</p>
            )}

            {!loading && filtradosCalc.map((s) => (
              <div
                key={s.funcionario.id}
                className={`bg-card rounded-xl border p-3 flex items-center gap-3 ${
                  s.saldo > 0 ? "border-green-200" : s.saldo < 0 ? "border-red-200" : "border-border"
                }`}
              >
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm truncate">{s.funcionario.nome}</p>
                  <p className="text-xs text-muted-foreground">{s.funcionario.funcao} · {s.diasTrabalhados} dias</p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`text-base font-bold ${s.saldo > 0 ? "text-green-600" : s.saldo < 0 ? "text-red-600" : "text-muted-foreground"}`}>
                    {fmtHoras(s.saldo)}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {fmtHoras(s.horasTrabalhadas).replace("+", "")} / {fmtHoras(s.horasPrevistas).replace("+", "")}
                  </p>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
