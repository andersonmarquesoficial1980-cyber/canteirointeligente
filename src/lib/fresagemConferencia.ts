/**
 * Conferência de fresagem: área fresada no RDO (apontador) × área das frentes no Diário da fresadora (operador).
 *
 * Regras (Anderson, 10 e 11/12/2026):
 * - Cruzamento pela DATA e FROTA exatas. Não aproxima datas (obra noturna com diário em outra data
 *   aparece como "Sem diário" e o diário aparece em "Diários sem RDO").
 * - Qualquer diferença de ÁREA, ESPESSURA ou VOLUME é divergência (só "Igual" quando tudo bate no centésimo).
 * - Espessura é em centímetros. Abaixo de 1 cm só em microfresagem: vira aviso para conferir.
 * - Entram RDOs enviados e validados (rascunho fica fora); o status aparece na linha.
 *
 * Quando um RDO lista 2 fresadoras, ou a mesma fresadora aparece em 2 RDOs no mesmo dia, a comparação
 * é feita pelo conjunto (soma dos RDOs × soma dos diários), porque o RDO não separa a área por máquina.
 */

export type TrechoRdo = {
  comprimento: number | null;
  largura: number | null;
  espessura: number | null; // cm
  area: number | null;
  estacaInicial?: string | null;
  estacaFinal?: string | null;
};

export type RdoFresagem = {
  rdoId: string;
  data: string; // yyyy-mm-dd
  turno: string | null;
  ogs: string | null;
  status: string | null;
  apontador: string | null;
  equipe: string | null;
  /** Encarregado do RDO (usado para dar nome à equipe quando o campo equipe está vazio). */
  encarregado?: string | null;
  /** Local do RDO (ex.: "RODOVIA SP-264") e cliente da OGS: título e leitura executiva do Dashboard de Fresagem. */
  local?: string | null;
  cliente?: string | null;
  trechos: TrechoRdo[];
  frotas: string[]; // fresadoras listadas nos equipamentos do RDO
};

export type FrenteDiario = {
  comprimento: number | null;
  largura: number | null;
  espessura: number | null; // cm
  m2: number | null;
};

export type DiarioFresadora = {
  diarioId: string;
  data: string; // yyyy-mm-dd
  frota: string;
  ogs: string | null;
  periodo: string | null;
  situacao: string | null; // work_status do diário (Trabalhando, Disposição, Folga...)
  operador: string | null;
  operadorSolo: string | null;
  /** Cliente e local do diário (título e leitura executiva do Dashboard de Fresagem). */
  cliente?: string | null;
  local?: string | null;
  frentes: FrenteDiario[];
};

export type SituacaoConferencia = "igual" | "divergente" | "sem_diario" | "diario_sem_area" | "sem_fresadora";
export type MotivoDivergencia = "área" | "espessura" | "volume";

export const SITUACAO_LABEL: Record<SituacaoConferencia, string> = {
  igual: "Igual",
  divergente: "Divergente",
  sem_diario: "Sem diário",
  diario_sem_area: "Diário sem área",
  sem_fresadora: "RDO sem fresadora",
};

