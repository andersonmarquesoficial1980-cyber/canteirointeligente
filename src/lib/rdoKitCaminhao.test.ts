import { describe, expect, it } from "vitest";
import { ausenciasGravaveis, kitPendente, ligarAoCaminhao, montarKits, situacaoDoKit, usadosEmOutroRdo, type LinhaHistorico } from "./rdoKitCaminhao";
import { montarLinhasRdo } from "./rdoLinhas";

const cam = (rdo_id: string, frota: string, data = "2026-01-01"): LinhaHistorico => ({ rdo_id, data, frota, categoria: "VEÍCULOS EM GERAL", sub_tipo: "CAMINHÃO CARROCERIA" });
const peq = (rdo_id: string, frota: string, data = "2026-01-01", caminhao_frota: string | null = null): LinhaHistorico => ({ rdo_id, data, frota, categoria: "PEQUENO PORTE", tipo: "COMPRESSOR", caminhao_frota });
const juntos = (frota: string, caminhao: string, n: number, p = "r") => Array.from({ length: n }, (_, i) => [cam(`${p}${i}`, caminhao), peq(`${p}${i}`, frota)]).flat();
const linha = (o: object) => ({ frota: "", categoria: "", subTipo: "", tipo: "", nome: "", empresa_dona: "", caminhao: "", ...o }) as any;
const CC01 = linha({ frota: "CC01", categoria: "VEÍCULOS EM GERAL", subTipo: "CAMINHÃO CARROCERIA" });
const CC02 = { ...CC01, frota: "CC02" };
const comp = (o = {}) => linha({ frota: "COMP1", categoria: "PEQUENO PORTE", tipo: "COMPRESSOR", ...o });
const item = (o = {}) => ({ frota: "COMP1", tipo: "COMPRESSOR", nome: "", empresa_dona: "", confirmado: true, outros: [], ...o });

describe("montarKits", () => {
  it("sugere o caminhão com quem mais andou, sem tratar como confirmado", () => {
    const kits = montarKits([...juntos("COMP1", "CC01", 4), ...juntos("COMP1", "CC02", 1, "x")], ["comp1 "]);
    expect(kits.get("CC01")).toMatchObject([{ frota: "COMP1", confirmado: false }]);
    expect(kits.has("CC02")).toBe(false);
  });
  it("em empate, aparece nos dois caminhões e diz qual é o outro", () => {
    const h = [1, 2, 3].flatMap((i) => [cam(`r${i}`, "CC01"), cam(`r${i}`, "CC02"), peq(`r${i}`, "COMP1")]);
    const kits = montarKits(h, ["COMP1"]);
    expect(kits.get("CC01")![0].outros).toEqual(["CC02"]);
    expect(kits.get("CC02")![0].outros).toEqual(["CC01"]);
  });
  it("não sugere com pouca repetição, sem maioria ou fora do cadastro ativo", () => {
    expect(montarKits(juntos("COMP1", "CC01", 2), ["COMP1"]).size).toBe(0);
    expect(montarKits([...juntos("COMP1", "CC01", 3), ...juntos("COMP1", "CC02", 3, "x")], ["COMP1"]).size).toBe(0);
    expect(montarKits(juntos("COMP1", "CC01", 5), []).size).toBe(0);
  });
  it("o último caminhão confirmado vence o histórico", () => {
    const kits = montarKits([...juntos("COMP1", "CC01", 9), peq("a", "COMP1", "2026-01-05", "CC01"), peq("b", "COMP1", "2026-01-06", "CC02")], ["COMP1"]);
    expect([...kits.keys()]).toEqual(["CC02"]);
    expect(kits.get("CC02")![0].confirmado).toBe(true);
  });
  it("item que saiu do kit não volta, nem como sugestão, até ser escolhido de novo", () => {
    const aus = (motivo: string) => ({ ...cam("s", "CC01", "2026-01-06"), ausencias: [{ tipo: "COMP1", motivo, frota: "COMP1", caminhao: "CC01" }] });
    const h = [...juntos("COMP1", "CC01", 9), peq("a", "COMP1", "2026-01-05", "CC01")];
    expect(montarKits([...h, aus("Saiu do kit")], ["COMP1"]).size).toBe(0);
    expect(montarKits([...h, aus("Ficou na obra")], ["COMP1"]).get("CC01")![0].confirmado).toBe(true);
    expect(montarKits([...h, aus("Saiu do kit"), peq("b", "COMP1", "2026-01-07", "CC01")], ["COMP1"]).get("CC01")![0].confirmado).toBe(true);
  });
});

