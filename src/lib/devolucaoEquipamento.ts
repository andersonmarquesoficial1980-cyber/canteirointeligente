import { estaDevolvido } from "@/lib/ondeEsta";

/**
 * Grava campos da devolução no cadastro e confere se todas as linhas mudaram:
 * sem permissão, o banco não devolve erro, só não altera nada.
 */
export async function gravarDevolucao(
  client: any, ids: string[], campos: { data_fim_locacao: string | null; status?: "devolvido" },
): Promise<void> {
  const { data, error } = await client.from("equipamentos")
    .update({ ...campos, updated_at: new Date().toISOString() }).in("id", ids).select("id");
  if (error) throw new Error(error.message);
  if ((data || []).length !== ids.length) throw new Error("Você não tem permissão para alterar o cadastro de equipamentos.");
}

/** O equipamento está passando a "devolvido" agora (e por isso precisa da data). */
export const passaADevolvido = (antes: string | null | undefined, depois: string | null | undefined) => !estaDevolvido(antes) && estaDevolvido(depois);
