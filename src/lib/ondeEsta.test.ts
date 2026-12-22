import { describe, expect, it } from "vitest";
import { diasEntre, erroDataDevolucao, fimDaCobranca, montarOndeEsta } from "./ondeEsta";
import { gravarDevolucao, passaADevolvido } from "./devolucaoEquipamento";

const HOJE = "2026-12-22";
const eq = (frota: string, extra = {}) => ({ id: frota, frota, tipo: "COMPRESSOR", empresa_proprietaria: "VAI LOCAR", categoria_rdo: "PEQUENO PORTE", status: "ativo", ...extra });

describe("montarOndeEsta", () => {
  it("usa o lançamento mais recente e mostra o caminhão só do mesmo dia", () => {
    const [a, b] = montarOndeEsta([eq("COMP1"), eq("COMP2")], [
      { frota: "COMP1", rdo_data: "2026-12-20", rdo_obra: "Rodovia X", rdo_equipes: ["A", "B"], patio_ultima_data: "2026-12-10" },
      { frota: "COMP2", rdo_data: "2026-12-01", rdo_obra: "Rodovia Y", patio_ultima_data: "2026-12-05" },
    ], [{ frota: "comp1", caminhao: "CC01", data: "2026-12-20" }, { frota: "COMP2", caminhao: "CC02", data: "2026-12-01" }], HOJE);
    expect(a).toMatchObject({ local: "Rodovia X", equipes: "A, B", caminhao: "CC01", dias: 2, situacao: "em_uso" });
    expect(b).toMatchObject({ local: "Pátio Central", caminhao: "", dias: 17, situacao: "parado" });
  });
  it("separa nunca lançado, devolvido sem data, devolvido e usado depois de devolvido", () => {
    const uso = (frota: string) => ({ frota, rdo_data: "2026-12-10", rdo_obra: "X" });
    const r = montarOndeEsta([
      eq("A", { data_fim_locacao: "2026-12-01" }), eq("B", { status: "devolvido" }),
      eq("C", { status: "devolvido", data_fim_locacao: "2026-12-10" }), eq("D", { status: "devolvido", data_fim_locacao: "2026-12-09" }),
    ], [uso("B"), uso("C"), uso("D")], [], HOJE);
    expect(r.map((l) => l.situacao)).toEqual(["nunca", "sem_data", "devolvido", "uso_apos"]);
    expect(r[0].dataDevolucao).toBeNull();
  });
});

describe("devolução", () => {
  it("exige data válida e que não seja futura", () => {
    expect(erroDataDevolucao("", HOJE)).toMatch(/Informe/);
    expect(erroDataDevolucao("2026-12-23", HOJE)).toMatch(/futuro/);
    expect(erroDataDevolucao(HOJE, HOJE)).toBe("");
  });
  it("encerra a cobrança na devolução, e só para quem está devolvido", () => {
    expect(fimDaCobranca("2026-12-31", { status: "devolvido", data_fim_locacao: "2026-12-10" })).toBe("2026-12-10");
    expect(fimDaCobranca("2026-12-31", { status: "ativo", data_fim_locacao: "2026-12-10" })).toBe("2026-12-31");
    expect(fimDaCobranca("2026-11-30", { status: "devolvido", data_fim_locacao: "2026-12-10" })).toBe("2026-11-30");
    expect(diasEntre("2026-12-01", "2026-12-10") + 1).toBe(10);
  });
  it("só pede a data quando passa a devolvido", () => {
    expect(passaADevolvido("ativo", "devolvido")).toBe(true);
    expect(passaADevolvido("devolvido", "devolvido")).toBe(false);
    expect(passaADevolvido("ativo", undefined)).toBe(false);
  });
  it("acusa quando o banco não alterou todas as linhas", async () => {
    const cliente = (linhas: unknown[]) => { const q: any = { update: () => q, in: () => q, select: async () => ({ data: linhas, error: null }) }; return { from: () => q }; };
    await expect(gravarDevolucao(cliente([]), ["a"], { data_fim_locacao: HOJE })).rejects.toThrow(/permissão/);
    await expect(gravarDevolucao(cliente([{ id: "a" }]), ["a"], { data_fim_locacao: HOJE })).resolves.toBeUndefined();
  });
});
