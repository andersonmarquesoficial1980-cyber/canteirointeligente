/** Categorias do RDO e como cada equipamento do cadastro se encaixa nelas. */
export const CATEGORIAS = [
  "FRESADORA", "BOBCAT", "VIBROACABADORA", "ROLO COMPACTADOR", "VEÍCULOS EM GERAL", "USINA MÓVEL", "LINHA AMARELA", "PEQUENO PORTE",
] as const;

/** Categorias que pedem o tipo antes da frota. */
export const SUB_TIPOS: Record<string, string[]> = {
  "ROLO COMPACTADOR": ["ROLO CHAPA", "ROLO PNEU", "ROLO PÉ DE CARNEIRO"],
  "VEÍCULOS EM GERAL": [
    "CAMINHÃO BASCULANTE", "CAMINHÃO CARROCERIA", "CAMINHÃO COMBOIO", "CAMINHÃO ESPARGIDOR", "CAMINHÃO PIPA",
    "CAMINHÃO PLATAFORMA", "CAVALO MECANICO", "MICROONIBUS", "VAN",
  ],
  "LINHA AMARELA": ["RETROESCAVADEIRA", "ESCAVADEIRA", "PÁ CARREGADEIRA", "MOTONIVELADORA", "TRATOR"],
};

/** Nomes que o cadastro usa em categoria_rdo (já normalizados). */
const CADASTRO_PARA_RDO: Record<string, string> = {
  FRESAGEM: "FRESADORA", VEICULOS: "VEÍCULOS EM GERAL", VEICULO: "VEÍCULOS EM GERAL",
  "VIBRO ACABADORA": "VIBROACABADORA", KMA: "USINA MÓVEL",
  ...Object.fromEntries(CATEGORIAS.map((c) => [norm(c), c])),
};

function norm(v: unknown): string {
  return String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
}

function acharSubTipo(categoria: string, tipo: string): string | undefined {
  const opcoes = SUB_TIPOS[categoria] || [];
  return opcoes.find((s) => norm(s) === tipo)
    // "ESCAVADEIRA HIDRÁULICA" → ESCAVADEIRA; o nome mais longo vence para não confundir com RETROESCAVADEIRA.
    || opcoes.filter((s) => tipo.includes(norm(s))).sort((a, b) => b.length - a.length)[0];
}

/** Categoria e tipo do RDO para um equipamento do cadastro; null quando não dá para saber. */
export function classificarEquipamento(m: { categoria_rdo?: string | null; tipo?: string | null }): { categoria: string; subTipo: string } | null {
  const tipo = norm(m.tipo);
  const categoria = CADASTRO_PARA_RDO[norm(m.categoria_rdo)]
    || (!norm(m.categoria_rdo) && tipo ? Object.keys(SUB_TIPOS).find((c) => acharSubTipo(c, tipo)) || CADASTRO_PARA_RDO[tipo] : undefined);
  if (!categoria) return null;
  if (!SUB_TIPOS[categoria]) return { categoria, subTipo: "" };
  // Tipo sem opção própria no RDO (ex.: PRANCHA REBOQUE) mantém o nome do cadastro.
  return { categoria, subTipo: acharSubTipo(categoria, tipo) || String(m.tipo ?? "").trim() };
}
