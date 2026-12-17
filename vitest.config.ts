import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Valores fictícios para os testes não dependerem de .env (ausente no CI) nem apontarem para o projeto real.
    // Módulos como src/lib/storageAccess.ts leem a URL no import. Domínio .test é reservado e nunca resolve.
    env: {
      VITE_SUPABASE_URL: "https://supabase.test",
    },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