describe("kit no RDO", () => {
  const kits = new Map([["CC01", [item()]]]);
  it("liga a linha já lançada em vez de repetir, e cria a que falta", () => {
    const r = ligarAoCaminhao([CC01, comp()], "CC01", [item(), item({ frota: "ROMP2" })], () => linha({ id: "n" }));
    expect(r.map((e) => [e.frota, e.caminhao])).toEqual([["CC01", ""], ["COMP1", "CC01"], ["ROMP2", "CC01"]]);
  });
  it("não mostra neste caminhão o que veio em outro; mostra o que foi ligado à mão", () => {
    expect(situacaoDoKit("CC01", [item()], [CC01, CC02, comp({ caminhao: "CC02" })], [])).toEqual([]);
    expect(situacaoDoKit("CC02", [], [CC02, comp({ caminhao: "CC02" })], [])).toMatchObject([{ frota: "COMP1", presente: true }]);
  });
  it("cobra motivo só do que já foi confirmado, com o caminhão no RDO", () => {
    expect(kitPendente(kits, [CC01], [])).toEqual(["COMP1 (CC01)"]);
    expect(kitPendente(kits, [], [])).toEqual([]);
    expect(kitPendente(kits, [CC01, comp()], [])).toEqual([]);
    expect(kitPendente(kits, [CC01, CC02, comp({ caminhao: "CC02" })], [])).toEqual([]);
    expect(kitPendente(kits, [CC01], [{ tipo: "x", motivo: "Ficou na obra", frota: "COMP1", caminhao: "CC01" }])).toEqual([]);
    expect(kitPendente(new Map([["CC01", [item({ confirmado: false })]]]), [CC01], [])).toEqual([]);
  });
  it("não grava motivo que deixou de valer e mantém as justificativas por tipo", () => {
    const tipo = { tipo: "ROLO", motivo: "quebrado" };
    const falta = { tipo: "COMP1", motivo: "Devolvido", frota: "COMP1", caminhao: "CC01" };
    expect(ausenciasGravaveis([tipo, falta, { tipo: "BOBCAT", motivo: " " }], [CC01])).toEqual([tipo, falta]);
    expect(ausenciasGravaveis([tipo, falta], [CC01, comp()])).toEqual([tipo]);
    expect(ausenciasGravaveis([tipo, falta], [])).toEqual([tipo]);
  });
  it("avisa só dos pequenos lançados em outro RDO", () => {
    const uso = (frota: string) => ({ frota, obra: "100", equipe: "", turno: "" });
    expect(usadosEmOutroRdo([CC01, comp()], [uso("CC01"), uso("comp1"), uso("ROMP2")])).toEqual([uso("comp1")]);
  });
});

describe("gravação", () => {
  const gravar = (equipamentos: any[]) => montarLinhasRdo("r", "c", { tipoRdo: "CAUQ", equipamentos })[0].linhas;
  it("grava o caminhão só nos pequenos e só se ele estiver no RDO", () => {
    expect(gravar([CC01, comp({ caminhao: "cc01" })]).map((l) => l.caminhao_frota)).toEqual([null, "CC01"]);
    expect(gravar([CC02, comp({ caminhao: "CC01" })]).every((l) => !("caminhao_frota" in l))).toBe(true);
  });
  it("o mesmo equipamento em dois caminhões não vira duas linhas, que o banco recusaria", () => {
    expect(gravar([CC01, CC02, comp({ caminhao: "CC01" }), comp({ caminhao: "CC02" })])).toHaveLength(3);
  });
});
