import { describe, expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import DashboardsHome, { DASHBOARD_GROUPS } from "./DashboardsHome";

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
  it("abre o dashboard escolhido", () => {
    mount();
    expect(screen.getByRole("heading", { name: /WF Dashboards/ })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Ver Dashboard" })[0]);
    expect(screen.getByTestId("route").textContent).toBe(DASHBOARD_GROUPS[0].items[0].route);
  });
});
