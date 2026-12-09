import { describe, expect, it } from "vitest";
import { ehMacarico } from "./macarico";

describe("ehMacarico", () => {
  it("reconhece o tipo com ou sem acento e em qualquer caixa", () => {
    expect(ehMacarico({ tipo: "MAÇARICO" })).toBe(true);
    expect(ehMacarico({ tipo: "Maçarico" })).toBe(true);
    expect(ehMacarico({ tipo: " MACARICO " })).toBe(true);
  });
  it("não pega o caminhão espargidor nem tipo vazio", () => {
    expect(ehMacarico({ tipo: "CAMINHÃO ESPARGIDOR" })).toBe(false);
    expect(ehMacarico({ tipo: null })).toBe(false);
    expect(ehMacarico({})).toBe(false);
  });
});
