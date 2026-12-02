import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const st = vi.hoisted(() => ({ role: "LUBRIFICADOR", emp: "e1" as string | null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ session: { user: { id: "u1" } } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => {
  const o: any = { select: () => o, eq: () => o, maybeSingle: async () => ({ data: t === "profiles" ? { employee_id: st.emp } : { role: st.role, status: "ativo" } }) };
  return o; } } }));
import { useIsLubrificador } from "./useIsLubrificador";

function Probe() { const { isLubrificador, loading } = useIsLubrificador(); return <p>{loading ? "carregando" : isLubrificador ? "SIM" : "NAO"}</p>; }
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Probe /></QueryClientProvider>);
afterEach(cleanup);
describe("useIsLubrificador", () => {
  it("lubrificador ativo -> SIM", async () => { st.role = "LUBRIFICADOR"; st.emp = "e1"; mount(); await waitFor(() => expect(screen.getByText("SIM")).toBeInTheDocument()); });
  it("operador de KMA -> NAO", async () => { st.role = "OPERADOR DE KMA"; st.emp = "e1"; mount(); await waitFor(() => expect(screen.getByText("NAO")).toBeInTheDocument()); });
  it("sem funcionário vinculado -> NAO", async () => { st.emp = null; mount(); await waitFor(() => expect(screen.getByText("NAO")).toBeInTheDocument()); });
});
