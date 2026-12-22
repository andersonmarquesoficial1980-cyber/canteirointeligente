/** Kit do caminhão carroceria: quais equipamentos de pequeno porte costumam andar com ele. */
type Linha = Record<string, any>;
export type LinhaHistorico = {
  rdo_id: string; data: string; frota?: string | null; categoria?: string | null; sub_tipo?: string | null; tipo?: string | null;
  nome?: string | null; empresa_dona?: string | null; caminhao_frota?: string | null;
  /** equipamentos_nao_utilizados do RDO da linha. */
  ausencias?: AusenciaKit[] | null;
};
export type ItemKit = { frota: string; tipo: string; nome: string; empresa_dona: string; /** Já foi ligado a este caminhão em um RDO; se faltar, pede o motivo. */ confirmado: boolean; /** Outros caminhões que o histórico aponta quase tanto quanto este. */ outros: string[] };
/** Convive com as justificativas por tipo em equipamentos_nao_utilizados. */
export type AusenciaKit = { tipo: string; motivo: string; frota?: string; caminhao?: string };

export const MOTIVOS_AUSENCIA = ["Ficou na obra", "Foi com outro caminhão", "Em manutenção", "Não encontrado", "Saiu do kit", "Devolvido", "Outro (explicado nas observações)"];
/** Com estes motivos o item deixa de fazer parte do kit nos próximos RDOs. */
const MOTIVOS_DEFINITIVOS = ["Saiu do kit", "Devolvido"];

const MIN_VEZES = 3;
const MIN_PROPORCAO = 0.6;
/** Quem apareceu ao menos 80% das vezes do primeiro colocado também é candidato (caminhões que andam juntos). */
const EMPATE = 0.8;

