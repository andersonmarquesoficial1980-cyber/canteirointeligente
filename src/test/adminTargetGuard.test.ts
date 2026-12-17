import { describe, expect, it } from "vitest";
import {
  canActOnTarget,
  isUuid,
  PLATFORM_OWNER_EMAILS,
  type AdminActor,
} from "../../supabase/functions/_shared/adminTargetGuard";
import { PLATFORM_OWNER_EMAILS as APP_OWNER_EMAILS } from "@/config/company";

const EMPRESA_A = "11111111-1111-1111-1111-111111111111";
const EMPRESA_B = "22222222-2222-2222-2222-222222222222";

const actor = (over: Partial<AdminActor> = {}): AdminActor => ({
  userId: "33333333-3333-3333-3333-333333333333",
  email: "fulano@empresa.com",
  role: "user",
  companyId: EMPRESA_A,
  hasSuperAdminRole: false,
  ...over,
});

describe("ações administrativas sobre outro usuário", () => {
  it("admin de empresa age sobre usuário da mesma empresa", () => {
    expect(canActOnTarget(actor({ role: "admin" }), actor())).toEqual({ ok: true });
  });

  it("admin de empresa NÃO age sobre usuário de outra empresa", () => {
    const r = canActOnTarget(actor({ role: "admin" }), actor({ companyId: EMPRESA_B }));
    expect(r.ok).toBe(false);
  });

  it("admin sem empresa ou alvo sem empresa é bloqueado", () => {
    expect(canActOnTarget(actor({ role: "admin", companyId: null }), actor({ companyId: null })).ok).toBe(false);
    expect(canActOnTarget(actor({ role: "admin" }), actor({ companyId: null })).ok).toBe(false);
  });

  it("admin de empresa NÃO age sobre superadmin, dono da plataforma ou Super_Admin, nem na mesma empresa", () => {
    const admin = actor({ role: "admin" });
    expect(canActOnTarget(admin, actor({ role: "superadmin" })).ok).toBe(false);
    expect(canActOnTarget(admin, actor({ email: PLATFORM_OWNER_EMAILS[0].toUpperCase() })).ok).toBe(false);
    expect(canActOnTarget(admin, actor({ hasSuperAdminRole: true })).ok).toBe(false);
  });

  it("superadmin e dono da plataforma agem sobre qualquer empresa", () => {
    const alvo = actor({ companyId: EMPRESA_B, role: "admin" });
    expect(canActOnTarget(actor({ role: "superadmin", companyId: null }), alvo)).toEqual({ ok: true });
    expect(canActOnTarget(actor({ email: PLATFORM_OWNER_EMAILS[1] }), alvo)).toEqual({ ok: true });
  });

  it("alvo inexistente devolve 404", () => {
    expect(canActOnTarget(actor({ role: "admin" }), null)).toMatchObject({ ok: false, status: 404 });
  });

  it("só aceita UUID como id (evita injeção no filtro)", () => {
    expect(isUuid(EMPRESA_A)).toBe(true);
    expect(isUuid("x,user_id.neq.0")).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });

  it("lista de donos da Edge Function é igual à do app", () => {
    expect([...PLATFORM_OWNER_EMAILS].sort()).toEqual([...APP_OWNER_EMAILS].sort());
  });
});
