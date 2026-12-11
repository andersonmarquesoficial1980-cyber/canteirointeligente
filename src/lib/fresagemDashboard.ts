/**
 * Agregações do Dashboard de Fresagem (WF Dashboards → Obras).
 * - Produção (área, volume, espessura) vem do diário da fresadora (operador); o RDO aparece ao lado para comparar.
 * - Diesel: WF Abastecimento e litros lançados no diário ficam SEPARADOS, nunca somados (Anderson, 11/12/2026).
 * - Horas: horímetro final − inicial do diário (só conta diferença entre 0 e 24 h).
 */
import {
  areaFrente,
  areaTrecho,
  conferirFresagem,
  espessuraCm,
  normFrota,
  numeroOgs,
  resumoConferencia,
  semAcento,
} from "./fresagemConferencia";
import type { AbastecimentoFresadora, DadosFresagem, DiarioFresadoraCompleto } from "./fresagemDados";

const r2 = (n: number) => Math.round(n * 100) / 100;
const SEM_OGS = "Sem OGS";

export type FiltroFresagem = { frota?: string | null; ogs?: string | null };

/** Filtra por fresadora e OGS. Com OGS, o diesel entra só nos dias em que a fresadora teve diário nessa OGS. */
export function filtrarFresagem(d: DadosFresagem, f: FiltroFresagem): DadosFresagem {
  const fr = normFrota(f.frota);
  const og = numeroOgs(f.ogs);
  const okOgs = (o: string | null) => !og || numeroOgs(o) === og;
  const diarios = d.diarios.filter((x) => (!fr || normFrota(x.frota) === fr) && okOgs(x.ogs));
  const rdos = d.rdos.filter((r) => (!fr || r.frotas.some((x) => normFrota(x) === fr)) && okOgs(r.ogs));
  const diasNaOgs = new Set(diarios.map((x) => `${x.data}|${normFrota(x.frota)}`));
  const abastecimentos = d.abastecimentos.filter((a) =>
    (!fr || normFrota(a.frota) === fr) && (!og || diasNaOgs.has(`${a.data}|${normFrota(a.frota)}`)));
  return { rdos, diarios, abastecimentos };
}

/** Horas do horímetro no diário. null se faltar leitura ou se a diferença for ≤ 0 ou > 24 h. */
export function horasDoDiario(d: Pick<DiarioFresadoraCompleto, "horimetroInicial" | "horimetroFinal">): number | null {
  if (d.horimetroInicial == null || d.horimetroFinal == null) return null;
  const h = d.horimetroFinal - d.horimetroInicial;
  return h > 0 && h <= 24 ? r2(h) : null;
}

type Acum = { area: number; areaComEsp: number; areaXesp: number };
const novoAcum = (): Acum => ({ area: 0, areaComEsp: 0, areaXesp: 0 });
function somarFrentes(acc: Acum, d: DiarioFresadoraCompleto) {
  for (const f of d.frentes) {
    const a = areaFrente(f);
    if (a <= 0) continue;
    acc.area += a;
    const e = espessuraCm(f.espessura);
    if (e) { acc.areaComEsp += a; acc.areaXesp += a * e; }
  }
}
const volumeDe = (a: Acum) => r2(a.areaXesp / 100);
/** Espessura média ponderada pela área (cm); null sem espessura informada. */
const espMediaDe = (a: Acum) => (a.areaComEsp > 0 ? r2(a.areaXesp / a.areaComEsp) : null);
const areaDiario = (d: DiarioFresadoraCompleto) => d.frentes.reduce((s, f) => s + areaFrente(f), 0);

export function resumoFresagem(d: DadosFresagem) {
  const acc = novoAcum();
  let frentes = 0, finas = 0, semEsp = 0;
  let horas = 0, areaProd = 0, horasProd = 0, trabalhando = 0, trabalhandoSemHorimetro = 0;
  let bitsQtd = 0, bitsTrocas = 0, bitsNovos = 0, bitsMeiaVida = 0, dieselDiario = 0, diariosComDiesel = 0;
  for (const x of d.diarios) {
    somarFrentes(acc, x);
    for (const f of x.frentes) {
      if (areaFrente(f) <= 0) continue;
      frentes++;
      const e = espessuraCm(f.espessura);
      if (!e) semEsp++;
      else if (e < 1) finas++;
    }
    const h = horasDoDiario(x);
    if (h != null) horas += h;
    const a = areaDiario(x);
    if (h != null && a > 0) { areaProd += a; horasProd += h; }
    if (semAcento(x.situacao) === "trabalhando") {
      trabalhando++;
      if (h == null) trabalhandoSemHorimetro++;
    }
    for (const b of x.bits) {
      bitsTrocas++;
      bitsQtd += b.quantidade;
      if (semAcento(b.estado) === "novo") bitsNovos += b.quantidade;
      else if (semAcento(b.estado).startsWith("meia")) bitsMeiaVida += b.quantidade;
    }
    if ((x.litrosDiario ?? 0) > 0) { dieselDiario += x.litrosDiario as number; diariosComDiesel++; }
  }
  const rdo = novoAcum();
  for (const r of d.rdos) for (const t of r.trechos) {
    const a = areaTrecho(t);
    rdo.area += a;
    const e = espessuraCm(t.espessura);
    if (e) { rdo.areaComEsp += a; rdo.areaXesp += a * e; }
  }
  const conf = resumoConferencia(conferirFresagem(d.rdos, d.diarios).linhas);
  return {
    area: r2(acc.area),
    volume: volumeDe(acc),
    espMedia: espMediaDe(acc),
    frentes,
    frentesAbaixoDe1: finas,
    frentesSemEspessura: semEsp,
    areaRdo: r2(rdo.area),
    volumeRdo: volumeDe(rdo),
    horas: r2(horas),
    produtividade: horasProd > 0 ? r2(areaProd / horasProd) : null,
    diasTrabalhando: trabalhando,
    trabalhandoSemHorimetro,
    bitsQtd,
    bitsTrocas,
    bitsNovos,
    bitsMeiaVida,
    bitsPorMilM2: acc.area > 0 ? r2((bitsQtd / acc.area) * 1000) : null,
    dieselWf: r2(d.abastecimentos.reduce((s, a) => s + a.litros, 0)),
    abastecimentosWf: d.abastecimentos.length,
    dieselDiario: r2(dieselDiario),
    diariosComDiesel,
    conferencia: conf,
  };
}

