import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DASHBOARDS_RESTRITOS } from "@/config/dashboards";

// Acesso geral de administrador continua valendo apenas para os itens comuns.
// Para ponto, manter a lista original e conferir a empresa e o módulo no servidor.
export function podeVerDashboard(id: string, lista: string[] | null, geral = false) {
  if (DASHBOARDS_RESTRITOS.has(id)) return Array.isArray(lista) && lista.includes(id);
  return geral || lista === null || lista.includes(id);
}

export function useDashboardsAcesso() {
  const [estado, setEstado] = useState<{
    loading: boolean; permitidos: string[] | null; ponto: boolean; geral: boolean;
  }>({ loading: true, permitidos: [], ponto: false, geral: false });

  useEffect(() => {
    let seq = 0;
    const fechado = { loading: false, permitidos: [], ponto: false, geral: false };
    const carregar = (saiu = false) => {
      const atual = ++seq;
      setEstado({ ...fechado, loading: !saiu });
      if (saiu) return;
      // Sair do callback de autenticação antes de consultar o cliente novamente.
      void Promise.resolve().then(async () => {
        if (atual !== seq) return;
        const { data: { user }, error: erroAuth } = await supabase.auth.getUser();
        if (atual !== seq) return;
        if (!user || erroAuth) { setEstado(fechado); return; }
        const sb = supabase as any;
        let { data, error } = await sb.from("user_permissions").select("is_admin, dashboards_permitidos, company_id, modulo_dashboard").eq("user_id", user.id).maybeSingle();
        if (error?.code === "42703" || error?.code === "PGRST204") {
          // Compatibilidade com a versão anterior à coluna dashboards_permitidos.
          ({ data, error } = await sb.from("user_permissions").select("is_admin").eq("user_id", user.id).maybeSingle());
        }
        const perfil = await sb.from("profiles").select("role, company_id").eq("user_id", user.id).maybeSingle();
        if (atual !== seq) return;
        if (error || perfil.error || !perfil.data) { setEstado(fechado); return; }
        const empresa = perfil.data.company_id;
        const lista = data?.dashboards_permitidos ?? null;
        let ponto = false;
        if (empresa && empresa === data?.company_id && data?.modulo_dashboard === true &&
            podeVerDashboard("conferencia_ponto", lista)) {
          try {
            const result = await sb.rpc("fn_ponto_dashboard_pode_ler", { p_company_id: empresa });
            ponto = !result.error && result.data === true;
          } catch { /* Falha do ponto não deve fechar dashboards comuns. */ }
        }
        if (atual !== seq) return;
        setEstado({ loading: false, ponto, permitidos: lista,
          geral: perfil.data.role === "superadmin" || data?.is_admin === true });
      }).catch(() => { if (atual === seq) setEstado(fechado); });
    };
    carregar();
    const { data } = supabase.auth.onAuthStateChange((evento) => {
      if (evento !== "INITIAL_SESSION") carregar(evento === "SIGNED_OUT");
    });
    return () => { ++seq; data.subscription.unsubscribe(); };
  }, []);

  const { loading, permitidos, geral, ponto } = estado;
  return {
    loading, permitidos: geral ? null : permitidos,
    pode: (id: string) => !loading && (id === "conferencia_ponto" ? ponto : podeVerDashboard(id, permitidos, geral)),
  };
}
