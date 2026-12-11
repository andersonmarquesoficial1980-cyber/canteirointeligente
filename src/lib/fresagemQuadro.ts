/**
 * Quadro executivo do Dashboard de Fresagem (WF Dashboards → Obras), no modelo do controle do pessoal de frotas
 * ("FRESAGEM MOTIVA | PRODUÇÃO DAS FRESADORAS"): KPIs, área por dia e fresadora, produção por fresadora,
 * destaque de produtividade e leitura executiva.
 * - Produção (área, volume, espessura, dias) vem do RDO, como no controle de frotas (decisão do Anderson, 11/12/2026).
 *   O diário do operador entra só para comparar (KPIs) e nos Detalhes da tela.
 * - RDO com uma fresadora: a área toda é dela. RDO com 2 ou mais: divide pela área que cada operador lançou no diário
 *   do dia (mesma data e frota); se nenhum desses diários tiver área, divide em partes iguais.
 * - RDO sem fresadora nos equipamentos: a área entra no total como "Sem fresadora no RDO".
 * - Dias com fresagem = dias com área no RDO; m²/dia = área ÷ dias com fresagem da própria fresadora.
 * - Equipe = equipe do RDO ("CBUQ03 - GIVANILDO" → "Givanildo"); RDO sem equipe usa a equipe que o mesmo encarregado
 *   tem nos outros RDOs.
 */
import { areaFrente, areaTrecho, espessuraCm, normFrota, semAcento, type DiarioFresadora, type RdoFresagem } from "./fresagemConferencia";
import type { DadosFresagem } from "./fresagemDados";

/** Área de RDO sem fresadora lançada nos equipamentos. */
export const SEM_FRESADORA = "Sem fresadora no RDO";

const r2 = (n: number) => Math.round(n * 100) / 100;
const porNome = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true });

export const fmtNum = (n: number | null | undefined, dec = 2) =>
  n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const fmtPct = (n: number) => (n >= 99.95 ? "100%" : `${fmtNum(n, 1)}%`);
/** 5 → "5 cm"; 0,5 → "0,5 cm"; 0,35 → "0,35 cm". */
export const fmtEsp = (e: number) =>
  `${fmtNum(e, Number.isInteger(e) ? 0 : Number.isInteger(Math.round(e * 100) / 10) ? 1 : 2)} cm`;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const NUMERAL = ["", "uma", "duas", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"];
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const ddmmaaaa = (iso: string) => `${ddmm(iso)}/${iso.slice(0, 4)}`;

/** Rótulo do período: mês inteiro → "Outubro/2026" / "Em outubro"; senão as datas. */
export function rotuloPeriodo(ini: string, fim: string): { titulo: string; texto: string } {
  if (ini === fim) return { titulo: ddmmaaaa(ini), texto: `Em ${ddmmaaaa(ini)}` };
  const [ai, mi, di] = ini.split("-").map(Number);
  const [af, mf, df] = fim.split("-").map(Number);
  if (ai === af && mi === mf && di === 1) {
    const nome = MESES[mi - 1];
    const titulo = `${nome[0].toUpperCase()}${nome.slice(1)}/${ai}`;
    const ultimo = new Date(Date.UTC(af, mf, 0)).getUTCDate();
    if (df === ultimo) return { titulo, texto: `Em ${nome}` };
    return { titulo: `${titulo} (até ${ddmm(fim)})`, texto: `Em ${nome} (até ${ddmm(fim)})` };
  }
  return {
    titulo: `${ddmmaaaa(ini)} a ${ddmmaaaa(fim)}`,
    texto: ai === af ? `De ${ddmm(ini)} a ${ddmm(fim)}` : `De ${ddmmaaaa(ini)} a ${ddmmaaaa(fim)}`,
  };
}

const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);
/** "AEROPORTO DE GUARULHOS" → "Aeroporto de Guarulhos". */
export function nomeProprio(s: string): string {
  return s.toLowerCase().split(/\s+/).filter(Boolean)
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p[0].toUpperCase() + p.slice(1)))
    .join(" ");
}