export type LinhaFresadora = {
  frota: string;
  trabalhando: number;
  disposicao: number;
  manutencao: number;
  folga: number;
  cancelou: number;
  outros: number;
  horas: number;
  area: number;
  volume: number;
  espMedia: number | null;
  produtividade: number | null;
  bitsQtd: number;
  bitsTrocas: number;
  dieselWf: number;
  dieselDiario: number;
};

export function porFresadora(d: DadosFresagem): LinhaFresadora[] {
  type G = LinhaFresadora & { acc: Acum; areaProd: number; horasProd: number };
  const mapa = new Map<string, G>();
  const pegar = (frota: string): G => {
    const k = normFrota(frota) || "?";
    let g = mapa.get(k);
    if (!g) {
      g = { frota: k, trabalhando: 0, disposicao: 0, manutencao: 0, folga: 0, cancelou: 0, outros: 0, horas: 0, area: 0, volume: 0,
        espMedia: null, produtividade: null, bitsQtd: 0, bitsTrocas: 0, dieselWf: 0, dieselDiario: 0, acc: novoAcum(), areaProd: 0, horasProd: 0 };
      mapa.set(k, g);
    }
    return g;
  };
  for (const x of d.diarios) {
    const g = pegar(x.frota);
    const s = semAcento(x.situacao);
    if (s === "trabalhando") g.trabalhando++;
    else if (s === "disposicao") g.disposicao++;
    else if (s === "manutencao") g.manutencao++;
    else if (s === "folga") g.folga++;
    else if (s === "cancelou") g.cancelou++;
    else g.outros++;
    somarFrentes(g.acc, x);
    const h = horasDoDiario(x);
    if (h != null) g.horas += h;
    const a = areaDiario(x);
    if (h != null && a > 0) { g.areaProd += a; g.horasProd += h; }
    for (const b of x.bits) { g.bitsTrocas++; g.bitsQtd += b.quantidade; }
    if ((x.litrosDiario ?? 0) > 0) g.dieselDiario += x.litrosDiario as number;
  }
  for (const a of d.abastecimentos) pegar(a.frota).dieselWf += a.litros;
  return [...mapa.values()]
    .map(({ acc, areaProd, horasProd, ...g }) => ({
      ...g,
      horas: r2(g.horas),
      area: r2(acc.area),
      volume: volumeDe(acc),
      espMedia: espMediaDe(acc),
      produtividade: horasProd > 0 ? r2(areaProd / horasProd) : null,
      dieselWf: r2(g.dieselWf),
      dieselDiario: r2(g.dieselDiario),
    }))
    .sort((a, b) => b.area - a.area || a.frota.localeCompare(b.frota, "pt-BR", { numeric: true }));
}

export type LinhaObra = {
  ogs: string;
  dias: number;
  fresadoras: string[];
  area: number;
  volume: number;
  espMedia: number | null;
  areaRdo: number;
  volumeRdo: number;
};

export function porObra(d: DadosFresagem): LinhaObra[] {
  type G = { dias: Set<string>; frotas: Set<string>; acc: Acum; rdo: Acum };
  const mapa = new Map<string, G>();
  const pegar = (o: string | null) => {
    const k = numeroOgs(o) || SEM_OGS;
    let g = mapa.get(k);
    if (!g) { g = { dias: new Set(), frotas: new Set(), acc: novoAcum(), rdo: novoAcum() }; mapa.set(k, g); }
    return g;
  };
  for (const x of d.diarios) {
    if (areaDiario(x) <= 0) continue;
    const g = pegar(x.ogs);
    g.dias.add(x.data);
    g.frotas.add(normFrota(x.frota));
    somarFrentes(g.acc, x);
  }
  for (const r of d.rdos) {
    const g = pegar(r.ogs);
    for (const t of r.trechos) {
      const a = areaTrecho(t);
      g.rdo.area += a;
      const e = espessuraCm(t.espessura);
      if (e) { g.rdo.areaComEsp += a; g.rdo.areaXesp += a * e; }
    }
  }
  return [...mapa.entries()]
    .map(([ogs, g]) => ({
      ogs,
      dias: g.dias.size,
      fresadoras: [...g.frotas].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })),
      area: r2(g.acc.area),
      volume: volumeDe(g.acc),
      espMedia: espMediaDe(g.acc),
      areaRdo: r2(g.rdo.area),
      volumeRdo: volumeDe(g.rdo),
    }))
    .sort((a, b) => b.area - a.area || b.areaRdo - a.areaRdo || a.ogs.localeCompare(b.ogs));
}

