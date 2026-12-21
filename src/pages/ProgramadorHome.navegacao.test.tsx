import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NavMemoryProvider } from "@/hooks/useNavState";
import ProgramadorHome from "./ProgramadorHome";

vi.mock("@/integrations/supabase/client", () => {
  const consulta: any = new Proxy(() => consulta, {
    get: (_t, p) => p === "then" ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok) : () => consulta,
  });
  return { supabase: { from: () => consulta, rpc: () => consulta, auth: { getUser: async () => ({ data: { user: null } }) } } };
});
vi.mock("@/hooks/useUserProfile", () => ({ useUserProfile: () => ({ profile: { company_id: "c1", user_id: "u1" }, loading: false }) }));
vi.mock("@/components/gestaoPessoas/QuadroPessoas", () => ({ default: () => <p>quadro de pessoas</p> }));
vi.mock("@/components/gestaoFrotas/QuadroFrotas", () => ({ default: () => <p>quadro de frotas</p> }));

const abrir = () => render(<BrowserRouter><NavMemoryProvider><Routes>
  <Route path="/" element={<h1>Início</h1>} /><Route path="/programador" element={<ProgramadorHome />} />
</Routes></NavMemoryProvider></BrowserRouter>);
const aba = (nome: string) => fireEvent.click(screen.getByRole("button", { name: nome }));

describe("WF Programador: atualizar e voltar", () => {
  beforeEach(() => { cleanup(); sessionStorage.clear(); window.history.pushState(null, "", "/programador?origem=gestao-frotas"); });

  it("atualizar a página permanece no Quadro Frotas", async () => {
    abrir();
    aba("Quadro Frotas");
    expect(await screen.findByText("quadro de frotas")).toBeInTheDocument();
    expect(window.location.search).toBe("?origem=gestao-frotas&aba=quadro_frotas");
    cleanup();
    abrir();
    expect(await screen.findByText("quadro de frotas")).toBeInTheDocument();
  });

  it("voltar retorna à aba anterior", async () => {
    abrir();
    aba("Quadro Pessoas");
    await screen.findByText("quadro de pessoas");
    aba("Quadro Frotas");
    await screen.findByText("quadro de frotas");
    act(() => { window.history.back(); });
    expect(await screen.findByText("quadro de pessoas")).toBeInTheDocument();
    act(() => { window.history.back(); });
    await waitFor(() => expect(screen.getByText("Gestão da equipe")).toBeInTheDocument());
  });
});
