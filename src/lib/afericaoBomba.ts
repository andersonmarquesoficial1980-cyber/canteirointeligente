/** Aferição de bomba: o que o medidor marcou x o balde medidor. Não usa nem altera saldo. */
export const TOLERANCIA_AFERICAO_PCT = 1;

export function erroBomba(leitura: number | string | null | undefined, balde: number | string | null | undefined) {
  if (leitura == null || balde == null || leitura === "" || balde === "") return null;
  const l = Number(leitura), b = Number(balde);
  if (!Number.isFinite(l) || !Number.isFinite(b) || b <= 0) return null;
  const dif = l - b;
  const pct = (dif / b) * 100;
  return { dif, pct, ok: Math.abs(pct) <= TOLERANCIA_AFERICAO_PCT };
}
