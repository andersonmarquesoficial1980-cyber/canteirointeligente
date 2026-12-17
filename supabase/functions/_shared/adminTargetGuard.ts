/**
 * Regra única para ações administrativas sobre OUTRO usuário (entrar como, trocar senha).
 *
 * - Dono/superadmin da plataforma pode agir sobre qualquer usuário.
 * - Os demais admins só agem sobre usuários da MESMA empresa.
 * - Ninguém além da plataforma age sobre conta protegida
 *   (superadmin, dono da plataforma ou função Super_Admin).
 *
 * Arquivo sem APIs do Deno de propósito: é testado pelo vitest (src/test/adminTargetGuard.test.ts).
 */

/** Mesma lista de src/config/company.ts (PLATFORM_OWNER_EMAILS). Manter as duas iguais. */
export const PLATFORM_OWNER_EMAILS: readonly string[] = [
  "andersonmarquesoficial1980@gmail.com",
  "anderson@fremix.workflux.app",
  "anderson@fremix.com.br",
];

export interface AdminActor {
  userId: string;
  email: string | null;
  role: string | null;
  companyId: string | null;
  hasSuperAdminRole: boolean;
}

export type GuardResult = { ok: true } | { ok: false; status: number; error: string };

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

export function isPlatformOwner(a: Pick<AdminActor, "email" | "role">): boolean {
  return norm(a.role) === "superadmin" || PLATFORM_OWNER_EMAILS.includes(norm(a.email));
}

export function isProtectedAccount(a: AdminActor): boolean {
  return isPlatformOwner(a) || a.hasSuperAdminRole;
}

export function canActOnTarget(caller: AdminActor, target: AdminActor | null): GuardResult {
  if (!target) return { ok: false, status: 404, error: "Usuário alvo não encontrado" };
  if (isPlatformOwner(caller)) return { ok: true };
  if (isProtectedAccount(target)) {
    return { ok: false, status: 403, error: "Sem permissão para agir sobre esta conta" };
  }
  if (!caller.companyId || !target.companyId || caller.companyId !== target.companyId) {
    return { ok: false, status: 403, error: "Usuário pertence a outra empresa" };
  }
  return { ok: true };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

/** Lê do banco (com service role) os dados necessários para a regra acima. */
// deno-lint-ignore no-explicit-any
export async function loadActor(admin: any, userId: string): Promise<AdminActor | null> {
  // userId entra num filtro PostgREST (.or) — só aceita UUID.
  if (!isUuid(userId)) return null;
  const [{ data: authData }, { data: profile }, { data: roles }] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from("profiles").select("role, company_id").eq("user_id", userId).maybeSingle(),
    admin
      .from("user_admin_roles")
      .select("is_active, admin_roles!inner(name)")
      .or(`user_id.eq.${userId},employee_id.eq.${userId}`)
      .eq("admin_roles.name", "Super_Admin"),
  ]);
  const user = authData?.user;
  if (!user) return null;
  return {
    userId,
    email: user.email ?? null,
    role: profile?.role ?? null,
    companyId: profile?.company_id ?? null,
    hasSuperAdminRole: (roles ?? []).some((r: { is_active: boolean | null }) => r.is_active !== false),
  };
}
