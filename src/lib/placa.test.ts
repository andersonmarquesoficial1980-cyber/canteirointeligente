import { describe, expect, it } from "vitest";
import { placaParaExibir } from "./placa";

describe("placaParaExibir", () => {
  it("mostra placa do padrão antigo com hífen e Mercosul sem hífen", () => {
    expect(placaParaExibir({ frota: "CB013", placa: "fge3998" })).toBe("FGE-3998");
    expect(placaParaExibir({ frota: "CB018", placa: "ABC-1D23" })).toBe("ABC1D23");
  });
  it("ignora códigos internos gravados no campo placa", () => {
    expect(placaParaExibir({ frota: "SERRA01", placa: "SERRA-CBUQ01" })).toBeNull();
    expect(placaParaExibir({ frota: "BQ01 - COP", placa: "BQ01 - COP" })).toBeNull();
    expect(placaParaExibir({ frota: "RT28", placa: "RT28" })).toBeNull();
  });
  it("não repete quando a frota já é a placa, nem inventa placa vazia", () => {
    expect(placaParaExibir({ frota: "PUR9775", placa: "PUR-9775" })).toBeNull();
    expect(placaParaExibir({ frota: "CB016", placa: null })).toBeNull();
    expect(placaParaExibir({ frota: "CB016", placa: "  " })).toBeNull();
  });
});
