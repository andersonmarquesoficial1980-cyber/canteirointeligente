/** Placa brasileira: padrão antigo (AAA9999) ou Mercosul (AAA9A99). */
const PLACA_RE = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;

/**
 * Placa para mostrar ao lado da frota.
 * Retorna null quando o campo não tem uma placa de verdade (ex.: códigos internos como "SERRA-CBUQ01")
 * ou quando o nome da frota já é a própria placa (evita repetir).
 * Formato: padrão antigo com hífen (ABC-1234), Mercosul sem hífen (ABC1D23).
 */
export function placaParaExibir(e: { placa?: string | null; frota?: string | null; centro_custo?: string | null }): string | null {
  const p = (e.placa || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!PLACA_RE.test(p)) return null;
  const nome = `${e.centro_custo || ""}${e.frota || ""}`.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (nome.includes(p)) return null;
  return /^[A-Z]{3}[0-9]{4}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3)}` : p;
}
