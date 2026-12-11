/**
 * Consultas que não podem cortar dados em silêncio.
 * - A API devolve no máximo 1.000 linhas por chamada.
 * - Um `.in("rdo_id", ids)` muito grande estoura o tamanho da URL (medido: 450 ids OK, 700 ids = HTTP 400).
 */
type Resposta<T> = { data: T[] | null; error: any; count?: number | null };

/**
 * Busca por lista de ids em lotes (URL curta). Se um lote vier cortado pelo limite de linhas
 * (count maior que o recebido — exige `{ count: "exact" }` no select), divide o lote ao meio.
 * Não precisa de ORDER BY: mantém a ordem em que as linhas foram lançadas dentro de cada lote.
 */
export async function buscarPorIds<T>(
  ids: string[],
  consultar: (lote: string[]) => PromiseLike<Resposta<T>>,
  tamanhoLote = 100,
): Promise<T[]> {
  const saida: T[] = [];
  const rodar = async (lote: string[]): Promise<void> => {
    if (!lote.length) return;
    const { data, error, count } = await consultar(lote);
    if (error) throw error;
    const linhas = data || [];
    if (count != null && linhas.length < count && lote.length > 1) {
      const meio = Math.ceil(lote.length / 2);
      await rodar(lote.slice(0, meio));
      await rodar(lote.slice(meio));
      return;
    }
    saida.push(...linhas);
  };
  const unicos = [...new Set(ids)];
  for (let i = 0; i < unicos.length; i += tamanhoLote) await rodar(unicos.slice(i, i + tamanhoLote));
  return saida;
}

/** Busca todas as páginas de uma consulta com ORDER BY estável (use `{ count: "exact" }` no select). */
export async function buscarTodasPaginas<T>(
  consultar: (de: number, ate: number) => PromiseLike<Resposta<T>>,
  tamanhoPagina = 1000,
): Promise<T[]> {
  const saida: T[] = [];
  for (let de = 0; ; ) {
    const { data, error, count } = await consultar(de, de + tamanhoPagina - 1);
    if (error) throw error;
    const pagina = data || [];
    saida.push(...pagina);
    de += pagina.length;
    const acabou = count != null ? saida.length >= count : pagina.length < tamanhoPagina;
    if (!pagina.length || acabou) break;
  }
  return saida;
}
