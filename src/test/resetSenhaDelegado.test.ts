import { describe, expect, it } from "vitest";
import type { AdminActor } from "../../supabase/functions/_shared/adminTargetGuard";
import { guardaAlvoDelegado, podeResetarSenhas } from "../../supabase/functions/_shared/resetSenhaDelegado";

type Row = Record<string, unknown>;
const ator = (userId: string, extra: Partial<AdminActor> = {}): AdminActor =>
  ({ userId, email: `${userId}@empresa.com`, role: "user", companyId: "c1", hasSuperAdminRole: false, ...extra });
const setor = ator("setor");
const comum = ator("comum");

function banco(extra: Record<string, Row[]> = {}, falha?: string) {
  const tabelas: Record<string, Row[]> = {
    user_admin_permissions: [{ user_id: "setor", company_id: "c1", resource: "admin_section.usuarios", action: "manage" }],
    user_admin_panel_access: [{ user_id: "setor", company_id: "c1", can_access_panel: true, allowed_sections: ["usuarios"] }],
    user_admin_roles: [{ user_id: "setor", employee_id: "setor", company_id: "c1", is_active: true }],
    profiles: [{ user_id: "comum", role: "user", perfil: "Usuário" }],
    user_permissions: [{ user_id: "comum", is_admin: false, dashboards_permitidos: null }],
    user_roles: [],
    ...extra,
  };
  return { from: (tabela: string) => {
    let linhas = tabelas[tabela];
    const q = {
      select: () => q,
      eq: (coluna: string, valor: unknown) => { linhas = linhas.filter((l) => l[coluna] === valor); return q; },
      or: (filtro: string) => {
        const id = filtro.split(".").pop();
        linhas = linhas.filter((l) => l.user_id === id || l.employee_id === id);
        return q;
      },
      then: (ok: (r: unknown) => unknown, erro: (e: unknown) => unknown) =>
        Promise.resolve(tabela === falha ? { data: null, error: { message: "falha" } } : { data: linhas, error: null }).then(ok, erro),
    };
    return q;
  } };
}

describe("quem pode trocar senhas como admin de setor", () => {
  it("aceita Usuários com Gerenciar", async () => {
    expect(await podeResetarSenhas(banco(), setor)).toBe(true);
  });
  it.each<[string, Record<string, Row[]>]>([
    ["só com Ver", { user_admin_permissions: [{ user_id: "setor", company_id: "c1", resource: "admin_section.usuarios", action: "view" }] }],
    ["só com Gerenciar em outra área", { user_admin_permissions: [{ user_id: "setor", company_id: "c1", resource: "admin_section.permissoes", action: "manage" }] }],
    ["com o painel desligado", { user_admin_panel_access: [{ user_id: "setor", company_id: "c1", can_access_panel: false, allowed_sections: ["usuarios"] }] }],
    ["com a área desmarcada", { user_admin_panel_access: [{ user_id: "setor", company_id: "c1", can_access_panel: true, allowed_sections: ["ogs"] }] }],
    ["com papel inativo", { user_admin_roles: [{ user_id: "setor", company_id: "c1", is_active: false }] }],
    ["com concessão de outra empresa", { user_admin_permissions: [{ user_id: "setor", company_id: "c2", resource: "admin_section.usuarios", action: "manage" }] }],
  ])("recusa %s", async (_nome, extra) => {
    expect(await podeResetarSenhas(banco(extra), setor)).toBe(false);
  });
  it("não libera se a leitura falhar", async () => {
    await expect(podeResetarSenhas(banco({}, "user_admin_panel_access"), setor)).rejects.toThrow("falha");
  });
});

describe("de quem o admin de setor pode trocar a senha", () => {
  it("usuário comum da mesma empresa", async () => {
    expect(await guardaAlvoDelegado(banco(), setor, comum)).toEqual({ ok: true });
  });
  it.each<[string, AdminActor | null, Record<string, Row[]>]>([
    ["usuário inexistente", null, {}],
    ["a própria conta", setor, {}],
    ["outra empresa", ator("comum", { companyId: "c2" }), {}],
    ["dono da plataforma", ator("comum", { email: "anderson@fremix.com.br" }), {}],
    ["Super_Admin", ator("comum", { hasSuperAdminRole: true }), {}],
    ["administrador geral", comum, { profiles: [{ user_id: "comum", role: "admin", perfil: "Usuário" }] }],
    ["perfil Gerente", comum, { profiles: [{ user_id: "comum", role: "user", perfil: "Gerente" }] }],
    ["is_admin", comum, { user_permissions: [{ user_id: "comum", is_admin: true }] }],
    ["admin legado", comum, { user_roles: [{ user_id: "comum", role: "admin" }] }],
    ["outro admin de setor", comum, { user_admin_roles: [{ user_id: null, employee_id: "comum", is_active: true }] }],
    ["quem tem a Conferência de Ponto", comum, { user_permissions: [{ user_id: "comum", is_admin: false, dashboards_permitidos: ["conferencia_ponto"] }] }],
  ])("recusa %s", async (_nome, alvo, extra) => {
    expect((await guardaAlvoDelegado(banco(extra), setor, alvo)).ok).toBe(false);
  });
});
