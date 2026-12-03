import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { porDiaOrigem, porOrigemResultado, resumoChk, topItensNc, topRefNc, type ChecklistLinha } from "./checklistsDash";

const l = (o: Partial<ChecklistLinha>): ChecklistLinha => ({ id: "1", rawId: "1", origem: "equipamento", data: "2026-12-01", turno: "diurno", ref: "CE01", tipo: "x", responsavel: "A", ogs: "", total: 10, ok: 10, nc: 0, na: 0, itensNc: [], ...o });

describe("agregação de checklists", () => {
  const linhas = [
    l({ id: "1" }),
    l({ id: "2", ref: "CE02", ok: 8, nc: 2, itensNc: ["i1", "i2"] }),
    l({ id: "3", origem: "comboio", ref: "CB01", ok: 9, nc: 1, itensNc: ["i1"], data: "2026-12-02" }),
    l({ id: "4", origem: "area", ref: "Área de Abastecimento" }),
  ];
  it("resume totais e % de não conformidade", () => {
    const r = resumoChk(linhas);
    expect(r).toMatchObject({ total: 4, conformes: 2, comNc: 2, itensNc: 3, equipamentos: 3 });
    expect(r.pctNc).toBe(50);
  });
  it("agrupa por dia, origem e item reprovado", () => {
    expect(porDiaOrigem(linhas)).toEqual([{ data: "2026-12-01", equipamento: 2, area: 1 }, { data: "2026-12-02", comboio: 1 }]);
    expect(porOrigemResultado(linhas).find((x) => x.origem === "equipamento")).toMatchObject({ conformes: 1, naoConformes: 1 });
    expect(topItensNc(linhas, { i1: "Freio" })[0]).toEqual({ nome: "Freio", qtd: 2 });
    expect(topRefNc(linhas).map((x) => x.nome).sort()).toEqual(["CB01", "CE02"]);
  });
});
