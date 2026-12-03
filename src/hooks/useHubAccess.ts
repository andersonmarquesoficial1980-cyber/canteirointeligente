import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { usePermissions, type Permissions } from "@/hooks/usePermissions";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { supabase } from "@/integrations/supabase/client";
import { cachedFetch, getUserId, peekForUser } from "@/lib/sessionCache";
import { HUB_MODULES } from "@/config/navigation";

// Mesmo recorte do Home: apenas centralizado para a navegação desktop.
// Não concede permissões, não altera contratos e não substitui guards de rota/RLS.
export function useHubAccess() {
  const { isAdmin } = useIsAdmin();
  const { permissions, loading: loadingPerms, semPerfil } = usePermissions();
  const { hasModule, loading: loadingModules, isSuperAdmin, companyLogo } = useCompanyModules();
  const initialPanel = peekForUser<boolean>("panelAccess");
  const [panelAccessAllowed, setPanelAccessAllowed] = useState(initialPanel ?? true);
  const [loadingPanelAccess, setLoadingPanelAccess] = useState(initialPanel === undefined);
  useEffect(() => {
    let mounted = true;

    const loadPanelAccess = async () => {
      try {
        const userId = await getUserId();
        if (!userId) {
          if (mounted) setLoadingPanelAccess(false);
          return;
        }
        const allowed = await cachedFetch(`panelAccess:${userId}`, async () => {
          const { data: profile } = await supabase
            .from("profiles")
            .select("company_id")
            .eq("user_id", userId)
            .maybeSingle();
          if (!profile?.company_id) return true;
          const { data } = await (supabase as SupabaseClient)
            .from("user_admin_panel_access")
            .select("can_access_panel")
            .eq("company_id", profile.company_id)
            .eq("user_id", userId)
            .maybeSingle();
          return data?.can_access_panel !== false;
        });
        if (mounted) {
          setPanelAccessAllowed(allowed);
          setLoadingPanelAccess(false);
        }
      } catch {
        if (mounted) {
          setPanelAccessAllowed(true);
          setLoadingPanelAccess(false);
        }
      }
    };

    loadPanelAccess();
    return () => {
      mounted = false;
    };
  }, []);
  const loading = loadingPerms || loadingModules || loadingPanelAccess;
  const modules = loading ? [] : HUB_MODULES
          .filter(mod => {
            // adminOnly: acesso ao painel por 3 caminhos
            // 1) superadmin global
            // 2) admin legado (is_admin em user_permissions)
            // 3) admin por Admin Roles (useIsAdmin/has_role)
            const hasAdminAccess = isAdmin || isSuperAdmin || permissions?.is_admin === true;
            if (mod.adminOnly && !hasAdminAccess) return false;
            // Módulo admin: libera só quem tem permissão explícita
            if (mod.id === "admin") return hasAdminAccess && panelAccessAllowed;
            // Super-admin (dono do Workflux) vê tudo
            // Admin da empresa vê módulos contratados pela empresa
            if (!hasModule(mod.id)) return false;
            // Admin legado da empresa: não depende de flags individuais modulo_* no Home
            if (permissions?.is_admin === true && mod.id !== "refeicoes") return true;
            // Usuário comum: filtrar por permissão individual
            const permMap: Record<string, keyof Permissions> = {
              obras: "modulo_obras",
              equipamentos: "modulo_equipamentos",
              rh: "modulo_rh",
              carreteiros: "modulo_carreteiros",
              programador: "modulo_programador",
              demandas: "modulo_demandas",
              manutencao: "modulo_manutencao",
              abastecimento: "modulo_abastecimento",
              documentos: "modulo_documentos",
              relatorios: "modulo_relatorios",
              dashboard: "modulo_dashboard",
              dashboards: "modulo_dashboard",
              encarregado: "modulo_encarregado",
              sst: "modulo_sst",
              engenharia: "modulo_engenharia",
              "gestao-frotas": "modulo_gestao_frotas",
              "gestao-pessoas": "modulo_gestao_pessoas",
              suprimentos: "modulo_suprimentos",
              medicoes: "modulo_medicoes",
              orcamentos: "modulo_orcamentos",
              planejamento: "modulo_planejamento",
              refeicoes: "modulo_refeicoes",
              checklist: "modulo_checklist",
            };
            if (!permissions) return false;
            const permKey = permMap[mod.id];
            // Módulos novos podem iniciar com gate apenas por company_modules
            // (liberação por cliente no Super Admin), antes da permissão individual.
            if (!permKey) return true;
            // WF Checklist: quem já faz Diário de Equipamento também faz o checklist (não bloqueia operação).
            if (mod.id === "checklist") return permissions.modulo_checklist === true || permissions.modulo_equipamentos === true;
            return permissions[permKey] === true;
          });
  return { modules, loading, semPerfil, isSuperAdmin, companyLogo };
}
export type HubAccess = ReturnType<typeof useHubAccess>;
