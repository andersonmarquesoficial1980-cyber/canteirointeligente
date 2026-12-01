import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { checklistTypeForEquipment } from "./ChecklistHome";

describe("checklist: só comboio é Comboio", () => {
  it("CO02 e COMB_GRU são Comboio", () => {
    expect(checklistTypeForEquipment({ tipo: "CAMINHÃO COMBOIO", frota: "CO02" })?.itemsType).toBe("Comboio");
    expect(checklistTypeForEquipment({ tipo: "CAMINHÃO COMBOIO", frota: "COMB_GRU" })?.itemsType).toBe("Comboio");
    expect(checklistTypeForEquipment({ tipo: "", frota: "CO03" })?.itemsType).toBe("Comboio");
  });
  it("compressor e container NÃO são Comboio", () => {
    for (const frota of ["COMP011", "COMP022", "CONTAINER-01"]) {
      const r = checklistTypeForEquipment({ tipo: "COMPRESSOR", frota });
      expect(r?.itemsType).not.toBe("Comboio");
    }
  });
});
