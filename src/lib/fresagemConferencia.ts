/**
 * Conferência de fresagem: área fresada no RDO (apontador) × área das frentes no Diário da fresadora (operador).
 *
 * Regras (Anderson, 10/12/2026):
 * - Cruzamento pela DATA e FROTA exatas. Não aproxima datas (obra noturna com diário em outra data
 *   aparece como "Sem diário" e o diário aparece em "Diários sem RDO").
 * - Qualquer diferença de área é divergência (só "Igual" quando bate no centésimo de m²).
 * - Entram RDOs enviados e validados (rascunho fica fora); o status aparece na linha.
 *
 * Quando um RDO lista 2 fresadoras, ou a mesma fresadora aparece em 2 RDOs no mesmo dia, a comparação
 * é feita pelo conjunto (soma dos RDOs × soma dos diários), porque o RDO não separa a área por máquina.
 */

export type TrechoRdo = {
  comprimento: number | null;
  largura: number | null;
  espessura: number | null;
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
  trechos: TrechoRdo[];
  frotas: string[]; // fresadoras listadas nos equipamentos do RDO
};

export type FrenteDiario = {
  comprimento: number | null;
  largura: number | null;
  espessura: number | null;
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
  frentes: FrenteDiario[];
};

export type SituacaoConferencia = "igual" | "divergente" | "sem_diario" | "diario_sem_area" | "sem_fresadora";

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
  situacao: SituacaoConferencia;
  alertas: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Frota comparável: maiúscula, só letras e números ("fa-20" → "FA20"). */
export function normFrota(f: string | null | undefined): string {
  return (f || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Número da OGS para comparar ("2539 - CCR" → "2539"). */
function numeroOgs(o: string | null | undefined): string {
  return ((o || "").match(/\d+/) || [""])[0];
}

function semAcento(s: string | null | undefined): string {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

export function estaTrabalhando(situacao: string | null | undefined): boolean {
  return semAcento(situacao) === "trabalhando";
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

export function areaDoRdo(r: RdoFresagem): number {
  return r2(r.trechos.reduce((s, t) => s + areaTrecho(t), 0));
}

/** null quando o diário não tem nenhuma frente lançada. */
export function areaDoDiario(d: DiarioFresadora): number | null {
  if (!d.frentes.length) return null;
  return r2(d.frentes.reduce((s, f) => s + areaFrente(f), 0));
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

      const areaRdo = r2(g.rdos.reduce((s, r) => s + areaDoRdo(r), 0));
      const areas = diariosGrupo.map(areaDoDiario);
      const temArea = areas.some((a) => a !== null);
      const areaDiario = temArea ? r2(areas.reduce<number>((s, a) => s + (a ?? 0), 0)) : null;

      let situacao: SituacaoConferencia;
      let diferenca: number | null = null;
      if (!frotas.length) situacao = "sem_fresadora";
      else if (!diariosGrupo.length) situacao = "sem_diario";
      else if (areaDiario === null) situacao = "diario_sem_area";
      else {
        diferenca = r2(areaDiario - areaRdo);
        situacao = Math.abs(diferenca) < 0.005 ? "igual" : "divergente";
      }

      const alertas: string[] = [];
      if (diariosGrupo.length) {
        for (const f of frotas) {
          if (!diariosPorChave.get(`${data}|${f}`)?.length) alertas.push(`${f}: sem diário no dia`);
        }
      }
      const ogsRdo = new Set(g.rdos.map((r) => numeroOgs(r.ogs)).filter(Boolean));
      for (const d of diariosGrupo) {
        const nome = normFrota(d.frota);
        if (!estaTrabalhando(d.situacao)) alertas.push(`${nome}: diário "${d.situacao || "sem situação"}"`);
        else if (areaDoDiario(d) === null && temArea) alertas.push(`${nome}: diário sem área`);
        const od = numeroOgs(d.ogs);
        if (od && ogsRdo.size && !ogsRdo.has(od)) alertas.push(`${nome}: diário na OGS ${od}`);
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
        situacao,
        alertas,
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
  };
}
