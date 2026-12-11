/**
 * Máquina que executou cada linha de produção do RDO de pavimentação.
 *
 * Regras do Anderson:
 * - 10/12/2026: serviço FRESAGEM é feito pela fresadora; os outros serviços, pela vibroacabadora.
 * - 11/12/2026: BGS e Rachão ficam sem máquina nesta coluna ("—"), mesmo com vibroacabadora no RDO,
 *   e não contam como "Não informada".
 * A máquina vem dos equipamentos lançados no próprio RDO (rdo_equipamentos).
 * Se o RDO não tiver a máquina lançada, a lista fica vazia (a tela mostra "Não informada").
 */
export type MaquinaServico = "FRESADORA" | "VIBROACABADORA";

export type MaquinasDoRdo = Record<MaquinaServico, string[]>;

export type EquipamentoRdo = {
  rdo_id: string;
  frota?: string | null;
  categoria?: string | null;
  tipo?: string | null;
};

const norm = (s: string | null | undefined) =>
  (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

/** Serviços sem máquina na coluna (regra do Anderson, 11/12/2026). BGTC não entra. */
const SERVICO_SEM_MAQUINA = /\b(BGS|RACHAO)\b/;

/** Máquina do serviço; null = serviço sem máquina na coluna (BGS e Rachão). */
export function maquinaDoServico(tipoServico: string | null | undefined): MaquinaServico | null {
  const s = norm(tipoServico);
  if (s.includes("FRESA")) return "FRESADORA";
  if (SERVICO_SEM_MAQUINA.test(s)) return null;
  return "VIBROACABADORA";
}

/** Categoria do RDO primeiro (FRESADORA / VIBROACABADORA); o tipo do cadastro só se a categoria não disser. */
export function classificarEquipamentoRdo(e: { categoria?: string | null; tipo?: string | null }): MaquinaServico | null {
  for (const v of [norm(e.categoria), norm(e.tipo)]) {
    if (v.startsWith("FRESA")) return "FRESADORA";
    if (v.startsWith("VIBRO")) return "VIBROACABADORA";
  }
  return null;
}

const porFrota = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true });

export function agruparMaquinasPorRdo(equipamentos: EquipamentoRdo[]): Map<string, MaquinasDoRdo> {
  const mapa = new Map<string, MaquinasDoRdo>();
  for (const e of equipamentos) {
    const tipo = classificarEquipamentoRdo(e);
    const frota = (e.frota || "").trim().toUpperCase();
    if (!tipo || !frota || !e.rdo_id) continue;
    const m = mapa.get(e.rdo_id) ?? { FRESADORA: [], VIBROACABADORA: [] };
    const chave = frota.replace(/[^A-Z0-9]/g, "");
    if (!m[tipo].some((f) => f.replace(/[^A-Z0-9]/g, "") === chave)) m[tipo].push(frota);
    mapa.set(e.rdo_id, m);
  }
  for (const m of mapa.values()) {
    m.FRESADORA.sort(porFrota);
    m.VIBROACABADORA.sort(porFrota);
  }
  return mapa;
}

/** Frotas que fizeram o serviço da linha (vazio = máquina não lançada no RDO ou serviço sem máquina). */
export function frotasDoServico(tipoServico: string | null | undefined, maquinas: MaquinasDoRdo | undefined): string[] {
  const tipo = maquinaDoServico(tipoServico);
  return tipo ? maquinas?.[tipo] ?? [] : [];
}

/** A linha deveria ter máquina e o RDO não lançou (a tela destaca "Não informada"). */
export function maquinaNaoInformada(tipoServico: string | null | undefined, frotas: string[]): boolean {
  return maquinaDoServico(tipoServico) !== null && frotas.length === 0;
}
