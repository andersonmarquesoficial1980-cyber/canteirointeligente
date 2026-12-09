import { currentCompanyShort } from "@/config/company";
// Agregações do relatório de Combustível (WF Relatórios). Funções puras, sem acesso a banco.

export interface SaidaRow {
  id: string; data: string; hora?: string | null; litros: number | null; fonte: string | null;
  equipment_fleet: string | null; equipment_type?: string | null;
  horimetro?: number | null; km_odometro?: number | null; ogs?: string | null;
  fornecedor?: string | null; lubrificador?: string | null; autorizado_por?: string | null;
  terceiro_placa?: string | null; terceiro_modelo?: string | null; comboio_fleet?: string | null;
}
export interface EntradaRow {
  id: string; data: string; hora?: string | null; litros: number; valor_unitario: number | null; valor_total: number | null;
  fornecedor?: string | null; nfe?: string | null;
}
export interface AfericaoRow { id: string; data: string; hora?: string | null; saldo_sistema: number; litros_medido: number; diferenca: number; leitura_bomba?: number | null; litros_balde?: number | null }
export interface ChecklistResumo { id: string; data: string; ref: string; naoConforme: boolean }

const n = (v: number | null | undefined) => Number(v) || 0;
const r2 = (v: number) => Math.round(v * 100) / 100;

export const ORIGENS = ["tanque", "comboio", "terceiros", "posto", "shelbox", "manual"] as const;
export const ORIGEM_LABEL: Record<string, string> = {
  tanque: "Tanque", comboio: "Comboio", terceiros: "Terceiros", posto: "Posto", shelbox: "Shelbox", manual: "Manual",
};
export const origemOf = (r: { fonte: string | null }) => (r.fonte || "manual").toLowerCase();
export const ogsNum = (ogs: string | null | undefined) => (ogs ? ogs.split("|")[0].trim() : "Sem OGS") || "Sem OGS";

export function totaisPorOrigem(rows: SaidaRow[]): Record<string, number> {
  const t: Record<string, number> = {};
  for (const r of rows) { const o = origemOf(r); t[o] = r2((t[o] || 0) + n(r.litros)); }
  return t;
}

/** Saídas por dia, uma coluna por origem. Ordenado por data. */
export function saidasPorDia(rows: SaidaRow[]): Array<Record<string, number | string>> {
  const m = new Map<string, Record<string, number | string>>();
  for (const r of rows) {
    const d = m.get(r.data) || { data: r.data };
    const o = origemOf(r);
    d[o] = r2(n(d[o] as number) + n(r.litros));
    m.set(r.data, d);
  }
  return [...m.values()].sort((a, b) => String(a.data).localeCompare(String(b.data)));
}

export function topPor<T>(rows: T[], key: (r: T) => string, val: (r: T) => number, limite = 10): { nome: string; litros: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) || 0) + val(r));
  return [...m.entries()].map(([nome, litros]) => ({ nome, litros: r2(litros) })).sort((a, b) => b.litros - a.litros).slice(0, limite);
}

/**
 * Consumo médio por equipamento (frota própria): litros abastecidos após o 1º abastecimento
 * ÷ diferença do medidor (horímetro/odômetro) no período. Exige 2+ abastecimentos com medidor.
 */
export function consumoMedio(rows: SaidaRow[]) {
  const por = new Map<string, SaidaRow[]>();
  for (const r of rows) {
    if (origemOf(r) === "terceiros" || !r.equipment_fleet) continue;
    por.set(r.equipment_fleet, [...(por.get(r.equipment_fleet) || []), r]);
  }
  return [...por.entries()].map(([frota, lista]) => {
    const ord = [...lista].sort((a, b) => `${a.data} ${a.hora || ""}`.localeCompare(`${b.data} ${b.hora || ""}`));
    const litros = ord.reduce((s, r) => s + n(r.litros), 0);
    const usaKm = ord.some((r) => n(r.km_odometro) > 0);
    const medidas = ord.map((r) => n(usaKm ? r.km_odometro : r.horimetro)).filter((x) => x > 0);
    const delta = medidas.length >= 2 ? Math.max(...medidas) - Math.min(...medidas) : 0;
    const litrosAposPrimeiro = ord.slice(1).reduce((s, r) => s + n(r.litros), 0);
    return {
      frota, abastecimentos: ord.length, litros: r2(litros), unidade: usaKm ? "km" : "h", delta: r2(delta),
      consumo: delta > 0 && ord.length >= 2 ? r2(litrosAposPrimeiro / delta) : null,
    };
  }).sort((a, b) => b.litros - a.litros);
}

export function terceirosPorPlaca(rows: SaidaRow[]) {
  const m = new Map<string, { placa: string; modelo: string; abastecimentos: number; litros: number }>();
  for (const r of rows) {
    if (origemOf(r) !== "terceiros") continue;
    const placa = r.terceiro_placa || r.equipment_fleet || "—";
    const x = m.get(placa) || { placa, modelo: r.terceiro_modelo || "—", abastecimentos: 0, litros: 0 };
    x.abastecimentos += 1; x.litros = r2(x.litros + n(r.litros));
    m.set(placa, x);
  }
  return [...m.values()].sort((a, b) => b.litros - a.litros);
}

