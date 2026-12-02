import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const st = vi.hoisted(() => ({ cats: [] as any[], perms: { is_admin: false, relatorios_permitidos: null as any } }));
function b(table: string) {
  const o: any = { select: () => o, eq: () => o, order: () => o, limit: () => o, in: () => o,
    maybeSingle: async () => ({ data: st.perms, error: null }),
    then: (r: any) => r({ data: [], error: null }) };
  return o;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => b(t), auth: { getUser: async () => ({ data: { user: { id: "u" } } }) } } }));
vi.mock("@/hooks/useEquipamentoTipos", () => ({ useEquipamentoTipos: () => ({ categorias: st.cats }) }));
vi.mock("@/hooks/useSmartBack", () => ({ useSmartBack: () => vi.fn() }));
vi.mock("@/hooks/useDesktopWorkspace", () => ({ useDesktopWorkspace: () => false }));
vi.mock("@/components/dashboard/AdvancedReports", () => ({ default: () => null }));
import RelatoriosHome from "./RelatoriosHome";

afterEach(cleanup);
const mount = async () => { await act(async () => { render(<MemoryRouter><RelatoriosHome /></MemoryRouter>); }); await act(async () => {}); };
describe("WF Relatórios — card Combustível", () => {
  it("aparece com acesso a todos os tipos (null)", async () => { st.perms = { is_admin: false, relatorios_permitidos: null }; await mount(); expect(screen.getByText("Combustível")).toBeInTheDocument(); });
  it("aparece com permissão combustivel", async () => { st.perms = { is_admin: false, relatorios_permitidos: ["combustivel"] }; await mount(); expect(screen.getByText("Combustível")).toBeInTheDocument(); });
  it("aparece com permissão legada abastecimento", async () => { st.perms = { is_admin: false, relatorios_permitidos: ["abastecimento"] }; await mount(); expect(screen.getByText("Combustível")).toBeInTheDocument(); });
  it("não aparece sem permissão", async () => { st.perms = { is_admin: false, relatorios_permitidos: ["checklist"] }; await mount(); expect(screen.queryByText("Combustível")).toBeNull(); });
});
