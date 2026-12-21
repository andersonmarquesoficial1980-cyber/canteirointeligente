/**
 * Troca de senha por admin de setor: quem tem, no Admin Roles, a área "Usuários" com "Gerenciar".
 *
 * Só alcança usuário comum da mesma empresa. Ficam de fora a própria conta, administradores
 * (gerais ou de setor), gerentes e quem tem a Conferência de Ponto. Em dúvida (erro de leitura), nega.
 *
 * Arquivo sem APIs do Deno de propósito: é testado pelo vitest (src/test/resetSenhaDelegado.test.ts).
 */
import { type AdminActor, canActOnTarget, type GuardResult } from "./adminTargetGuard.ts";

const deny = (error: string, status = 403): GuardResult => ({ ok: false, status, error });

// deno-lint-ignore no-explicit-any
async function rows(query: PromiseLike<{ data: any; error: { message: string } | null }>): Promise<any[]> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** `admin` é o cliente com service role. */
// deno-lint-ignore no-explicit-any
export async function podeResetarSenhas(admin: any, caller: AdminActor): Promise<boolean> {
  if (!caller.companyId) return false;
  const daEmpresa = (tabela: string, colunas: string) =>
    admin.from(tabela).select(colunas).eq("user_id", caller.userId).eq("company_id", caller.companyId);
  const [permissoes, painel, papeis] = await Promise.all([
    rows(daEmpresa("user_admin_permissions", "id").eq("resource", "admin_section.usuarios").eq("action", "manage")),
    rows(daEmpresa("user_admin_panel_access", "can_access_panel, allowed_sections")),
    rows(daEmpresa("user_admin_roles", "id").eq("is_active", true)),
  ]);
  return permissoes.length > 0 && papeis.length > 0
    && painel.some((p) => p.can_access_panel === true && (p.allowed_sections ?? []).includes("usuarios"));
}

// deno-lint-ignore no-explicit-any
export async function guardaAlvoDelegado(admin: any, caller: AdminActor, target: AdminActor | null): Promise<GuardResult> {
  const base = canActOnTarget(caller, target);
  if (!base.ok || !target) return base;
  if (target.userId === caller.userId) return deny("Para a sua própria senha, use a opção de trocar senha");
  const [perfis, permissoes, papeis, papeisLegados] = await Promise.all([
    rows(admin.from("profiles").select("role, perfil").eq("user_id", target.userId)),
    rows(admin.from("user_permissions").select("is_admin, dashboards_permitidos").eq("user_id", target.userId)),
    // target.userId já foi validado como UUID em loadActor.
    rows(admin.from("user_admin_roles").select("is_active").or(`user_id.eq.${target.userId},employee_id.eq.${target.userId}`)),
    rows(admin.from("user_roles").select("role").eq("user_id", target.userId).eq("role", "admin")),
  ]);
  const administrador = papeisLegados.length > 0
    || perfis.some((p) => (p.role ?? "").trim().toLowerCase() === "admin" || ["Administrador", "Gerente"].includes(p.perfil))
    || permissoes.some((p) => p.is_admin === true)
    || papeis.some((p) => p.is_active !== false);
  if (administrador) return deny("Só o administrador geral pode trocar a senha de um administrador");
  if (permissoes.some((p) => (p.dashboards_permitidos ?? []).includes("conferencia_ponto"))) {
    return deny("Só o administrador geral pode trocar a senha de quem acessa a Conferência de Ponto");
  }
  return { ok: true };
}