/** "CBUQ03 - GIVANILDO" → "Givanildo"; sem equipe, o primeiro nome do encarregado. */
export function rotuloEquipe(equipe: string | null | undefined, encarregado?: string | null): string | null {
  const e = (equipe || "").trim().replace(/\s+/g, " ");
  if (e) {
    const m = e.match(/^[A-Z0-9]+\s*-\s*(.+)$/i);
    return nomeProprio(m ? m[1] : e);
  }
  const p = (encarregado || "").trim().split(/\s+/)[0];
  return p ? nomeProprio(p) : null;
}

/** "RODOVIA SP-264" → "SP-264"; "AEROPORTO DE GUARULHOS" → "Aeroporto de Guarulhos". */
export function localCurto(local: string | null | undefined): string | null {
  let s = (local || "").trim().replace(/\s+/g, " ");
  if (!s) return null;
  s = s.replace(/^ROD(OVIA|\.)?\s+/i, "");
  s = /^[A-Z]{2,3}[- ]?\d/i.test(s) ? s.toUpperCase() : nomeProprio(s);
  return s.length > 40 ? `${s.slice(0, 39)}…` : s;
}

const juntar = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);

export type FresadoraQuadro = {
  /** Frota normalizada, ou SEM_FRESADORA. */
  frota: string;
  semFresadora: boolean;
  area: number;
  volume: number;
  /** % da área total do período */
  participacao: number;
  dias: number;
  m2Dia: number | null;
  equipe: string | null;
};
export type DiaQuadro = { data: string; total: number; porFrota: Record<string, number> };
export type QuadroFresagem = {
  /** Cliente único do período (título); null se houver mais de um. */
  cliente: string | null;
  periodo: { titulo: string; texto: string };
  area: number;
  volume: number;
  dias: number;
  mediaDia: number | null;
  espMedia: number | null;
  /** Comparação: o que os operadores lançaram no diário da fresadora. */
  areaDiario: number;
  volumeDiario: number;
  /** Ordenadas pela área (maior primeiro); "Sem fresadora no RDO" sempre por último. */
  fresadoras: FresadoraQuadro[];
  serie: DiaQuadro[];
  destaque: string | null;
  leitura: { producao: string; espessuras: string | null };
};

/**
 * Monta o quadro. `d` já vem filtrado por OGS (não por fresadora: a divisão de RDO com 2 fresadoras precisa do diário
 * das duas). `frota` mostra só a parte daquela fresadora.
 * `pesos`: diários usados na divisão (padrão: d.diarios). A tela passa todos os diários do período, sem filtro de OGS,
 * para a divisão não mudar quando se filtra a obra (diário lançado em outra OGS no mesmo dia continua valendo).
 */
