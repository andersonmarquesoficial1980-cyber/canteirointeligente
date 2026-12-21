import { To, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { indiceHistorico, passosAte } from "@/lib/navMemory";

function isInternalPath(value: string) {
  return value.startsWith("/") && !value.startsWith("//");
}

/**
 * Botão "Voltar" das telas.
 * 1. Se a tela de origem (returnTo) está no histórico, volta até ela: filtros e abas reaparecem e
 *    o histórico não ganha uma cópia da mesma tela.
 * 2. Se veio com returnTo mas sem histórico (link aberto em outra aba), abre a origem.
 * 3. Sem returnTo, volta um passo dentro do sistema.
 * 4. Sem histórico, vai para `fallback`.
 */
export function useSmartBack(fallback: To) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  return () => {
    const returnTo = searchParams.get("returnTo") || (location.state as any)?.from;
    const current = `${location.pathname}${location.search}`;

    if (typeof returnTo === "string" && returnTo && isInternalPath(returnTo) && returnTo !== current) {
      const passos = passosAte(returnTo);
      if (passos !== null) navigate(passos);
      else navigate(returnTo, { replace: true });
      return;
    }

    const idx = indiceHistorico();
    if (idx === null ? window.history.length > 1 : idx > 0) {
      navigate(-1);
      return;
    }

    navigate(fallback, { replace: true });
  };
}
