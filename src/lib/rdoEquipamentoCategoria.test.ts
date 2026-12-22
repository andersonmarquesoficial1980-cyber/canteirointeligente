import { expect, it } from "vitest";
import { classificarEquipamento } from "./rdoEquipamentoCategoria";

it.each([
  ["FRESAGEM", "FRESADORA", "FRESADORA", ""],
  ["VEÍCULOS", "CAVALO MECÂNICO", "VEÍCULOS EM GERAL", "CAVALO MECANICO"],
  ["VEÍCULOS", "PRANCHA REBOQUE", "VEÍCULOS EM GERAL", "PRANCHA REBOQUE"],
  ["LINHA AMARELA", "ESCAVADEIRA HIDRÁULICA", "LINHA AMARELA", "ESCAVADEIRA"],
  ["LINHA AMARELA", "RETROESCAVADEIRA 4X4", "LINHA AMARELA", "RETROESCAVADEIRA"],
  ["", "ROLO CHAPA", "ROLO COMPACTADOR", "ROLO CHAPA"],
  ["VIBROACABADORA", "VIBRO ACABADORA", "VIBROACABADORA", ""],
])("%s / %s", (categoria_rdo, tipo, categoria, subTipo) => {
  expect(classificarEquipamento({ categoria_rdo, tipo })).toEqual({ categoria, subTipo });
});

it("não inventa categoria", () => {
  expect(classificarEquipamento({ categoria_rdo: "", tipo: "" })).toBeNull();
  expect(classificarEquipamento({ categoria_rdo: "OUTRA", tipo: "ROLO CHAPA" })).toBeNull();
});