export function quadroFresagem(
  d: DadosFresagem, ini: string, fim: string, frota?: string | null, pesos?: DiarioFresadora[],
): QuadroFresagem {
  const so = normFrota(frota);

  // Peso da divisão: área do diário por dia e fresadora.
  const diarioDia = new Map<string, number>();
  for (const x of pesos ?? d.diarios) {
    const k = `${x.data}|${normFrota(x.frota)}`;
    for (const fr of x.frentes) {
      const a = areaFrente(fr);
      if (a > 0) diarioDia.set(k, (diarioDia.get(k) ?? 0) + a);
    }
  }
  // Comparação: o que os operadores lançaram no diário, com os mesmos filtros do quadro.
  let areaDiario = 0, diarioXesp = 0;
  for (const x of d.diarios) {
    if (so && normFrota(x.frota) !== so) continue;
    for (const fr of x.frentes) {
      const a = areaFrente(fr);
      if (a <= 0) continue;
      areaDiario += a;
      const e = espessuraCm(fr.espessura) || null;
      if (e) diarioXesp += a * e;
    }
  }

  /** Parte de cada fresadora na área do RDO (somam 1). */
  const partes = (r: RdoFresagem): [string, number][] => {
    const fs = [...new Set(r.frotas.map(normFrota).filter(Boolean))];
    if (!fs.length) return [[SEM_FRESADORA, 1]];
    if (fs.length === 1) return [[fs[0], 1]];
    const pesos = fs.map((f) => diarioDia.get(`${r.data}|${f}`) ?? 0);
    const soma = pesos.reduce((t, p) => t + p, 0);
    return fs.map((f, i) => [f, soma > 0 ? pesos[i] / soma : 1 / fs.length]);
  };

  // Equipe do RDO; RDO sem equipe herda a equipe que o mesmo encarregado tem em outro RDO.
  const equipeDoEncarregado = new Map<string, Map<string, number>>();
  for (const r of d.rdos) {
    const enc = semAcento(r.encarregado);
    const rot = r.equipe ? rotuloEquipe(r.equipe) : null;
    if (!enc || !rot) continue;
    const m = equipeDoEncarregado.get(enc) ?? new Map<string, number>();
    m.set(rot, (m.get(rot) ?? 0) + 1);
    equipeDoEncarregado.set(enc, m);
  }
  const maisFrequente = (m: Map<string, number> | undefined) =>
    m ? [...m.entries()].sort((a, b) => b[1] - a[1] || porNome(a[0], b[0]))[0]?.[0] ?? null : null;
  const equipeDoRdo = (r: RdoFresagem) => (r.equipe
    ? rotuloEquipe(r.equipe)
    : maisFrequente(equipeDoEncarregado.get(semAcento(r.encarregado))) ?? rotuloEquipe(null, r.encarregado));

  type G = { area: number; areaXesp: number; dias: Set<string>; equipes: Map<string, number> };
  const porFrota = new Map<string, G>();
  const porDia = new Map<string, Record<string, number>>();
  const porEsp = new Map<string, { esp: number | null; area: number; locais: Map<string, number> }>();
  const clientes = new Set<string>();
  let area = 0, areaComEsp = 0, areaXesp = 0;

  for (const r of d.rdos) {
    const ps = partes(r).filter(([f, p]) => p > 0 && (!so || f === so));
    if (!ps.length) continue;
    const loc = localCurto(r.local);
    const comArea = new Set<string>();
    for (const t of r.trechos) {
      const aT = areaTrecho(t);
      if (aT <= 0) continue;
      const e = espessuraCm(t.espessura) || null;
      for (const [f, p] of ps) {
        const a = aT * p;
        comArea.add(f);
        let g = porFrota.get(f);
        if (!g) { g = { area: 0, areaXesp: 0, dias: new Set(), equipes: new Map() }; porFrota.set(f, g); }
        g.area += a;
        g.dias.add(r.data);
        area += a;
        if (e) { g.areaXesp += a * e; areaComEsp += a; areaXesp += a * e; }
        const dia = porDia.get(r.data) ?? {};
        dia[f] = (dia[f] ?? 0) + a;
        porDia.set(r.data, dia);
        const k = e == null ? "sem" : e.toFixed(2);
        let pe = porEsp.get(k);
        if (!pe) { pe = { esp: e, area: 0, locais: new Map() }; porEsp.set(k, pe); }
        pe.area += a;
        if (loc) pe.locais.set(loc, (pe.locais.get(loc) ?? 0) + a);
      }
    }
    if (!comArea.size) continue;
    clientes.add((r.cliente || "").trim().replace(/\s+/g, " ").toUpperCase() || "?");
    const eq = equipeDoRdo(r);
    if (eq) for (const f of comArea) { const m = porFrota.get(f)!.equipes; m.set(eq, (m.get(eq) ?? 0) + 1); }
  }

  /** A equipe com mais RDOs; a segunda entra se tiver pelo menos metade dos RDOs da primeira. */
  const equipeDe = (m: Map<string, number>) => {
    const ord = [...m.entries()].sort((a, b) => b[1] - a[1] || porNome(a[0], b[0]));
    return ord.length ? ord.filter(([, n], i) => i === 0 || (i === 1 && n * 2 >= ord[0][1])).map(([nome]) => nome).join(" / ") : null;
  };

  const fresadoras: FresadoraQuadro[] = [...porFrota.entries()]
    .map(([f, g]) => ({
      frota: f,
      semFresadora: f === SEM_FRESADORA,
      area: r2(g.area),
      volume: r2(g.areaXesp / 100),
      participacao: area > 0 ? r2((g.area / area) * 100) : 0,
      dias: g.dias.size,
      m2Dia: g.dias.size ? r2(g.area / g.dias.size) : null,
      equipe: equipeDe(g.equipes),
    }))
    .sort((a, b) => Number(a.semFresadora) - Number(b.semFresadora) || b.area - a.area || porNome(a.frota, b.frota));

  const serie: DiaQuadro[] = [...porDia.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([data, v]) => {
      const pf: Record<string, number> = {};
      let total = 0;
      for (const [f, a] of Object.entries(v)) { pf[f] = r2(a); total += a; }
      return { data, total: r2(total), porFrota: pf };
    });

  const reais = fresadoras.filter((f) => !f.semFresadora);
  let destaque: string | null = null;
  const rank = reais.filter((f) => f.area > 0 && f.dias > 0)
    .map((f) => ({ frota: f.frota, dia: porFrota.get(f.frota)!.area / f.dias }))
    .sort((a, b) => b.dia - a.dia || porNome(a.frota, b.frota));
  if (rank.length >= 2) {
    const pct = Math.round((rank[0].dia / rank[1].dia - 1) * 100);
    destaque = pct > 0
      ? `${rank[0].frota}: produtividade diária ${pct}% superior à ${rank[1].frota}`
      : `${rank[0].frota} e ${rank[1].frota}: mesma produtividade diária`;
  }

  const periodo = rotuloPeriodo(ini, fim);
  const n = reais.length;
  const lista = fresadoras.map((f) => `${f.frota}: ${fmtNum(f.area)} m² (${fmtPct(f.participacao)} do total)`).join(" | ");
  const producao = !fresadoras.length
    ? `${periodo.texto}, nenhuma área de fresagem foi lançada nos RDOs${so ? ` da ${so}` : ""}.`
    : n === fresadoras.length && n === 1
      ? `${periodo.texto}, a ${fresadoras[0].frota} produziu ${fmtNum(area)} m².`
      : n === fresadoras.length
        ? `${periodo.texto}, as ${NUMERAL[n] || n} fresadoras produziram juntas ${fmtNum(area)} m². ${lista}.`
        : `${periodo.texto}, foram fresados ${fmtNum(area)} m². ${lista}.`;

  let espessuras: string | null = null;
  const esps = [...porEsp.values()].sort((a, b) => b.area - a.area || (a.esp ?? 99) - (b.esp ?? 99));
  if (esps.length && area > 0) {
    const mostrar = esps.length > 5 ? esps.slice(0, 4) : esps;
    const partesTxt = mostrar.map((g, i) => {
      const nome = g.esp == null ? "sem espessura" : fmtEsp(g.esp);
      const pct = fmtPct((g.area / area) * 100);
      if (i === 0) return `${nome} em ${pct} da área`;
      const locais = [...g.locais.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
      if (!locais.length) return `${nome} em ${pct}`;
      const lst = locais.slice(0, 3).sort(porNome);
      return `${nome} em ${pct} (${juntar(lst)}${locais.length > 3 ? " e outros" : ""})`;
    });
    if (esps.length > 5) {
      const resto = esps.slice(4).reduce((t, g) => t + g.area, 0);
      partesTxt.push(`outras espessuras em ${fmtPct((resto / area) * 100)}`);
    }
    espessuras = `${esps.length > 1 ? "Espessuras" : "Espessura"}: ${partesTxt.join("; ")}.`;
  }

  const dias = porDia.size;
  return {
    cliente: clientes.size === 1 && !clientes.has("?") ? [...clientes][0] : null,
    periodo,
    area: r2(area),
    volume: r2(areaXesp / 100),
    dias,
    mediaDia: dias ? r2(area / dias) : null,
    espMedia: areaComEsp > 0 ? r2(areaXesp / areaComEsp) : null,
    areaDiario: r2(areaDiario),
    volumeDiario: r2(diarioXesp / 100),
    fresadoras,
    serie,
    destaque,
    leitura: { producao, espessuras },
  };
}
