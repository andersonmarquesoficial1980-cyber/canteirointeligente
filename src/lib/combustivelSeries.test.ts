import { describe, expect, it } from "vitest";
import { afericoesSerie, evolucaoValorUnitario } from "./combustivelAgg";

describe("séries do Dashboard Combustível", () => {
  it("aferições em ordem cronológica com a diferença", () => {
    const s = afericoesSerie([
      { id: "2", data: "2026-12-02", hora: "10:00", saldo_sistema: 100, litros_medido: 90, diferenca: 10 },
      { id: "1", data: "2026-12-01", hora: "08:00", saldo_sistema: 50, litros_medido: 55, diferenca: -5 },
    ] as any);
    expect(s.map((x) => [x.rotulo, x.diferenca])).toEqual([["01/12", -5], ["02/12", 10]]);
  });
  it("evolução do valor unitário ignora entradas sem valor", () => {
    const s = evolucaoValorUnitario([
      { id: "a", data: "2026-12-03", hora: "", litros: 1, valor_unitario: 6.1 },
      { id: "b", data: "2026-12-01", hora: "", litros: 1, valor_unitario: 5.9 },
      { id: "c", data: "2026-12-02", hora: "", litros: 1, valor_unitario: null },
    ] as any);
    expect(s.map((x) => [x.rotulo, x.valor])).toEqual([["01/12", 5.9], ["03/12", 6.1]]);
  });
});
