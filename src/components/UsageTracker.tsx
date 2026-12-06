import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

/** Troca ids (uuid/números) por ":id" para agrupar a mesma tela. */
export function normalizarRota(pathname: string): string {
  const partes = pathname
    .split("/")
    .filter(Boolean)
    .map((p) => (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(p) || /^\d+$/.test(p) ? ":id" : p));
  return ("/" + partes.join("/")).slice(0, 200);
}

/**
 * Fase 1 — registro de uso: grava quem abriu qual tela, quando e em que aparelho.
 * Não grava conteúdo. Nunca bloqueia a navegação: qualquer erro é ignorado.
 */
export function UsageTracker() {
  const { pathname } = useLocation();
  const ultimo = useRef<{ rota: string; em: number } | null>(null);

  useEffect(() => {
    const rota = normalizarRota(pathname);
    if (rota === "/" || rota.startsWith("/login") || rota.startsWith("/auth")) return;
    const agora = Date.now();
    let anterior = ultimo.current;
    try { anterior = anterior || JSON.parse(sessionStorage.getItem("wf_uso_ultimo") || "null"); } catch { /* ignora */ }
    if (anterior && anterior.rota === rota && agora - anterior.em < 60_000) return;
    ultimo.current = { rota, em: agora };
    try { sessionStorage.setItem("wf_uso_ultimo", JSON.stringify(ultimo.current)); } catch { /* ignora */ }

    const timer = window.setTimeout(async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session?.user || !navigator.onLine) return;
        const modulo = rota.split("/")[1] || "home";
        const dispositivo = window.innerWidth < 768 ? "celular" : window.innerWidth < 1100 ? "tablet" : "computador";
        await (supabase as any).from("wf_uso_tela").insert({ rota, modulo, dispositivo });
      } catch {
        /* registro de uso nunca atrapalha o usuário */
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return null;
}
