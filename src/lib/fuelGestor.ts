// Quem é gestor/administrador do Abastecimento (pode registrar Entrada do fornecedor).
// Regra mais estrita que "ver todos os lançamentos": perfil admin, role Fuel/Abastecimento/Super ou permissão manage/view_all.
export function isFuelGestor(input: {
  role?: string | null; perfil?: string | null; roleNames?: string[]; permissions?: { resource?: string | null; action?: string | null }[];
}): boolean {
  const role = String(input.role || "").toLowerCase();
  const perfil = String(input.perfil || "").toLowerCase();
  if (perfil === "administrador" || role === "admin" || role === "superadmin") return true;
  if ((input.roleNames || []).some((n) => /fuel|abastec|super/.test(String(n).toLowerCase()))) return true;
  return (input.permissions || []).some((p) => {
    const r = String(p.resource || "").toLowerCase();
    const a = String(p.action || "").toLowerCase();
    return (r === "abastecimentos" || r === "all") && (a === "manage" || a === "view_all");
  });
}

export async function loadIsFuelGestor(sb: any, userId: string, profile: { role?: string | null; perfil?: string | null } | null): Promise<boolean> {
  if (isFuelGestor({ role: profile?.role, perfil: profile?.perfil })) return true;
  const { data: ras } = await sb.from("user_admin_roles").select("role_id, admin_roles(name)").eq("user_id", userId).eq("is_active", true);
  const ids = (ras || []).map((r: any) => r.role_id).filter(Boolean);
  const roleNames = (ras || []).map((r: any) => String(r.admin_roles?.name || ""));
  const permissions = ids.length ? ((await sb.from("admin_permissions").select("resource, action").in("role_id", ids)).data || []) : [];
  return isFuelGestor({ roleNames, permissions });
}
