import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const st = vi.hoisted(() => ({ itensQuery: 0 }));
vi.mock("@/hooks/useUserProfile", () => ({ useUserProfile: () => ({ profile: { company_id: "c1" } }) }));
vi.mock("@/components/StorageMedia", () => ({ StorageImage: (p: any) => <img alt={p.alt} src={p.src} /> }));
vi.mock("@/integrations/supabase/client", () => {
  const dados: Record<string, any[]> = {
    equipment_preop_checklists: [{ id: "p1", date: "2026-12-03", period: "diurno", equipment_fleet: "RT103", equipment_type: "x", truck_type: null, operator_name: "SAMUEL", ogs_number: "2536",
      equipment_preop_checklist_entries: [{ status: "ok", item_id: "i1" }, { status: "nao_ok", item_id: "i2" }] }],
    abastecimento_area_checklists: [], sst_inspections: [],
    equipment_preop_checklist_entries: [
      { item_id: "i1", status: "ok", observation: null, photo_url: null },
      { item_id: "i2", status: "nao_ok", observation: "pneu careca", photo_url: "http://x/foto.jpg" },
    ],
    checklist_items_standard: [{ id: "i1", item_name: "Buzina" }, { id: "i2", item_name: "Pneus" }],
  };
  const from = (t: string) => {
    if (t === "equipment_preop_checklist_entries") st.itensQuery += 1;
    const q: any = { select: () => q, eq: () => q, is: () => q, gte: () => q, lte: () => q, order: () => q, in: () => q, range: () => q,
      then: (res: any) => res({ data: dados[t] ?? [], error: null }) };
    return q;
  };
  return { supabase: { from, auth: { getUser: async () => ({ data: { user: null } }) } } };
});
vi.mock("recharts", () => { const C = ({ children }: any) => <div>{children}</div>; return { ResponsiveContainer: C, BarChart: C, Bar: C, CartesianGrid: C, Legend: C, Tooltip: C, XAxis: C, YAxis: C }; });
vi.mock("@/hooks/useSmartBack", () => ({ useSmartBack: () => () => {} }));
import DashboardChecklists from "./DashboardChecklists";

describe("Dashboard Checklists — expandir itens", () => {
  it("carrega os itens só ao expandir e mostra não conformes primeiro, com observação e foto", async () => {
    render(<MemoryRouter><DashboardChecklists /></MemoryRouter>);
    const btn = await screen.findByRole("button", { name: /Expandir itens de RT103/ });
    expect(st.itensQuery).toBe(0);
    fireEvent.click(btn);
    const lista = await screen.findByRole("list", { name: /Itens do checklist de RT103/ });
    await waitFor(() => expect(lista.querySelectorAll("li")).toHaveLength(2));
    const itens = Array.from(lista.querySelectorAll("li")).map((li) => li.textContent);
    expect(itens[0]).toContain("Pneus");
    expect(itens[0]).toContain("pneu careca");
    expect(itens[1]).toContain("Buzina");
    expect(screen.getByAltText("Foto da não conformidade")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Recolher itens de RT103/ }));
    expect(screen.queryByRole("list", { name: /Itens do checklist/ })).toBeNull();
  });
});
