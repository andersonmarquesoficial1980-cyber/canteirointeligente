/**
 * Maçarico acompanha o caminhão espargidor (ex.: "CE01 - MAÇARICO" segue o CE01).
 * O cadastro existe só para o controle de diesel (WF Abastecimento), então ele fica fora
 * das telas de frota: reunião de eficiência e rastreamento.
 */
export function ehMacarico(e: { tipo?: string | null }): boolean {
  return (e.tipo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase() === "MACARICO";
}