export const chaveFrota = (v: unknown) => String(v ?? "").trim().toUpperCase();
const norm = (v: unknown) => chaveFrota(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export const ehPequenoPorte = (e: Linha) => norm(e.categoria) === "PEQUENO PORTE" && !!chaveFrota(e.frota);
export const ehCarroceria = (e: Linha) => !!chaveFrota(e.frota) && norm(`${e.subTipo ?? e.sub_tipo ?? ""} ${e.tipo ?? ""}`).includes("CARROCERIA");
export const caminhoesDoRdo = (equipamentos: Linha[]): string[] =>
  [...new Map(equipamentos.filter(ehCarroceria).map((e) => [chaveFrota(e.frota), String(e.frota).trim()])).values()];

/**
 * Kit de cada caminhão. Vale a escolha do apontador no último RDO enviado; sem confirmação, aquele com quem o equipamento
 * mais apareceu no mesmo RDO (só sugestão; em empate, entra no kit de cada um para o apontador decidir). `ativas` são as frotas ativas no cadastro.
 */
export function montarKits(historico: LinhaHistorico[], ativas: string[]): Map<string, ItemKit[]> {
  const ativo = new Set(ativas.map(chaveFrota));
  const caminhoesPorRdo = new Map<string, Set<string>>();
  for (const l of historico.filter(ehCarroceria)) caminhoesPorRdo.set(l.rdo_id, (caminhoesPorRdo.get(l.rdo_id) || new Set()).add(chaveFrota(l.frota)));

  const porFrota = new Map<string, LinhaHistorico[]>();
  for (const l of historico.filter(ehPequenoPorte)) {
    if (ativo.has(chaveFrota(l.frota))) porFrota.set(chaveFrota(l.frota), [...(porFrota.get(chaveFrota(l.frota)) || []), l]);
  }

  /** O item saiu do kit depois da última vez em que foi confirmado nele. */
  const saiu = (frota: string, caminhao: string, desde: string) => historico.some((l) => l.data > desde && (l.ausencias || []).some((a) =>
    chaveFrota(a.frota) === frota && chaveFrota(a.caminhao) === caminhao && MOTIVOS_DEFINITIVOS.includes(a.motivo)));

  const kits = new Map<string, ItemKit[]>();
  for (const linhas of porFrota.values()) {
    linhas.sort((a, b) => b.data.localeCompare(a.data));
    const ultima = linhas.find((l) => chaveFrota(l.caminhao_frota));
    const caminhao = chaveFrota(ultima?.caminhao_frota);
    const confirmado = !!caminhao;
    if (ultima && saiu(chaveFrota(ultima.frota), caminhao, ultima.data)) continue;
    let candidatos = [caminhao];
    if (!confirmado) {
      const rdos = new Set(linhas.map((l) => l.rdo_id));
      const vezes = new Map<string, number>();
      for (const id of rdos) for (const c of caminhoesPorRdo.get(id) || []) vezes.set(c, (vezes.get(c) || 0) + 1);
      const melhor = Math.max(0, ...vezes.values());
      if (melhor < MIN_VEZES || melhor / rdos.size < MIN_PROPORCAO) continue;
      candidatos = [...vezes].filter(([, n]) => n >= melhor * EMPATE).map(([c]) => c).sort();
    }
    const l = linhas[0];
    for (const c of candidatos) kits.set(c, [...(kits.get(c) || []), {
      frota: String(l.frota).trim(), tipo: l.tipo || "", nome: l.nome || "", empresa_dona: l.empresa_dona || "", confirmado, outros: candidatos.filter((o) => o !== c),
    }]);
  }
  for (const itens of kits.values()) itens.sort((a, b) => a.tipo.localeCompare(b.tipo) || a.frota.localeCompare(b.frota));
  return kits;
}

export type SituacaoItem = ItemKit & { presente: boolean; motivo: string };

/** Itens do caminhão neste RDO: o kit esperado mais o que foi ligado a ele à mão. Quem está com outro caminhão não aparece. */
export function situacaoDoKit(caminhao: string, kit: ItemKit[], equipamentos: Linha[], ausencias: AusenciaKit[]): SituacaoItem[] {
  const c = chaveFrota(caminhao);
  const lancado = new Map(equipamentos.filter(ehPequenoPorte).map((e) => [chaveFrota(e.frota), e]));
  const esperados = kit.filter((i) => [undefined, "", c].includes(lancado.has(chaveFrota(i.frota)) ? chaveFrota(lancado.get(chaveFrota(i.frota))!.caminhao) : undefined));
  const extras = [...lancado.values()].filter((e) => chaveFrota(e.caminhao) === c && !kit.some((i) => chaveFrota(i.frota) === chaveFrota(e.frota)))
    .map((e) => ({ frota: e.frota, tipo: e.tipo || "", nome: e.nome || "", empresa_dona: e.empresa_dona || "", confirmado: false, outros: [] }));
  return [...esperados, ...extras].map((i) => ({
    ...i,
    presente: chaveFrota(lancado.get(chaveFrota(i.frota))?.caminhao) === c,
    motivo: ausencias.find((a) => chaveFrota(a.frota) === chaveFrota(i.frota) && chaveFrota(a.caminhao) === c)?.motivo || "",
  }));
}

/** Liga ao caminhão: aproveita a linha já lançada ou cria uma. */
export function ligarAoCaminhao<T extends Linha>(equipamentos: T[], caminhao: string, itens: ItemKit[], nova: () => T): T[] {
  const alvo = new Set(itens.map((i) => chaveFrota(i.frota)));
  const existentes = new Set(equipamentos.map((e) => chaveFrota(e.frota)));
  return [
    ...equipamentos.map((e) => (alvo.has(chaveFrota(e.frota)) ? { ...e, caminhao } : e)),
    ...itens.filter((i) => !existentes.has(chaveFrota(i.frota))).map((i) => ({
      ...nova(), categoria: "PEQUENO PORTE", frota: i.frota, tipo: i.tipo, nome: i.nome, empresa_dona: i.empresa_dona, caminhao,
    })),
  ];
}

/** Já confirmados em RDO anterior que não vieram e ainda estão sem motivo. */
export function kitPendente(kits: Map<string, ItemKit[]>, equipamentos: Linha[], ausencias: AusenciaKit[]): string[] {
  return caminhoesDoRdo(equipamentos).flatMap((c) => situacaoDoKit(c, kits.get(chaveFrota(c)) || [], equipamentos, ausencias)
    // Lançado sem caminhão conta como presente na obra.
    .filter((i) => i.confirmado && !i.presente && !i.motivo && !equipamentos.some((e) => chaveFrota(e.frota) === chaveFrota(i.frota)))
    .map((i) => `${i.frota} (${c})`));
}

/** O que vai para equipamentos_nao_utilizados: sem motivo em branco nem ausência que deixou de valer. */
export function ausenciasGravaveis<T extends AusenciaKit>(ausencias: T[], equipamentos: Linha[]): T[] {
  const caminhoes = new Set(caminhoesDoRdo(equipamentos).map(chaveFrota));
  const frotas = new Set(equipamentos.map((e) => chaveFrota(e.frota)));
  return ausencias.filter((a) => a.motivo.trim() && (!a.frota || (caminhoes.has(chaveFrota(a.caminhao)) && !frotas.has(chaveFrota(a.frota)))));
}

export type UsoNoDia = { frota: string; obra: string; equipe: string; turno: string };

/** Equipamentos pequenos deste RDO que outro RDO do mesmo dia também lançou. */
export const usadosEmOutroRdo = (equipamentos: Linha[], usos: UsoNoDia[]) => {
  const meus = new Set(equipamentos.filter(ehPequenoPorte).map((e) => chaveFrota(e.frota)));
  return usos.filter((u) => meus.has(chaveFrota(u.frota)));
};
