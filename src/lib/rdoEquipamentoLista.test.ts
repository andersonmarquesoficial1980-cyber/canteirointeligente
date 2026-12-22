import { describe, expect, it } from "vitest";
import { ehEquipamentoMenor, equipamentoCombina, equipamentoGravavel, equipamentoIncompleto, rotuloEquipamento } from "./rdoEquipamentoLista";

const comp = { id: "1", frota: "COMP025", tipo: "COMPRESSOR", marca: null, modelo_completo: "025", nome: "025" };

describe("lista de equipamentos do RDO", () => {
  it("mostra o tipo e omite modelo que só repete o código", () => {
    expect(rotuloEquipamento(comp)).toEqual({ codigo: "COMP025", descricao: "COMPRESSOR" });
    expect(rotuloEquipamento({ id: "2", frota: "CC01", tipo: "CAMINHÃO CARROCERIA", marca: "VW", modelo_completo: "24.280" }).descricao)
      .toBe("CAMINHÃO CARROCERIA · VW 24.280");
  });
  it("busca por qualquer termo, sem acento nem pontuação", () => {
    expect(equipamentoCombina(comp, "compressor 025")).toBe(true);
    expect(equipamentoCombina({ id: "3", frota: "ROMP - 302 362", tipo: "ROMPEDOR PNEUMÁTICO" }, "302362 pneumatico")).toBe(true);
    expect(equipamentoCombina(comp, "serra")).toBe(false);
  });
  it("grava o item menor que tem só patrimônio e reconhece a linha ao reabrir", () => {
    const menor = { categoria: "", frota: "", tipo: "", nome: "", patrimonio: "P-10", empresa_dona: "", is_menor: true };
    expect(equipamentoGravavel(menor)).toBe(true);
    expect(ehEquipamentoMenor({ ...menor, is_menor: undefined })).toBe(true);
    expect(ehEquipamentoMenor({ frota: "CC01", empresa_dona: "X" })).toBe(false);
  });
  it("aponta categoria escolhida sem frota", () => {
    expect(equipamentoIncompleto({ categoria: "BOBCAT" })).toBe(true);
    expect(equipamentoIncompleto({ categoria: "" })).toBe(false);
    expect(equipamentoIncompleto({ categoria: "BOBCAT", frota: "B1" })).toBe(false);
  });
});
