import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const db = vi.hoisted(() => ({ calls: [] as unknown[], data: {} as Record<string, unknown[]> }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "dono", email: "anderson@fremix.workflux.app" } }, error: null }) },
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      db.calls.push(call);
      const q: Record<string, unknown> = {};
      ["eq", "in", "order", "or"].forEach((m) => { q[m] = (...a: unknown[]) => { call.filters.push([m, ...a]); return q; }; });
      ["upsert", "insert", "update", "delete"].forEach((m) => { q[m] = (payload: unknown) => { call.op = m; call.payload = payload; return q; }; });
      q.select = () => q;
      q.maybeSingle = async () => ({ data: { company_id: "c1" }, error: null });
      // Reproduz o PostgREST: .eq(company_id) não traz linhas com company_id nulo.
      q.then = (ok: (v: unknown) => unknown) => {
        const onlyCompany = call.filters.some((f) => f[0] === "eq" && f[1] === "company_id");
        const rows = (db.data[table] || []) as { company_id?: string | null }[];
        return Promise.resolve({ data: onlyCompany ? rows.filter((r) => r.company_id === "c1") : rows, error: null }).then(ok);
      };
      return q;
    },
  },
}));
import AdminRolesPage from "./AdminRolesPage";

const calls = () => db.calls as Call[];
const writes = (table: string) => calls().filter((c) => c.table === table && c.op !== "select");

beforeEach(() => {
  db.calls = [];
  db.data = {
    profiles: [{ user_id: "u1", email: "u1@x.com", nome_completo: "Fulano", company_id: "c1" }],
    admin_roles: [{ id: "r1", name: "RDO_Admin", company_id: null, active: true, is_system_role: true }],
    admin_permissions: [
      { id: "p1", role_id: "r1", resource: "admin_section.ogs", action: "manage", company_id: null },
    ],
    user_admin_roles: [],
    user_admin_panel_access: [],
    user_admin_permissions: [
      { user_id: "u1", company_id: "c1", resource: "admin_section.abastecimento_lancamentos", action: "edit" },
    ],
  };
});
afterEach(cleanup);

describe("Atribuições do Admin Roles", () => {
  it("perfil rápido grava permissões no usuário e não apaga as especiais", async () => {
    const view = render(<AdminRolesPage />);
    await screen.findByText("Fulano");
    fireEvent.change(view.container.querySelector("select")!, { target: { value: "rdo" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar perfil" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar Acessos" }));

    await waitFor(() => expect(writes("user_admin_panel_access")).toHaveLength(1));
    const perms = writes("user_admin_permissions");
    expect(perms.map((c) => c.op)).toEqual(["upsert"]);
    const saved = (perms[0].payload as { resource: string; action: string }[]).map((r) => `${r.resource}:${r.action}`);
    expect(saved).toContain("admin_section.ogs:manage");
    expect(saved).toContain("admin_section.tipos_servico:view");
    expect((writes("user_admin_panel_access")[0].payload as { allowed_sections: string[] }).allowed_sections).toContain("tipos_servico");
  });

  it("desmarcar uma área a remove de fato", async () => {
    db.data.user_admin_roles = [{ user_id: "u1", employee_id: "u1", role_id: "r1", company_id: "c1", is_active: true }];
    db.data.user_admin_panel_access = [{ user_id: "u1", company_id: "c1", can_access_panel: true, allowed_sections: ["ogs", "materiais"] }];
    db.data.user_admin_permissions = ["ogs", "materiais"].map((s) => ({ user_id: "u1", company_id: "c1", resource: `admin_section.${s}`, action: "view" }));
    render(<AdminRolesPage />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Materiais" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar Acessos" }));

    await waitFor(() => expect(writes("user_admin_panel_access")).toHaveLength(1));
    expect((writes("user_admin_panel_access")[0].payload as { allowed_sections: string[] }).allowed_sections).toEqual(["ogs"]);
    const perms = writes("user_admin_permissions");
    expect(perms.map((c) => c.op)).toEqual(["delete"]);
    expect(perms[0].filters).toContainEqual(["in", "resource", ["admin_section.materiais"]]);
  });
});
