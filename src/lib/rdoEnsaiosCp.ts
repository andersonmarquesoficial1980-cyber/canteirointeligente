// RDO de Ensaios de CP — o engenheiro lança só as quantidades (CPs, pêndulos, mancha de areia).

export const SENTIDOS = ["Leste", "Oeste", "Norte", "Sul", "Crescente", "Decrescente"];
export const STATUS_DIA = ["Trabalhou", "Disposição", "Folga", "Cancelou"] as const;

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
  if ((pend > 0 || mancha > 0) && f.resultado === "pendente") return "Informe o resultado (Aprovado ou Reprovado)";
  return null;
}
