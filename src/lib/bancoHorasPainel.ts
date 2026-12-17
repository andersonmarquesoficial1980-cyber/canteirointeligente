/** Mês civil inclusivo. Não deixa o Date normalizar meses inválidos para outro ano. */
export function periodoCompetencia(mes: string | null) {
  if (!mes || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(mes)) return null;
  const [ano, numero] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, numero, 0)).getUTCDate();
  return { inicio: mes + "-01", fim: mes + "-" + ultimo };
}

export function filtrarResumosHe<T extends { id: string }>(
  linhas: T[], alertas: ReadonlyMap<string, unknown>, somenteDivergencias: boolean,
): T[] {
  return somenteDivergencias ? linhas.filter((r) => alertas.has(r.id)) : linhas;
}
