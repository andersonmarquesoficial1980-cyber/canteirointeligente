import { lazy, type ComponentType } from "react";
import { reloadOnceForStaleChunk } from "@/components/ErrorBoundary";

/** React.lazy que, se o arquivo da página não carregar (deploy novo / cache velho), recarrega 1x sozinho
 *  em vez de mostrar "e._result.default". Se já recarregou há pouco, propaga o erro real. */
export function lazyWithRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const mod = await factory();
      if (!mod || !mod.default) throw new Error("Módulo da página sem export default (_result.default)");
      return mod;
    } catch (err) {
      reloadOnceForStaleChunk();
      throw err;
    }
  });
}
