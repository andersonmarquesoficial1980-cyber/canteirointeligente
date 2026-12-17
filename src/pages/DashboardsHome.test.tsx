import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const st = vi.hoisted(() => ({ permitidos: null as string[] | null, perfil: "Apontador" as string | null }));
vi.mock("@/integrations/supabase/client", () => {
  const consulta = (tabela: string) => {
    const q: any = { select: () => q, eq: () => q, maybeSingle: async () => (tabela === "profiles"
      ? { data: { role: "user", perfil: st.perfil }, error: null }
      : { data: { is_admin: false, dashboards_permitidos: st.permitidos }, error: null }) };
    return q;
  };
  return { supabase: { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: consulta } };
});
vi.mock("@/hooks/useCompanyModules", () => ({ useCompanyModules: () => ({ isSuperAdmin: false, loading: false }) }));
import DashboardsHome from "./DashboardsHome";
import { DASHBOARD_GROUPS, DASHBOARDS_RESTRITOS, alternarDashboard, dashboardMarcado } from "@/config/dashboards";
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

describe("Dashboard restrito: Conferência de Ponto", () => {
  it("é o único restrito e tem rota própria, separada de Gestão de Pessoas", () => {
    expect([...DASHBOARDS_RESTRITOS]).toEqual(["conferencia_ponto"]);
    const item = DASHBOARD_GROUPS.flatMap((g) => g.items).find((i) => i.id === "conferencia_ponto")!;
    expect(item.route).toBe("/dashboards/conferencia-ponto");
  });

  it("acesso só por concessão nominal; 'todos' (null) e acesso a Pessoas não bastam", () => {
    expect(podeVerDashboard("conferencia_ponto", null)).toBe(false);
    expect(podeVerDashboard("conferencia_ponto", ["pessoas"])).toBe(false);
    expect(podeVerDashboard("conferencia_ponto", ["conferencia_ponto"])).toBe(true);
    expect(podeVerDashboard("pessoas", ["conferencia_ponto"])).toBe(false);
    // quem já lê o ponto no banco (RH) mantém, salvo lista explícita sem o item; superadmin sempre
    expect(podeVerDashboard("conferencia_ponto", null, { leitorPonto: true })).toBe(true);
    expect(podeVerDashboard("conferencia_ponto", ["obras"], { leitorPonto: true })).toBe(false);
    expect(podeVerDashboard("conferencia_ponto", [], { superAdmin: true })).toBe(true);
  });

  it("tela de permissões: 'Todos' não marca o restrito; marcar a partir de 'Todos' não concede restritos por tabela", () => {
    expect(dashboardMarcado("conferencia_ponto", null)).toBe(false);
    expect(dashboardMarcado("obras", null)).toBe(true);
    const soObrasDesmarcado = alternarDashboard(null, "obras", false);
    expect(soObrasDesmarcado).not.toContain("obras");
    expect(soObrasDesmarcado).not.toContain("conferencia_ponto");
    const comPonto = alternarDashboard(null, "conferencia_ponto", true);
    expect(comPonto).toContain("conferencia_ponto");
    expect(comPonto).toContain("pessoas");
    expect(alternarDashboard(comPonto, "conferencia_ponto", false)).not.toContain("conferencia_ponto");
  });

  it("hub: com 'todos' o card não aparece para perfil sem RH; com concessão nominal aparece", async () => {
    st.permitidos = null; st.perfil = "Apontador";
    const r1 = mount();
    await screen.findAllByRole("button", { name: "Ver Dashboard" });
    expect(screen.queryByText("Conferência de Ponto")).toBeNull();
    expect(screen.getByText("Gestão de Pessoas")).toBeInTheDocument();
    r1.unmount();
    st.permitidos = ["conferencia_ponto"];
    mount();
    expect(await screen.findByText("Conferência de Ponto")).toBeInTheDocument();
    expect(screen.queryByText("Gestão de Pessoas")).toBeNull();
  });

  it("hub: perfil de RH com 'todos' continua vendo o card", async () => {
    st.permitidos = null; st.perfil = "RH";
    mount();
    expect(await screen.findByText("Conferência de Ponto")).toBeInTheDocument();
    st.perfil = "Apontador";
  });
});
