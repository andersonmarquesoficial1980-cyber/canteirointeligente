import { describe, expect, it } from "vitest";
import { consumoMedio, ogsNum, resumoChecklists, resumoEntradas, saidasPorDia, terceirosPorPlaca, totaisPorOrigem, variacoesPreco, entradasPorMes } from "./combustivelAgg";

const s = (o: any) => ({ id: Math.random().toString(), data: "2026-12-01", litros: 100, fonte: "tanque", equipment_fleet: "CH33", ...o });

describe("combustivelAgg", () => {
  it("totais e saídas por dia separam por origem", () => {
    const rows = [s({ litros: 40 }), s({ fonte: "comboio", litros: 10 }), s({ data: "2026-12-02", litros: 5 })];
    expect(totaisPorOrigem(rows)).toEqual({ tanque: 45, comboio: 10 });
    expect(saidasPorDia(rows)).toEqual([{ data: "2026-12-01", tanque: 40, comboio: 10 }, { data: "2026-12-02", tanque: 5 }]);
  });
  it("consumo médio exige 2+ abastecimentos e usa litros após o primeiro", () => {
    const um = consumoMedio([s({ horimetro: 100 })]);
    expect(um[0].consumo).toBeNull();
    const dois = consumoMedio([s({ litros: 50, horimetro: 100 }), s({ data: "2026-12-02", litros: 80, horimetro: 108 })]);
    expect(dois[0]).toMatchObject({ unidade: "h", delta: 8, consumo: 10 });
  });
  it("terceiros não entram no consumo médio e são agrupados por placa", () => {
    const rows = [s({ fonte: "terceiros", equipment_fleet: "TERC ABC", terceiro_placa: "ABC", litros: 30 }), s({ fonte: "terceiros", equipment_fleet: "TERC ABC", terceiro_placa: "ABC", litros: 20 })];
    expect(consumoMedio(rows)).toEqual([]);
    expect(terceirosPorPlaca(rows)).toEqual([{ placa: "ABC", modelo: "—", abastecimentos: 2, litros: 50 }]);
  });
  it("entradas: preço médio só com valor, pendentes contadas", () => {
    const r = resumoEntradas([
      { id: "1", data: "2026-12-01", litros: 1000, valor_unitario: 5, valor_total: 5000 },
      { id: "2", data: "2026-12-02", litros: 1000, valor_unitario: null, valor_total: null },
    ]);
    expect(r).toEqual({ litros: 2000, valorTotal: 5000, precoMedio: 5, pendentes: 1 });
  });
  it("variação de preço entre entradas consecutivas", () => {
    const v = variacoesPreco([
      { id: "1", data: "2026-12-01", litros: 1, valor_unitario: 5, valor_total: 5 },
      { id: "2", data: "2026-12-10", litros: 1, valor_unitario: 5.5, valor_total: 5.5 },
    ]);
    expect(v).toEqual([{ data: "2026-12-10", anterior: 5, novo: 5.5, variacaoPct: 10 }]);
  });
  it("checklists e meses", () => {
    expect(resumoChecklists([{ id: "1", data: "d", ref: "r", naoConforme: false }, { id: "2", data: "d", ref: "r", naoConforme: true }])).toEqual({ total: 2, conformes: 1, naoConformes: 1 });
    expect(entradasPorMes([{ id: "1", data: "2026-12-01", litros: 10, valor_unitario: null, valor_total: null }], [s({ litros: 4 }), s({ fonte: "comboio", litros: 9 })])).toEqual([{ mes: "2026-12", entradas: 10, saidas: 4 }]);
    expect(ogsNum("2513 | Rua A")).toBe("2513");
    expect(ogsNum(null)).toBe("Sem OGS");
  });
});
