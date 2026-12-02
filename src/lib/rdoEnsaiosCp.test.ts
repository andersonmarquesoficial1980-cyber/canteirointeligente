import { describe, expect, it } from "vitest";
import { getEnsaiosCpError, qtd } from "./rdoEnsaiosCp";

const base = { ogs_id: "o", data: "2026-12-02", status_dia: "Trabalhou", motivo_cancelamento: "", rodovia: "SP-280", sentido: "Oeste", faixa: "03",
  qtd_planejada_cp: "", justificativa_qtd_cp: "", qtd_cps: "", qtd_pendulos: "", qtd_mancha_areia: "", resultado: "pendente" };

describe("qtd", () => {
  it("converte texto em inteiro >= 0", () => {
    expect(qtd("10")).toBe(10); expect(qtd("")).toBe(0); expect(qtd("abc")).toBe(0); expect(qtd(null)).toBe(0);
  });
});

describe("validação de envio", () => {
  it("rascunho só exige OGS e data", () => {
    expect(getEnsaiosCpError({ ...base, ogs_id: "" }, "rascunho")).toMatch(/OGS/);
    expect(getEnsaiosCpError({ ...base, rodovia: "", status_dia: "Cancelou" }, "rascunho")).toBeNull();
  });
  it("Trabalhou exige rodovia, faixa, sentido e ao menos uma quantidade", () => {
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
  it("abaixo do planejado exige justificativa; atingido não", () => {
    const f = { ...base, qtd_planejada_cp: "10", qtd_cps: "7" };
    expect(getEnsaiosCpError(f, "enviado")).toMatch(/planejada/);
    expect(getEnsaiosCpError({ ...f, justificativa_qtd_cp: "Chuva à tarde" }, "enviado")).toBeNull();
    expect(getEnsaiosCpError({ ...base, qtd_planejada_cp: "10", qtd_cps: "10" }, "enviado")).toBeNull();
    expect(getEnsaiosCpError({ ...base, qtd_planejada_cp: "10", qtd_cps: "12" }, "enviado")).toBeNull();
  });
  it("Cancelou exige motivo; Folga e Disposição só registram o dia", () => {
    const c = { ...base, status_dia: "Cancelou", rodovia: "", faixa: "", sentido: "" };
    expect(getEnsaiosCpError(c, "enviado")).toMatch(/motivo/);
    expect(getEnsaiosCpError({ ...c, motivo_cancelamento: "Laboratório sem equipe" }, "enviado")).toBeNull();
    expect(getEnsaiosCpError({ ...c, status_dia: "Folga" }, "enviado")).toBeNull();
    expect(getEnsaiosCpError({ ...c, status_dia: "Disposição" }, "enviado")).toBeNull();
  });
});
