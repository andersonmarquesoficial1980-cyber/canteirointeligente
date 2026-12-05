/** Empresa padrão (Fremix). Usada só como último recurso, quando o usuário não tem empresa (ex.: superadmin da plataforma). */
export const DEFAULT_COMPANY_ID =
  import.meta.env.VITE_DEFAULT_COMPANY_ID || "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

/** E-mails do dono da plataforma (Anderson). Fonte única — não repetir em telas. */
export const PLATFORM_OWNER_EMAILS: readonly string[] = [
  "andersonmarquesoficial1980@gmail.com",
  "anderson@fremix.workflux.app",
  "anderson@fremix.com.br",
];
export const isPlatformOwnerEmail = (email?: string | null) =>
  !!email && PLATFORM_OWNER_EMAILS.includes(email.trim().toLowerCase());

const LS_ID = "wf_company_id";
const LS_NAME = "wf_company_name";
let currentId: string | null = (typeof localStorage !== "undefined" && localStorage.getItem(LS_ID)) || null;
let currentName: string | null = (typeof localStorage !== "undefined" && localStorage.getItem(LS_NAME)) || null;

/** Empresa do usuário logado (cai na empresa padrão só se o usuário não tiver empresa). */
export function currentCompanyId(): string {
  return currentId || DEFAULT_COMPANY_ID;
}
/** Nome da empresa do usuário logado, ex.: "Fremix Pavimentação". */
export function currentCompanyName(): string {
  return currentName || "Fremix Pavimentação";
}
/** Primeira palavra do nome, ex.: "Fremix". */
export function currentCompanyShort(): string {
  return currentCompanyName().trim().split(/\s+/)[0] || "Empresa";
}
/** Nome curto em maiúsculas (1ª palavra), ex.: "FREMIX". Mantém o valor que já é gravado hoje para a Fremix. */
export function currentCompanyShortName(): string {
  return (currentCompanyName().trim().split(/\s+/)[0] || "EMPRESA").toUpperCase();
}

export function setCurrentCompany(id: string | null, name?: string | null) {
  currentId = id;
  if (name !== undefined) currentName = name;
  try {
    if (id) localStorage.setItem(LS_ID, id); else localStorage.removeItem(LS_ID);
    if (name) localStorage.setItem(LS_NAME, name); else if (name === null) localStorage.removeItem(LS_NAME);
  } catch { /* sem localStorage */ }
}

/** Carrega a empresa do usuário logado (chamado ao entrar e ao trocar de sessão). */
export async function loadCurrentCompany(): Promise<void> {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setCurrentCompany(null, null); return; }
    const { data } = await supabase.from("profiles").select("company_id").eq("user_id", user.id).maybeSingle();
    const id = (data as { company_id: string | null } | null)?.company_id ?? null;
    let name: string | null = null;
    if (id) {
      const { data: c } = await (supabase as any).from("companies").select("name").eq("id", id).maybeSingle();
      name = (c as { name?: string } | null)?.name ?? null;
    }
    setCurrentCompany(id, name);
  } catch { /* não bloqueia */ }
}
