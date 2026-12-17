const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Escapa texto vindo do banco/usuário antes de colocá-lo em HTML montado à mão
 * (relatórios abertos com window.open + document.write). Sem isso, um campo como
 * "observações" pode carregar <script> e rodar com a sessão de quem abre o relatório.
 * null/undefined viram "".
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}
