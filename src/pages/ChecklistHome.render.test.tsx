import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const tables: Record<string, any[]> = {
  equipamentos: [
    { id: "1", frota: "CO02", nome: "SJE7A15", tipo: "CAMINHÃO COMBOIO", status: "ativo" },
    { id: "2", frota: "COMB_GRU", nome: "Comboio GRU", tipo: "CAMINHÃO COMBOIO", status: "ativo" },
  ],
  checklist_items_standard: Array.from({ length: 45 }, (_, i) => ({ id: `i${i}`, equipment_type: "Comboio", item_name: `Item ${i}` })),
  equipment_preop_checklists: [],
};
function builder(table: string) {
  const b: any = {
    select: () => b, eq: () => b, is: () => b, in: () => b, order: () => b, limit: () => b, neq: () => b, gte: () => b, lte: () => b, or: () => b,
    maybeSingle: async () => ({ data: null, error: null }),
    then: (res: any) => res({ data: tables[table] ?? [], error: null }),
  };
  return b;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => builder(t), auth: { getUser: async () => ({ data: { user: null } }) }, storage: { from: () => ({}) } } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ session: { user: { id: "u1" } } }) }));
vi.mock("@/hooks/useUserProfile", () => ({ useUserProfile: () => ({ profile: { company_id: "c1", nome_completo: "Teste" } }) }));
vi.mock("@/hooks/useSmartBack", () => ({ useSmartBack: () => vi.fn() }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ permissions: { is_admin: true } }) }));
vi.mock("@/hooks/useCompanyModules", () => ({ useCompanyModules: () => ({ isSuperAdmin: true }) }));
vi.mock("@/hooks/useOgsReference", () => ({ useOgsReference: () => ({ data: [] }) }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => <select data-testid="sel" value={value} onChange={(e) => onValueChange(e.target.value)}><option value="" />{children}</select>,
  SelectTrigger: () => null, SelectValue: () => null, SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
}));
import ChecklistHome from "./ChecklistHome";

afterEach(cleanup);
describe("ChecklistHome — Comboio", () => {
  it("escolhe Comboio + CO02 e abre a lista de itens", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => { render(<QueryClientProvider client={qc}><MemoryRouter><ChecklistHome /></MemoryRouter></QueryClientProvider>); });
    const btn = await screen.findByRole("button", { name: /Comboio/ });
    await act(async () => { fireEvent.click(btn); });
    const sel = (await screen.findAllByTestId("sel"))[0] as HTMLSelectElement;
    await act(async () => { fireEvent.change(sel, { target: { value: "CO02" } }); });
    await waitFor(() => expect(screen.getByText("Item 0")).toBeInTheDocument());
  });
});
