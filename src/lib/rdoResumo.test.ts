import { describe, expect, it } from "vitest";
import { resumoDados, resumoEquipamentos, resumoEquipe, resumoLinhas, resumoTerceirizados } from "./rdoResumo";

describe("resumo dos blocos do RDO", () => {
  it("só marca pronto quando não há linha incompleta", () => {
    const base = { um: "nota", varios: "notas", obrigatorios: ["nf", "placa"] as ("nf" | "placa")[], exigido: true };
    expect(resumoLinhas([{ id: "a", nf: "", placa: "" }], base).estado).toBe("pendente");
    expect(resumoLinhas([{ id: "a", nf: "1", placa: "" }], base)).toEqual({ texto: "1 nota · 1 incompleta", estado: "pendente" });
    expect(resumoLinhas([{ id: "a", nf: "1", placa: "X" }], base)).toEqual({ texto: "1 nota", estado: "ok" });
    expect(resumoLinhas([{ id: "a", nf: "", placa: "" }], { ...base, exigido: false }).estado).toBe("neutro");
  });
  it("equipamentos: padrão da equipe pendente vence a contagem", () => {
    const e = [{ categoria: "BOBCAT", frota: "B1" }, { categoria: "BOBCAT", frota: "" }];
    expect(resumoEquipamentos(e, false)).toEqual({ texto: "1 equipamento · 1 incompleto", estado: "pendente" });
    expect(resumoEquipamentos([e[0]], false, ["ROLO PNEU"]).texto).toBe("Falta conferir: ROLO PNEU");
    expect(resumoEquipamentos([], true).estado).toBe("ok");
  });
  it("conta pessoas dentro de cada função", () => {
    expect(resumoEquipe([{ funcao: "RASTELEIRO", nome: "A|||B" }], false)).toEqual({ texto: "2 pessoas", estado: "ok" });
    expect(resumoEquipe([{ funcao: "RASTELEIRO", nome: "" }], false).estado).toBe("pendente");
  });
  it("lista os dados que faltam e exige terceirizado só quando pedido", () => {
    expect(resumoDados([{ nome: "OGS", valor: "", exigido: true }, { nome: "Turno", valor: "", exigido: false }]).texto).toBe("Falta: OGS");
    expect(resumoTerceirizados([{ empresa_id: "", funcionario_ids: [] }], false, false).estado).toBe("neutro");
    expect(resumoTerceirizados([{ empresa_id: "e", funcionario_ids: [] }], false, true).estado).toBe("pendente");
  });
});