export type LinhaConferencia = {
  chave: string;
  data: string;
  rdos: RdoFresagem[];
  frotas: string[];
  diarios: DiarioFresadora[];
  areaRdo: number;
  areaDiario: number | null;
  /** Diário − RDO (m²). null quando não há área de diário para comparar. */
  diferenca: number | null;
  volumeRdo: number;
  volumeDiario: number | null;
  /** Diário − RDO (m³). null quando não há área de diário para comparar. */
  difVolume: number | null;
  /** Espessuras distintas lançadas (cm), em ordem crescente. */
  espRdo: number[];
  espDiario: number[];
  /** O que diverge (vazio quando Igual ou quando não dá para comparar). */
  motivos: MotivoDivergencia[];
  situacao: SituacaoConferencia;
  alertas: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const fmtCm = (n: number) => String(n).replace(".", ",");

/** Frota comparável: maiúscula, só letras e números ("fa-20" → "FA20"). */
export function normFrota(f: string | null | undefined): string {
  return (f || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Número da OGS para comparar ("2539 - CCR" → "2539"). */
export function numeroOgs(o: string | null | undefined): string {
  return ((o || "").match(/\d+/) || [""])[0];
}

export function semAcento(s: string | null | undefined): string {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

export function estaTrabalhando(situacao: string | null | undefined): boolean {
  return semAcento(situacao) === "trabalhando";
}

/** Espessura informada em cm (null = não informada). */
export function espessuraCm(v: unknown): number | null {
  const n = num(v);
  return n === null ? null : Math.abs(n);
}

/** Área do trecho do RDO: a gravada; se vazia, comprimento × largura (mesmo arredondamento do RdoForm). */
export function areaTrecho(t: TrechoRdo): number {
  const a = num(t.area);
  if (a !== null) return Math.abs(a);
  const c = num(t.comprimento);
  const l = num(t.largura);
  return c !== null && l !== null ? Math.abs(r2(c * l)) : 0;
}

/** Área da frente do diário com o mesmo arredondamento do RDO (comprimento × largura, 2 casas). */
export function areaFrente(f: FrenteDiario): number {
  const c = num(f.comprimento);
  const l = num(f.largura);
  if (c !== null && l !== null) return Math.abs(r2(c * l));
  const m = num(f.m2);
  return m !== null ? Math.abs(r2(m)) : 0;
}

/** m³ = área × espessura (cm) ÷ 100. null quando a espessura não foi informada. */
export function volumeTrecho(t: TrechoRdo): number | null {
  const e = espessuraCm(t.espessura);
  return e === null ? null : r2((areaTrecho(t) * e) / 100);
}
export function volumeFrente(f: FrenteDiario): number | null {
  const e = espessuraCm(f.espessura);
  return e === null ? null : r2((areaFrente(f) * e) / 100);
}

type Peca = { area: number; esp: number | null };
const pecasDeRdos = (rdos: RdoFresagem[]): Peca[] =>
  rdos.flatMap((r) => r.trechos.map((t) => ({ area: areaTrecho(t), esp: espessuraCm(t.espessura) })));
const pecasDeDiarios = (diarios: DiarioFresadora[]): Peca[] =>
  diarios.flatMap((d) => d.frentes.map((f) => ({ area: areaFrente(f), esp: espessuraCm(f.espessura) })));

/** Soma do volume sem arredondar peça a peça (evita diferença falsa quando o trecho foi dividido em frentes). */
function volumeDe(pecas: Peca[]): number {
  return r2(pecas.reduce((s, p) => s + (p.esp === null ? 0 : (p.area * p.esp) / 100), 0));
}
/** m² por espessura (chave em cm com 2 casas; "sem" = sem espessura). Ignora peças sem área. */
function mapaEspessura(pecas: Peca[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of pecas) {
    if (p.area <= 0) continue;
    const k = p.esp === null ? "sem" : p.esp.toFixed(2);
    m.set(k, (m.get(k) ?? 0) + p.area);
  }
  return m;
}
function espessurasDe(pecas: Peca[]): number[] {
  return [...new Set(pecas.filter((p) => p.area > 0 && p.esp !== null).map((p) => p.esp as number))].sort((a, b) => a - b);
}

export function areaDoRdo(r: RdoFresagem): number {
  return r2(r.trechos.reduce((s, t) => s + areaTrecho(t), 0));
}
export function volumeDoRdo(r: RdoFresagem): number {
  return volumeDe(pecasDeRdos([r]));
}

/** null quando o diário não tem nenhuma frente lançada. */
export function areaDoDiario(d: DiarioFresadora): number | null {
  if (!d.frentes.length) return null;
  return r2(d.frentes.reduce((s, f) => s + areaFrente(f), 0));
}
export function volumeDoDiario(d: DiarioFresadora): number | null {
  if (!d.frentes.length) return null;
  return volumeDe(pecasDeDiarios([d]));
}
export function espessurasDoDiario(d: DiarioFresadora): number[] {
  return espessurasDe(pecasDeDiarios([d]));
}

/** Aviso de espessura fora do padrão (sem espessura, zero, ou abaixo de 1 cm). */
export function avisoEspessura(esp: number | null, area: number): string | null {
  if (area <= 0) return null;
  if (esp === null || esp === 0) return "frente sem espessura";
  if (esp < 1) return `espessura ${fmtCm(esp)} cm (abaixo de 1 cm só em microfresagem)`;
  return null;
}

function comparar(pR: Peca[], pD: Peca[], difArea: number, difVol: number): MotivoDivergencia[] {
  const motivos: MotivoDivergencia[] = [];
  const areaDif = Math.abs(difArea) >= 0.005;
  if (areaDif) motivos.push("área");
  const mR = mapaEspessura(pR);
  const mD = mapaEspessura(pD);
  let espDif = [...mR.keys()].sort().join("|") !== [...mD.keys()].sort().join("|");
  if (!espDif && !areaDif) {
    for (const [k, v] of mR) if (Math.abs(v - (mD.get(k) ?? 0)) >= 0.005) { espDif = true; break; }
  }
  if (espDif) motivos.push("espessura");
  if (Math.abs(difVol) >= 0.005) motivos.push("volume");
  return motivos;
}

export function conferirFresagem(
  rdos: RdoFresagem[],
  diarios: DiarioFresadora[],
): { linhas: LinhaConferencia[]; diariosSemRdo: DiarioFresadora[] } {
  const diariosPorChave = new Map<string, DiarioFresadora[]>();
  for (const d of diarios) {
    const k = `${d.data}|${normFrota(d.frota)}`;
    const lista = diariosPorChave.get(k);
    if (lista) lista.push(d);
    else diariosPorChave.set(k, [d]);
  }

  const usados = new Set<string>();
  const linhas: LinhaConferencia[] = [];

  const rdosPorData = new Map<string, RdoFresagem[]>();
  for (const r of rdos) {
    const lista = rdosPorData.get(r.data);
    if (lista) lista.push(r);
    else rdosPorData.set(r.data, [r]);
  }

  for (const [data, lista] of rdosPorData) {
    // Agrupa RDOs que compartilham fresadora no mesmo dia (componentes conectados RDO ↔ frota)
    const pai = new Map<string, string>();
    const add = (x: string) => { if (!pai.has(x)) pai.set(x, x); };
    const find = (x: string): string => {
      let raiz = x;
      while (pai.get(raiz) !== raiz) raiz = pai.get(raiz)!;
      while (pai.get(x) !== raiz) { const prox = pai.get(x)!; pai.set(x, raiz); x = prox; }
      return raiz;
    };
    const unir = (a: string, b: string) => {
      add(a); add(b);
      const ra = find(a), rb = find(b);
      if (ra !== rb) pai.set(ra, rb);
    };

    for (const r of lista) {
      add(`r:${r.rdoId}`);
      for (const f of r.frotas) {
        const nf = normFrota(f);
        if (nf) unir(`r:${r.rdoId}`, `f:${nf}`);
      }
    }

    const grupos = new Map<string, { rdos: RdoFresagem[]; frotas: Set<string> }>();
    for (const r of lista) {
      const raiz = find(`r:${r.rdoId}`);
      const g = grupos.get(raiz) ?? { rdos: [], frotas: new Set<string>() };
      g.rdos.push(r);
      for (const f of r.frotas) { const nf = normFrota(f); if (nf) g.frotas.add(nf); }
      grupos.set(raiz, g);
    }

    for (const g of grupos.values()) {
      const frotas = [...g.frotas].sort();
      const diariosGrupo = frotas.flatMap((f) => diariosPorChave.get(`${data}|${f}`) ?? []);
      diariosGrupo.forEach((d) => usados.add(d.diarioId));

      const pR = pecasDeRdos(g.rdos);
      const pD = pecasDeDiarios(diariosGrupo);
      const areaRdo = r2(g.rdos.reduce((s, r) => s + areaDoRdo(r), 0));
      const volumeRdo = volumeDe(pR);
      const areas = diariosGrupo.map(areaDoDiario);
      const temArea = areas.some((a) => a !== null);
      const areaDiario = temArea ? r2(areas.reduce<number>((s, a) => s + (a ?? 0), 0)) : null;
      const volumeDiario = temArea ? volumeDe(pD) : null;

      let situacao: SituacaoConferencia;
      let diferenca: number | null = null;
      let difVolume: number | null = null;
      let motivos: MotivoDivergencia[] = [];
      if (!frotas.length) situacao = "sem_fresadora";
      else if (!diariosGrupo.length) situacao = "sem_diario";
      else if (areaDiario === null || volumeDiario === null) situacao = "diario_sem_area";
      else {
        diferenca = r2(areaDiario - areaRdo);
        difVolume = r2(volumeDiario - volumeRdo);
        motivos = comparar(pR, pD, diferenca, difVolume);
        situacao = motivos.length ? "divergente" : "igual";
      }

      const alertas = new Set<string>();
      if (diariosGrupo.length) {
        for (const f of frotas) {
          if (!diariosPorChave.get(`${data}|${f}`)?.length) alertas.add(`${f}: sem diário no dia`);
        }
      }
      const ogsRdo = new Set(g.rdos.map((r) => numeroOgs(r.ogs)).filter(Boolean));
      for (const d of diariosGrupo) {
        const nome = normFrota(d.frota);
        if (!estaTrabalhando(d.situacao)) alertas.add(`${nome}: diário "${d.situacao || "sem situação"}"`);
        else if (areaDoDiario(d) === null && temArea) alertas.add(`${nome}: diário sem área`);
        const od = numeroOgs(d.ogs);
        if (od && ogsRdo.size && !ogsRdo.has(od)) alertas.add(`${nome}: diário na OGS ${od}`);
      }
      for (const p of pR) { const a = avisoEspessura(p.esp, p.area); if (a) alertas.add(`RDO: ${a}`); }
      for (const d of diariosGrupo) {
        for (const f of d.frentes) {
          const a = avisoEspessura(espessuraCm(f.espessura), areaFrente(f));
          if (a) alertas.add(`${normFrota(d.frota)}: ${a}`);
        }
      }

      linhas.push({
        chave: `${data}|${g.rdos.map((r) => r.rdoId).sort().join(",")}`,
        data,
        rdos: g.rdos,
        frotas,
        diarios: diariosGrupo,
        areaRdo,
        areaDiario,
        diferenca,
        volumeRdo,
        volumeDiario,
        difVolume,
        espRdo: espessurasDe(pR),
        espDiario: espessurasDe(pD),
        motivos,
        situacao,
        alertas: [...alertas],
      });
    }
  }

  linhas.sort((a, b) =>
    b.data.localeCompare(a.data) ||
    (a.rdos[0]?.ogs || "").localeCompare(b.rdos[0]?.ogs || "") ||
    a.chave.localeCompare(b.chave));

  const diariosSemRdo = diarios
    .filter((d) => !usados.has(d.diarioId) && (estaTrabalhando(d.situacao) || (areaDoDiario(d) ?? 0) > 0))
    .sort((a, b) => b.data.localeCompare(a.data) || normFrota(a.frota).localeCompare(normFrota(b.frota)));

  return { linhas, diariosSemRdo };
}

export function resumoConferencia(linhas: LinhaConferencia[]) {
  const conta = (s: SituacaoConferencia) => linhas.filter((l) => l.situacao === s).length;
  return {
    total: linhas.length,
    igual: conta("igual"),
    divergente: conta("divergente"),
    semDiario: conta("sem_diario"),
    diarioSemArea: conta("diario_sem_area"),
    semFresadora: conta("sem_fresadora"),
    areaRdo: r2(linhas.reduce((s, l) => s + l.areaRdo, 0)),
    areaDiario: r2(linhas.reduce((s, l) => s + (l.areaDiario ?? 0), 0)),
    volumeRdo: r2(linhas.reduce((s, l) => s + l.volumeRdo, 0)),
    volumeDiario: r2(linhas.reduce((s, l) => s + (l.volumeDiario ?? 0), 0)),
  };
}