export type LinhaEspessura = { esp: number | null; frentes: number; area: number; volume: number; areaRdo: number };

/** m² por espessura no diário, com a área do RDO na mesma espessura ao lado. esp null = sem espessura (vazia ou 0). */
export function porEspessura(d: DadosFresagem): LinhaEspessura[] {
  const mapa = new Map<string, { esp: number | null; frentes: number; area: number; volume: number; areaRdo: number }>();
  const pegar = (e: number | null) => {
    const v = e ? e : null;
    const k = v == null ? "sem" : v.toFixed(2);
    let g = mapa.get(k);
    if (!g) { g = { esp: v, frentes: 0, area: 0, volume: 0, areaRdo: 0 }; mapa.set(k, g); }
    return g;
  };
  for (const x of d.diarios) for (const f of x.frentes) {
    const a = areaFrente(f);
    if (a <= 0) continue;
    const e = espessuraCm(f.espessura);
    const g = pegar(e);
    g.frentes++;
    g.area += a;
    if (e) g.volume += (a * e) / 100;
  }
  for (const r of d.rdos) for (const t of r.trechos) {
    const a = areaTrecho(t);
    if (a > 0) pegar(espessuraCm(t.espessura)).areaRdo += a;
  }
  return [...mapa.values()]
    .map((g) => ({ ...g, area: r2(g.area), volume: r2(g.volume), areaRdo: r2(g.areaRdo) }))
    .sort((a, b) => (a.esp == null ? 1 : b.esp == null ? -1 : a.esp - b.esp));
}

export type LinhaBit = {
  diarioId: string; data: string; frota: string; ogs: string | null;
  quantidade: number; estado: string | null; marca: string | null; horimetro: string | null;
};

export function trocasDeBits(d: DadosFresagem): LinhaBit[] {
  return d.diarios
    .flatMap((x) => x.bits.map((b) => ({
      diarioId: x.diarioId, data: x.data, frota: normFrota(x.frota), ogs: x.ogs,
      quantidade: b.quantidade, estado: b.estado, marca: b.marca, horimetro: b.horimetro,
    })))
    .sort((a, b) => b.data.localeCompare(a.data) || a.frota.localeCompare(b.frota));
}

export type LinhaDiesel = { data: string; frota: string; litrosWf: number; abastecimentos: number; litrosDiario: number };

/** Diesel por dia e fresadora: WF Abastecimento e diário lado a lado (sem somar). */
export function dieselPorDia(d: DadosFresagem): LinhaDiesel[] {
  const mapa = new Map<string, LinhaDiesel>();
  const pegar = (data: string, frota: string) => {
    const k = `${data}|${normFrota(frota)}`;
    let g = mapa.get(k);
    if (!g) { g = { data, frota: normFrota(frota), litrosWf: 0, abastecimentos: 0, litrosDiario: 0 }; mapa.set(k, g); }
    return g;
  };
  for (const a of d.abastecimentos as AbastecimentoFresadora[]) {
    const g = pegar(a.data, a.frota);
    g.litrosWf += a.litros;
    g.abastecimentos++;
  }
  for (const x of d.diarios) if ((x.litrosDiario ?? 0) > 0) pegar(x.data, x.frota).litrosDiario += x.litrosDiario as number;
  return [...mapa.values()]
    .filter((g) => g.litrosWf > 0 || g.litrosDiario > 0)
    .map((g) => ({ ...g, litrosWf: r2(g.litrosWf), litrosDiario: r2(g.litrosDiario) }))
    .sort((a, b) => b.data.localeCompare(a.data) || a.frota.localeCompare(b.frota));
}

/** Área fresada por dia, separada por fresadora (para o gráfico de barras empilhadas). */
export function serieDiaria(d: DadosFresagem): { dados: Array<Record<string, string | number>>; frotas: string[] } {
  const porDia = new Map<string, Record<string, number>>();
  const frotas = new Set<string>();
  for (const x of d.diarios) {
    const a = areaDiario(x);
    if (a <= 0) continue;
    const f = normFrota(x.frota);
    frotas.add(f);
    const dia = porDia.get(x.data) ?? {};
    dia[f] = r2((dia[f] ?? 0) + a);
    porDia.set(x.data, dia);
  }
  return {
    dados: [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([data, v]) => ({ data, ...v })),
    frotas: [...frotas].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })),
  };
}