export function resumoEntradas(entradas: EntradaRow[]) {
  const litros = entradas.reduce((s, e) => s + n(e.litros), 0);
  const comValor = entradas.filter((e) => e.valor_unitario != null && n(e.valor_unitario) > 0);
  const litrosComValor = comValor.reduce((s, e) => s + n(e.litros), 0);
  const valorTotal = comValor.reduce((s, e) => s + n(e.valor_total ?? n(e.litros) * n(e.valor_unitario)), 0);
  return {
    litros: r2(litros), valorTotal: r2(valorTotal),
    precoMedio: litrosComValor > 0 ? r2(valorTotal / litrosComValor) : null,
    pendentes: entradas.filter((e) => e.valor_unitario == null || n(e.valor_unitario) <= 0).length,
  };
}

/** Variações do valor unitário entre entradas consecutivas (por data). */
export function variacoesPreco(entradas: EntradaRow[]) {
  const ord = entradas.filter((e) => e.valor_unitario != null && n(e.valor_unitario) > 0)
    .sort((a, b) => `${a.data} ${a.hora || ""}`.localeCompare(`${b.data} ${b.hora || ""}`));
  const out: { data: string; anterior: number; novo: number; variacaoPct: number }[] = [];
  for (let i = 1; i < ord.length; i++) {
    const a = n(ord[i - 1].valor_unitario), b = n(ord[i].valor_unitario);
    if (a !== b) out.push({ data: ord[i].data, anterior: a, novo: b, variacaoPct: r2(((b - a) / a) * 100) });
  }
  return out;
}

/** Série cronológica das aferições do tanque (diferença = saldo do sistema − litros aferidos). */
export function afericoesSerie(afericoes: AfericaoRow[]) {
  return [...afericoes]
    .filter((a) => a.leitura_bomba !== null) // formato antigo (comparava com saldo) não entra no gráfico
    .sort((a, b) => `${a.data} ${a.hora || ""}`.localeCompare(`${b.data} ${b.hora || ""}`))
    .map((a) => ({ data: a.data, rotulo: `${a.data.slice(8, 10)}/${a.data.slice(5, 7)}`, diferenca: r2(n(a.diferenca)) }));
}

/** Evolução do valor unitário (R$/L) por entrada de combustível com valor informado. */
export function evolucaoValorUnitario(entradas: EntradaRow[]) {
  return entradas.filter((e) => e.valor_unitario != null && n(e.valor_unitario) > 0)
    .sort((a, b) => `${a.data} ${a.hora || ""}`.localeCompare(`${b.data} ${b.hora || ""}`))
    .map((e) => ({ data: e.data, rotulo: `${e.data.slice(8, 10)}/${e.data.slice(5, 7)}`, valor: r2(n(e.valor_unitario)) }));
}

export function resumoChecklists(lista: ChecklistResumo[]) {
  const nc = lista.filter((c) => c.naoConforme).length;
  return { total: lista.length, conformes: lista.length - nc, naoConformes: nc };
}

export function entradasPorMes(entradas: EntradaRow[], saidas: SaidaRow[]) {
  const m = new Map<string, { mes: string; entradas: number; saidas: number }>();
  const get = (d: string) => { const k = d.slice(0, 7); const x = m.get(k) || { mes: k, entradas: 0, saidas: 0 }; m.set(k, x); return x; };
  for (const e of entradas) get(e.data).entradas = r2(get(e.data).entradas + n(e.litros));
  for (const s of saidas) if (["tanque", "terceiros"].includes(origemOf(s)) && !(origemOf(s) === "terceiros" && s.comboio_fleet)) get(s.data).saidas = r2(get(s.data).saidas + n(s.litros));
  return [...m.values()].sort((a, b) => a.mes.localeCompare(b.mes));
}

/** Texto para compartilhar no WhatsApp. */
export function resumoTexto(p: { ini: string; fim: string; porOrigem: Record<string, number>; entradas: ReturnType<typeof resumoEntradas>; saldo: number | null }) {
  const f = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const d = (s: string) => s.split("-").reverse().join("/");
  const linhas = [`⛽ *Combustível ${currentCompanyShort()}* — ${d(p.ini)} a ${d(p.fim)}`];
  linhas.push(`Entradas: ${f(p.entradas.litros)} L${p.entradas.valorTotal ? ` (R$ ${f(p.entradas.valorTotal)})` : ""}`);
  for (const o of ORIGENS) if (p.porOrigem[o]) linhas.push(`Saída ${ORIGEM_LABEL[o]}: ${f(p.porOrigem[o])} L`);
  if (p.saldo != null) linhas.push(`Saldo do tanque: ${f(p.saldo)} L`);
  return linhas.join("\n");
}
