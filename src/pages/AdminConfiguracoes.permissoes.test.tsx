import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/hooks/useDesktopWorkspace", () => ({ useDesktopWorkspace: () => true }));
vi.mock("@/hooks/useIsAdmin", () => ({ useIsAdmin: () => ({ isAdmin: true, loading: false }) }));
vi.mock("@/hooks/usePermissions", () => {
  const value = { permissions: { is_admin: false }, loading: false };
  return { usePermissions: () => value };
});
vi.mock("@/hooks/useCompanyModules", () => ({ useCompanyModules: () => ({ isSuperAdmin: false, loading: false }) }));
vi.mock("@/components/admin/PermissoesManager", () => ({
  default: ({ limitado }: { limitado?: boolean }) => <p>{limitado ? "Tela limitada" : "Tela completa"}</p>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const areas = ["ogs", "permissoes"];
  const results: Record<string, unknown> = {
    profiles: { company_id: "c1" },
    user_admin_panel_access: { can_access_panel: true, allowed_sections: areas },
    user_admin_roles: [{ role_id: "r1" }],
    user_admin_permissions: areas.map((a) => ({ resource: `admin_section.${a}`, action: "manage" })),
  };
  return { supabase: {
    rpc: state.rpc,
    auth: { getUser: async () => ({ data: { user: { id: "u1", email: "setor@empresa.com" } } }), signOut: vi.fn() },
    from: (table: string) => {
      const result = { data: results[table] ?? [], error: null };
      const query: Record<string, unknown> = { then: (ok: (r: unknown) => void) => Promise.resolve(result).then(ok) };
      ["select", "eq", "or", "order", "in", "limit", "maybeSingle"].forEach((m) => { query[m] = () => query; });
      return query;
    },
  } };
});
import AdminConfiguracoes from "./AdminConfiguracoes";

const mount = () => render(
  <MemoryRouter initialEntries={["/admin/configuracoes?section=permissoes"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <AdminConfiguracoes />
  </MemoryRouter>,
);
afterEach(() => { cleanup(); state.rpc.mockReset(); });

it("abre a aba Permissões limitada quando o banco confirma o acesso", async () => {
  state.rpc.mockResolvedValue({ data: true, error: null });
  mount();
  expect(await screen.findByText("Tela limitada", {}, { timeout: 10000 })).toBeInTheDocument();
  expect(state.rpc).toHaveBeenCalledWith("wf_permissoes_delegado");
}, 15000);

it("mantém a aba escondida enquanto a regra não existe no banco", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.rpc.mockResolvedValue({ data: null, error: { message: "função não encontrada" } });
  mount();
  expect((await screen.findAllByRole("button", { name: /OGS/ }, { timeout: 10000 })).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "Permissões" })).toBeNull();
  expect(screen.queryByText(/^Tela /)).toBeNull();
}, 15000);
