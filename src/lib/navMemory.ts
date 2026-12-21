/**
 * Memória de tela por posição do histórico do navegador (aba atual).
 *
 * Cada passo do histórico guarda a URL e os valores escolhidos naquela tela (aba, filtros, período).
 * - Voltar/avançar ou atualizar a página: a tela reabre como estava.
 * - Entrar de novo pelo menu: é um passo novo, abre com os valores padrão.
 *
 * Fica em sessionStorage: some ao fechar a aba e ao sair da conta.
 */
const PREFIXO = "wf:nav:";
const MAX_PASSOS = 60;

interface Registro {
  key: string;
  path: string;
  url: string;
  valores: Record<string, unknown>;
}

export interface PassoHistorico extends Registro {
  idx: number;
  /** Nome -> valor ainda não foi tocado neste passo quando ausente. */
  novo: boolean;
}

function ler(idx: number): Registro | null {
  try {
    const bruto = sessionStorage.getItem(PREFIXO + idx);
    const r = bruto ? JSON.parse(bruto) : null;
    return r && typeof r.key === "string" && typeof r.path === "string" && r.valores ? r : null;
  } catch {
    return null;
  }
}

function gravar(p: PassoHistorico) {
  try {
    const { key, path, url, valores } = p;
    sessionStorage.setItem(PREFIXO + p.idx, JSON.stringify({ key, path, url, valores }));
  } catch {
    // Sem espaço ou armazenamento bloqueado: a tela funciona, só não lembra.
  }
}

function descartar(condicao: (idx: number) => boolean) {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(PREFIXO) && condicao(Number(k.slice(PREFIXO.length)))) sessionStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

/** Posição atual no histórico; o React Router grava `idx` em history.state. */
export function indiceHistorico(): number | null {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" ? idx : null;
}

let atual: PassoHistorico | null = null;

/** Chamado a cada mudança de rota. Repetir com a mesma rota não altera nada. */
export function entrarNoPasso(rota: { key: string; path: string; url: string; tipo: "PUSH" | "REPLACE" | "POP" }): PassoHistorico | null {
  const idx = indiceHistorico();
  if (idx === null) return null;

  if (atual && atual.idx === idx && atual.path === rota.path && (atual.key === rota.key || rota.tipo === "REPLACE")) {
    // Mesma tela que só trocou a query (replace): mantém o que já foi escolhido.
    if (atual.key !== rota.key || atual.url !== rota.url) {
      atual.key = rota.key;
      atual.url = rota.url;
      gravar(atual);
    }
    return atual;
  }

  const salvo = rota.tipo === "PUSH" ? null : ler(idx);
  const vale = salvo && salvo.path === rota.path && salvo.key === rota.key;
  atual = vale
    ? { ...salvo, url: rota.url, idx, novo: false }
    : { idx, key: rota.key, path: rota.path, url: rota.url, valores: {}, novo: true };

  if (rota.tipo === "PUSH") descartar((i) => i > idx || i < idx - MAX_PASSOS);
  gravar(atual);
  return atual;
}

export function guardarValor(passo: PassoHistorico, nome: string, valor: unknown) {
  passo.valores[nome] = valor;
  gravar(passo);
}

/** Quantos passos voltar para chegar em `destino` (número negativo), ou null se ele não está no histórico. */
export function passosAte(destino: string): number | null {
  const idx = indiceHistorico();
  if (idx === null) return null;
  const caminho = destino.split(/[?#]/)[0];
  for (let i = idx - 1; i >= 0; i--) {
    if (ler(i)?.path === caminho) return i - idx;
  }
  return null;
}
