import { describe, expect, it } from "vitest";
import { getEnsaiosCpError, qtd } from "./rdoEnsaiosCp";

const base = { ogs_id: "o", data: "2026-12-02", rodovia: "SP-280", sentido: "Oeste", faixa: "03",
  qtd_cps: "", qtd_pendulos: "", qtd_mancha_areia: "", resultado: "pendente" };

describe("qtd", () => {
  it("converte texto em inteiro >= 0", () => {
    expect(qtd("10")).toBe(10); expect(qtd("")).toBe(0); expect(qtd("abc")).toBe(0); expect(qtd(null)).toBe(0);
  });
});

describe("validação de envio", () => {
  it("rascunho só exige OGS e data", () => {
    expect(getEnsaiosCpError({ ...base, ogs_id: "" }, "rascunho")).toMatch(/OGS/);
    expect(getEnsaiosCpError({ ...base, rodovia: "" }, "rascunho")).toBeNull();
  });
  it("envio exige rodovia, faixa, sentido e ao menos uma quantidade", () => {
    expect(getEnsaiosCpError({ ...base, rodovia: "" }, "enviado")).toMatch(/rodovia/);
    expect(getEnsaiosCpError({ ...base, faixa: "" }, "enviado")).toMatch(/faixa/);
    expect(getEnsaiosCpError({ ...base, sentido: "" }, "enviado")).toMatch(/sentido/);
    expect(getEnsaiosCpError(base, "enviado")).toMatch(/quantidade/);
  });
  it("CPs sozinhos não exigem resultado; pêndulo/mancha exigem", () => {
    expect(getEnsaiosCpError({ ...base, qtd_cps: "10" }, "enviado")).toBeNull();
    expect(getEnsaiosCpError({ ...base, qtd_pendulos: "3" }, "enviado")).toMatch(/resultado/);
    expect(getEnsaiosCpError({ ...base, qtd_mancha_areia: "3", resultado: "aprovado" }, "enviado")).toBeNull();
  });
});
