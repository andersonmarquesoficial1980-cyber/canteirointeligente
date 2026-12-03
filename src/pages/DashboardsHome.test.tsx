import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const st = vi.hoisted(() => ({ permitidos: null as string[] | null }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { is_admin: false, dashboards_permitidos: st.permitidos }, error: null }) };
  return { supabase: { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => q } };
});
vi.mock("@/hooks/useCompanyModules", () => ({ useCompanyModules: () => ({ isSuperAdmin: false, loading: false }) }));
import DashboardsHome from "./DashboardsHome";
import { DASHBOARD_GROUPS } from "@/config/dashboards";
import { podeVerDashboard } from "@/hooks/useDashboardsAcesso";

const Probe = () => <span data-testid="route">{useLocation().pathname}</span>;
const mount = () => render(
  <MemoryRouter initialEntries={["/dashboards"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <DashboardsHome /><Probe />
  </MemoryRouter>,
);

describe("WF Dashboards (hub)", () => {
  it("lista todos os dashboards sob /dashboards/* sem rotas duplicadas", () => {
    const rotas = DASHBOARD_GROUPS.flatMap((g) => g.items.map((i) => i.route));
    expect(new Set(rotas).size).toBe(rotas.length);
    expect(rotas.every((r) => r.startsWith("/dashboards/"))).toBe(true);
    expect(rotas).toContain("/dashboards/combustivel");
  });
  it("abre o dashboard escolhido", async () => {
    st.permitidos = null;
    mount();
    await screen.findAllByRole("button", { name: "Ver Dashboard" });
    expect(screen.getByRole("heading", { name: /WF Dashboards/ })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Ver Dashboard" })[0]);
    expect(screen.getByTestId("route").textContent).toBe(DASHBOARD_GROUPS[0].items[0].route);
  });
  it("mostra só os dashboards liberados e esconde grupos vazios", async () => {
    st.permitidos = ["combustivel"];
    mount();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Ver Dashboard" })).toHaveLength(1));
    expect(screen.getByText("Combustível")).toBeInTheDocument();
    expect(screen.queryByText("Obras & RDOs")).toBeNull();
    expect(screen.queryByRole("region", { name: "Obras" })).toBeNull();
  });
  it("avisa quando nenhum dashboard está liberado", async () => {
    st.permitidos = [];
    mount();
    expect(await screen.findByText(/nenhum dashboard liberado/i)).toBeInTheDocument();
  });
  it("regra: null = todos, [] = nenhum, lista = só os listados", () => {
    expect(podeVerDashboard("obras", null)).toBe(true);
    expect(podeVerDashboard("obras", [])).toBe(false);
    expect(podeVerDashboard("obras", ["obras"])).toBe(true);
    expect(podeVerDashboard("frota", ["obras"])).toBe(false);
  });
});
