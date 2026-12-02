import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const T: Record<string, any[]> = {
  equipment_diaries: [],
  equipment_preop_checklists: [
    { id: "p1", equipment_fleet: "CH04", equipment_type: "Rolo", truck_type: null, operator_name: "CLODOALDO", date: "2026-12-02", period: "diurno", submitted_at: "2026-12-02T10:40:00Z", created_by: "u1" },
    { id: "p2", equipment_fleet: "CO02", equipment_type: "Caminhões", truck_type: "Comboio", operator_name: "JOSE", date: "2026-12-02", period: "diurno", submitted_at: "2026-12-02T11:00:00Z", created_by: "u1" },
  ],
  equipment_preop_checklist_entries: [
    { preop_checklist_id: "p1", status: "ok", item_id: "i1" },
    { preop_checklist_id: "p2", status: "nao_ok", item_id: "i1" },
  ],
  checklist_entries: [],
  checklist_items_standard: [{ id: "i1", item_name: "Freio" }, { id: "a1", item_name: "Extintor" }],
  profiles: [{ user_id: "u1", nome_completo: "Fulano" }],
  abastecimento_area_checklists: [{ id: "ar1", date: "2026-12-01", period: "diurno", responsavel_name: "MARIA", status_final: "conforme", submitted_at: "2026-12-01T10:00:00Z", created_by: "u1" }],
  abastecimento_area_checklist_entries: [{ area_checklist_id: "ar1", status: "ok", item_id: "a1" }],
};
function b(t: string) {
  const o: any = { select: () => o, gte: () => o, lte: () => o, neq: () => o, is: () => o, in: () => o, order: () => o, range: () => o, eq: () => o,
    then: (r: any) => r({ data: T[t] ?? [], error: null }) };
  return o;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => b(t) } }));
vi.mock("@/hooks/useSmartBack", () => ({ useSmartBack: () => vi.fn() }));
vi.mock("@/components/StorageMedia", () => ({ StorageImage: () => null }));
vi.mock("@/lib/checklistPdf", () => ({ gerarChecklistPdf: vi.fn() }));
import RelatorioChecklist from "./RelatorioChecklist";

afterEach(cleanup);
const mount = async () => { await act(async () => { render(<MemoryRouter><RelatorioChecklist /></MemoryRouter>); }); await act(async () => { await new Promise((r) => setTimeout(r, 500)); }); };
describe("Relatório Checklist Pré-Operação", () => {
  it("lista equipamentos, filtra por busca livre e por tipo (Comboio separado)", async () => {
    await mount();
    expect(screen.getByText("CH04")).toBeInTheDocument();
    expect(screen.getByText("CO02")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Buscar por frota/), { target: { value: "clodo" } });
    expect(screen.getByText("CH04")).toBeInTheDocument();
    expect(screen.queryByText("CO02")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/Buscar por frota/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^Comboio/ }));
    expect(screen.queryByText("CH04")).toBeNull();
    expect(screen.getByText("CO02")).toBeInTheDocument();
  });
  it("filtra só os com não conforme", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /Com não conforme/ }));
    expect(screen.queryByText("CH04")).toBeNull();
    expect(screen.getByText("CO02")).toBeInTheDocument();
  });
  it("aba Área de Abastecimento mostra os checklists da área", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /Área de Abastecimento/ }));
    expect(screen.getByText("MARIA", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByText("MARIA", { exact: false }));
    expect(screen.getByText("Extintor")).toBeInTheDocument();
  });
});
