import { describe, expect, it } from "vitest";
import { calcEnsaio, getEnsaiosCpError, novaExtracao, novoEnsaio } from "./rdoEnsaiosCp";

// Valores do laudo real (SP-280, km 67+935, 24/11/2026)
const linha = (diam: string[], pend: string[]) => novoEnsaio({ diam: diam as any, pend: pend as any, posicao: "BD" });

describe("cálculos do laudo mancha de areia / pêndulo", () => {
  it("BD: média 18, área 1017,9, HS 0,98, pêndulo 57", () => {
    const c = calcEnsaio(linha(["18.5", "17.5", "18", "18"], ["56", "56", "57", "58", "59"]));
    expect(c.media).toBe(18); expect(c.area).toBe(1017.9); expect(c.hs).toBe(0.98);
    expect(c.mediaPend).toBe(57); expect(c.classHS).toBe("Média"); expect(c.classVRD).toBe("Rugosa");
  });
  it("Ex: média 18, pêndulo 67 (66,6 arredonda)", () => {
    const c = calcEnsaio(linha(["17,5", "17,5", "18,5", "19"], ["65", "68", "68", "66", "66"]));
    expect(c.media).toBe(18); expect(c.mediaPend).toBe(67);
  });
  it("BE: média 21 (21,4), área 1385,4, HS 0,72, pêndulo 61", () => {
    const c = calcEnsaio(linha(["22", "19.5", "22", "22"], ["62", "62", "61", "60", "60"]));
    expect(c.media).toBe(21); expect(c.area).toBe(1385.4); expect(c.hs).toBe(0.72);
    expect(c.mediaPend).toBe(61); expect(c.classHS).toBe("Fina");
  });
  it("VRD soma a correção; incompleto não calcula", () => {
    expect(calcEnsaio({ ...linha(["18", "18", "18", "18"], ["50", "50", "50", "50", "50"]), correcao: "3" }).vrd).toBe(53);
    expect(calcEnsaio(linha(["18", "", "", ""], [])).media).toBeNull();
  });
});

describe("validação de envio", () => {
  const base = { ogs_id: "o", data: "2026-11-28", rodovia: "SP-280", sentido: "Oeste", faixa: "03",
    extracoes_finalizadas: true, ensaios_finalizados: false, resultado: "pendente", extracoes: [], ensaios: [] };
  it("rascunho só exige OGS e data", () => {
    expect(getEnsaiosCpError({ ...base, ogs_id: "" }, "rascunho")).toMatch(/OGS/);
    expect(getEnsaiosCpError({ ...base, rodovia: "" }, "rascunho")).toBeNull();
  });
  it("envio exige conteúdo, CP com km e ensaio completo", () => {
    expect(getEnsaiosCpError(base, "enviado")).toMatch(/ao menos/);
    expect(getEnsaiosCpError({ ...base, extracoes: [novaExtracao({ numero_cp: "508" })] }, "enviado")).toMatch(/km/);
    expect(getEnsaiosCpError({ ...base, extracoes: [novaExtracao({ numero_cp: "508", km_extracao: "69+144" })] }, "enviado")).toBeNull();
    expect(getEnsaiosCpError({ ...base, ensaios: [novoEnsaio({ posicao: "BD" })] }, "enviado")).toMatch(/diâmetros/);
    const ok = linha(["18", "18", "18", "18"], ["56", "56", "57", "58", "59"]);
    expect(getEnsaiosCpError({ ...base, ensaios: [ok], ensaios_finalizados: true }, "enviado")).toMatch(/resultado/);
    expect(getEnsaiosCpError({ ...base, ensaios: [ok], ensaios_finalizados: true, resultado: "aprovado" }, "enviado")).toBeNull();
  });
});
