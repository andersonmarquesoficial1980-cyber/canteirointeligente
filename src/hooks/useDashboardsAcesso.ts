import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyModules } from "@/hooks/useCompanyModules";

/** null = todos os dashboards; array = somente os listados (vazio = nenhum). Mesmo padrão de relatorios_permitidos. */
export const podeVerDashboard = (id: string, permitidos: string[] | null) => permitidos === null || permitidos.includes(id);

export function useDashboardsAcesso() {
  const { isSuperAdmin, loading: loadingModules } = useCompanyModules();
  const [loadingPerm, setLoadingPerm] = useState(true);
  const [permitidos, setPermitidos] = useState<string[] | null>(null);

  useEffect(() => {
    let ativo = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (ativo) setLoadingPerm(false); return; }
      const sb = supabase as any;
      let { data, error } = await sb.from("user_permissions").select("is_admin, dashboards_permitidos").eq("user_id", user.id).maybeSingle();
      if (error) {
        // Coluna ainda não existe no banco: recurso inativo → sem restrição por dashboard (o módulo continua protegido).
        const r = await sb.from("user_permissions").select("is_admin").eq("user_id", user.id).maybeSingle();
        data = r.data; error = r.error;
        if (error) console.warn("[useDashboardsAcesso]", error.message);
      }
      if (!ativo) return;
      if (error) setPermitidos([]); // falha real de leitura: não abre nada por engano
      else setPermitidos(data?.is_admin ? null : (data?.dashboards_permitidos ?? null));
      setLoadingPerm(false);
    })();
    return () => { ativo = false; };
  }, []);

  const loading = loadingModules || loadingPerm;
  const efetivo = isSuperAdmin ? null : permitidos;
  return { loading, permitidos: efetivo, pode: (id: string) => podeVerDashboard(id, efetivo) };
}
