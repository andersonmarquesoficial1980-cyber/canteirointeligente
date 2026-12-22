/** Cópia automática do RDO neste aparelho. Não substitui o rascunho salvo no servidor. */
const PREFIXO = "wf:rdo-auto:v1:";
export const VALIDADE_MS = 3 * 24 * 60 * 60 * 1000;

export type RascunhoLocal<T> = { salvoEm: number; dados: T };

export const chaveRascunho = (userId: string, rdoId?: string | null) => `${PREFIXO}${userId}:${rdoId || "novo"}`;

export function lerRascunho<T>(chave: string, agora = Date.now()): RascunhoLocal<T> | null {
  try {
    const bruto = localStorage.getItem(chave);
    if (!bruto) return null;
    const lido = JSON.parse(bruto);
    if (!lido?.dados || typeof lido.salvoEm !== "number" || agora - lido.salvoEm > VALIDADE_MS) {
      localStorage.removeItem(chave);
      return null;
    }
    return lido;
  } catch {
    return null;
  }
}

/** Devolve o horário gravado, ou null se o aparelho recusou (sem espaço, modo privado). */
export function gravarRascunho(chave: string, dadosJson: string, agora = Date.now()): number | null {
  try {
    localStorage.setItem(chave, `{"salvoEm":${agora},"dados":${dadosJson}}`);
    return agora;
  } catch {
    return null;
  }
}

export function apagarRascunho(chave: string) {
  try { localStorage.removeItem(chave); } catch { /* armazenamento indisponível */ }
}
