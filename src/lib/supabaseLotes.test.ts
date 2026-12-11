import { describe, expect, it } from "vitest";
import { buscarPorIds, buscarTodasPaginas } from "./supabaseLotes";

// Simula a API: no máximo `limite` linhas por chamada, com count = total real.
const linhasDe = (ids: string[], porId: number) => ids.flatMap((id) => Array.from({ length: porId }, (_, k) => `${id}#${k}`));
const api = (porId: number, limite: number, chamadas: string[][]) => async (lote: string[]) => {
  chamadas.push(lote);
  const todas = linhasDe(lote, porId);
  return { data: todas.slice(0, limite), error: null, count: todas.length };
};

describe("buscarPorIds", () => {
  it("divide os ids em lotes e mantém a ordem", async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `r${i}`);
    const chamadas: string[][] = [];
    const out = await buscarPorIds(ids, api(2, 1000, chamadas), 100);
    expect(chamadas.map((c) => c.length)).toEqual([100, 100, 50]);
    expect(out).toEqual(linhasDe(ids, 2));
  });

  it("lote cortado pelo limite de linhas é dividido até caber (nada se perde)", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `r${i}`);
    const chamadas: string[][] = [];
    const out = await buscarPorIds(ids, api(3, 7, chamadas), 10);
    expect(out).toEqual(linhasDe(ids, 3));
    expect(chamadas.length).toBeGreaterThan(1);
  });

  it("ids repetidos viram um só", async () => {
    const chamadas: string[][] = [];
    await buscarPorIds(["a", "a", "b"], api(1, 1000, chamadas));
    expect(chamadas).toEqual([["a", "b"]]);
  });

  it("erro da API é repassado", async () => {
    await expect(buscarPorIds(["a"], async () => ({ data: null, error: new Error("falhou") }))).rejects.toThrow("falhou");
  });

  it("lista vazia não chama a API", async () => {
    const chamadas: string[][] = [];
    expect(await buscarPorIds([], api(1, 1000, chamadas))).toEqual([]);
    expect(chamadas).toEqual([]);
  });
});

describe("buscarTodasPaginas", () => {
  const base = Array.from({ length: 2500 }, (_, i) => i);
  it("junta todas as páginas", async () => {
    const pedidos: number[][] = [];
    const out = await buscarTodasPaginas(async (de, ate) => {
      pedidos.push([de, ate]);
      return { data: base.slice(de, ate + 1), error: null, count: base.length };
    });
    expect(out).toEqual(base);
    expect(pedidos).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("servidor com limite menor que a página não corta (usa o count)", async () => {
    const out = await buscarTodasPaginas(async (de) => ({ data: base.slice(de, de + 400), error: null, count: base.length }));
    expect(out).toEqual(base);
  });

  it("sem count, para quando a página vem incompleta", async () => {
    const out = await buscarTodasPaginas(async (de, ate) => ({ data: base.slice(de, Math.min(ate + 1, 1500)), error: null }));
    expect(out.length).toBe(1500);
  });
});
