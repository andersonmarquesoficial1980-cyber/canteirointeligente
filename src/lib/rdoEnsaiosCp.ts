// RDO de Ensaios de CP — quantidades (CPs, pêndulos, mancha de areia) + linhas por CP (formato do laudo).

export const SENTIDOS = ["Leste", "Oeste", "Norte", "Sul", "Crescente", "Decrescente"];
export const STATUS_DIA = ["Trabalhou", "Disposição", "Folga", "Cancelou"] as const;
export const POSICOES_CP = ["Direito", "Eixo", "Esquerdo"] as const;
export const MAX_CPS = 200;

/** Uma linha do laudo de extração. Rodovia/Pista/Faixa vazios herdam do cabeçalho do RDO. */
export interface CpLinha {
  numero_cp: string;
  data_execucao: string;
  contra_prova: "Sim" | "Não";
  rodovia: string;
  pista: string;
  faixa: string;
  estaca: string;
  posicao: string;
}

export const novaLinhaCp = (base?: Partial<CpLinha>): CpLinha => ({
  numero_cp: "", data_execucao: "", contra_prova: "Não", rodovia: "", pista: "", faixa: "", estaca: "", posicao: "",
  ...base,
});

/** Ajusta a lista ao nº de CPs: acrescenta linhas (herdando data/contra prova e somando 1 no CP) ou corta do fim. */
export function ajustaLinhasCp(linhas: CpLinha[], n: number): CpLinha[] {
  const alvo = Math.min(Math.max(n, 0), MAX_CPS);
  if (alvo <= linhas.length) return linhas.slice(0, alvo);
  const out = [...linhas];
  while (out.length < alvo) {
    const ult = out[out.length - 1];
    const prox = ult && /^\d+$/.test(ult.numero_cp.trim()) ? String(Number(ult.numero_cp) + 1) : "";
    out.push(novaLinhaCp(ult ? { numero_cp: prox, data_execucao: ult.data_execucao, contra_prova: ult.contra_prova, rodovia: ult.rodovia, pista: ult.pista, faixa: ult.faixa } : {}));
  }
  return out;
}

/** Texto numérico -> inteiro >= 0 (vazio = 0). */
export function qtd(v: string | number | null | undefined): number {
  const n = parseInt(String(v ?? "").replace(/\D/g, ""), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Erro de envio (rascunho nunca bloqueia). */
export function getEnsaiosCpError(f: {
  ogs_id: string; data: string; status_dia: string; motivo_cancelamento: string;
  rodovia: string; sentido: string; faixa: string;
  qtd_planejada_cp: string; justificativa_qtd_cp: string;
  qtd_cps: string; qtd_pendulos: string; qtd_mancha_areia: string; resultado: string;
  cps?: CpLinha[];
}, status: "rascunho" | "enviado"): string | null {
  if (!f.ogs_id) return "Selecione uma OGS";
  if (!f.data) return "Informe a data";
  if (status === "rascunho") return null;
  if (f.status_dia === "Cancelou") return f.motivo_cancelamento.trim() ? null : "Informe o motivo do cancelamento";
  if (f.status_dia !== "Trabalhou") return null; // Disposição / Folga: só registra o dia
  if (!f.rodovia.trim()) return "Informe a rodovia";
  if (!f.faixa.trim()) return "Informe a faixa";
  if (!f.sentido) return "Informe o sentido";
  const cps = qtd(f.qtd_cps), pend = qtd(f.qtd_pendulos), mancha = qtd(f.qtd_mancha_areia), plan = qtd(f.qtd_planejada_cp);
  if (cps + pend + mancha === 0) return "Informe a quantidade de CPs, pêndulos ou mancha de areia";
  if (plan > 0 && cps < plan && !f.justificativa_qtd_cp.trim()) return "Justifique por que não atingiu a quantidade planejada de CPs";
  if (cps > 0) {
    for (const [i, l] of (f.cps ?? []).entries()) {
      const nome = l.numero_cp.trim() ? `CP ${l.numero_cp}` : `Linha ${i + 1}`;
      if (!l.numero_cp.trim()) return `${nome}: informe o nº do CP`;
      if (!l.data_execucao) return `${nome}: informe a data de execução do serviço`;
      if (!l.estaca.trim()) return `${nome}: informe a estaca`;
      if (!l.posicao) return `${nome}: informe a posição (Direito, Eixo ou Esquerdo)`;
    }
  }
  if ((pend > 0 || mancha > 0) && f.resultado === "pendente") return "Informe o resultado (Aprovado ou Reprovado)";
  return null;
}
