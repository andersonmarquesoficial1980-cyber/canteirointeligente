import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/** True se o usuário logado está vinculado (profiles.employee_id) a um funcionário ativo com cargo LUBRIFICADOR.
 *  O Checklist da Área de Abastecimento é restrito a eles. */
export function useIsLubrificador() {
  const { session } = useAuth();
  const uid = session?.user?.id;
  const { data, isLoading } = useQuery({
    queryKey: ["is-lubrificador", uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data: prof } = await (supabase as any).from("profiles").select("employee_id").eq("user_id", uid).maybeSingle();
      if (!prof?.employee_id) return false;
      const { data: emp } = await (supabase as any).from("employees").select("role, status").eq("id", prof.employee_id).maybeSingle();
      return !!emp && /LUBRIFICADOR/i.test(String(emp.role || "")) && String(emp.status || "ativo").toLowerCase() === "ativo";
    },
  });
  return { isLubrificador: data === true, loading: !!uid && isLoading };
}
