import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BancoHoras from "./BancoHoras";

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
const caso = vi.hoisted(() => ({ emitir: (_evento: string, _sessao: unknown) => {}, perfil: "RH", fechado: false, semResumo: false, falha: "" }));
beforeEach(() => { Object.assign(caso, { perfil: "RH", fechado: false, semResumo: false, falha: "" }); });
const chamadas = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => {
  const linhas = [2, 2, 20].map((he, i) => ({
    id: "r" + i, colaborador_nome: "HOMÔNIMO FICTÍCIO", equipe_nome: "Norte",
    periodo_inicio: "2028-02-01", periodo_fim: "2028-02-29", credito_horas: he,
    debito_horas: 0, horas_normais: 8, he_70_horas: he, he_100_horas: 0,
    adicional_noturno_horas: 0, total_horas_extras_horas: he, payload: {},
  }));
  function from(tabela: string) {
    const resposta = () => {
      const erro = caso.falha === tabela ? { code: "42501", message: "consulta recusada" } : null;
      const visivel = caso.perfil === "RH";
      const data = tabela === "profiles" ? { company_id: "ficticia", role: "user", perfil: caso.perfil }
        : tabela === "ponto_he_competencias" ? (visivel && caso.fechado ? { status: "fechado" } : null)
        : tabela === "ponto_he_resumo_mensal" ? (visivel && !caso.semResumo ? linhas : [])
        : tabela === "employees" ? [{ id: "p1", name: "TESTE DE SALDO", role: "TESTE" }]
        : tabela === "ponto_registros" ? ["entrada", "saida"].map((tipo, i) => ({
            staff_id: "p1", data: "2028-02-03", tipo, hora: i ? "17:00" : "08:00",
          })) : [];
      return { data: erro ? null : data, error: erro };
    };
    const q: Record<string, unknown> = {};
    for (const op of ["select", "eq", "order", "gte", "lte", "in", "limit", "range"]) {
      q[op] = (...args: unknown[]) => { chamadas(tabela, op, ...args); return q; };
    }
    q.maybeSingle = async () => resposta();
    q.then = (ok: (result: unknown) => unknown) => Promise.resolve(ok(resposta()));
    return q;
  }
  return { supabase: { from, auth: { onAuthStateChange: (cb: typeof caso.emitir) => { caso.emitir = cb; return { data: { subscription: { unsubscribe() { caso.emitir = () => {}; } } } }; }, getUser: async () => ({ data: { user: { id: "teste" } } }) } } };
});

it("foca o ajuste do mês sem gravar e alterna divergências sem misturar homônimos", async () => {
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/rh/conferencia-ponto-pdf?competencia=2028-02&ajuste=r2"]}>
    <BancoHoras />
  </MemoryRouter>);
  const linha = (id: number) => document.getElementById("resumo-r" + id);
  await waitFor(() => expect(linha(2)).toHaveAttribute("data-foco", "sim"));
  expect(chamadas).toHaveBeenCalledWith("ponto_he_resumo_mensal", "eq", "competencia", "2028-02-01");
  expect(chamadas).toHaveBeenCalledWith("ponto_registros", "lte", "data", "2028-02-29");
  expect(linha(0)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Somente divergências" }));
  expect(linha(0)).toBeNull();
  expect(linha(1)).toBeNull();
  expect(linha(2)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Exibir todos" }));
  expect(linha(0)).toBeInTheDocument();
});

function abrir(perfil: string, fechado: boolean, semResumo = false, falha = "") {
  chamadas.mockClear();
  Object.assign(caso, { perfil, fechado, semResumo, falha });
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/rh/conferencia-ponto-pdf?competencia=2028-02"]}>
    <BancoHoras />
  </MemoryRouter>);
}

it("RH enxerga competência fechada e não pode anexar PDF", async () => {
  abrir("RH", true);
  await screen.findByText(/2028-02.*FECHADA/);
  expect(await screen.findByRole("button", { name: /Anexar PDF/ })).toBeDisabled();
  expect(document.getElementById("resumo-r2")).toBeInTheDocument();
});

it("RH autorizado sem resumo pode calcular saldo bruto do período aberto", async () => {
  abrir("RH", false, true);
  await screen.findByText("TESTE DE SALDO");
  expect(screen.getByText(/2028-02.*ABERTA/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Anexar PDF/ })).toBeEnabled();
});

it("sem perfil operacional não consulta as tabelas de RH nem exibe saldos ou estado da competência", async () => {
  abrir("Apontador", true);
  await screen.findByText(/exige um perfil de gestão de ponto/);
  expect(chamadas.mock.calls.filter(([t]) => t !== "profiles")).toEqual([]);
  expect(screen.queryByText(/ABERTA|FECHADA|TESTE DE SALDO/)).toBeNull();
});

it.each(["ponto_he_resumo_mensal", "ponto_he_competencias", "ponto_registros", "ponto_he_import_jobs"])(
  "falha em %s suspende ações e não vira competência aberta", async (tabela) => {
    abrir("RH", true, false, tabela);
    await screen.findByText(/Operações suspensas/);
    expect(screen.queryByText(/ABERTA|FECHADA|TESTE DE SALDO/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Anexar PDF/ })).toBeNull();
    caso.falha = "";
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await screen.findByText(/2028-02.*FECHADA/);
    expect(screen.getByRole("button", { name: /Anexar PDF/ })).toBeDisabled();
  },
);

it("falha de metadados da sincronização não impede RH de consultar o mês fechado", async () => {
  abrir("RH", true, false, "pontomais_sync_runs");
  await screen.findByText(/2028-02.*FECHADA/);
  expect(document.getElementById("resumo-r2")).toBeInTheDocument();
});

it("falha de perfil não monta a tela operacional", async () => {
  abrir("RH", true, false, "profiles");
  await screen.findByText(/Não foi possível confirmar o perfil e a empresa/);
  expect(chamadas.mock.calls.filter(([t]) => t !== "profiles")).toEqual([]);
});

it("renovar a mesma sessão preserva os filtros e revogar o perfil desmonta a conferência", async () => {
  abrir("RH", false);
  const busca = await screen.findByPlaceholderText("Buscar colaborador/equipe...");
  fireEvent.change(busca, { target: { value: "filtro fictício" } });
  await act(async () => caso.emitir("TOKEN_REFRESHED", { user: { id: "teste" } }));
  expect(screen.getByPlaceholderText("Buscar colaborador/equipe...")).toHaveValue("filtro fictício");
  caso.perfil = "Apontador";
  await act(async () => caso.emitir("USER_UPDATED", { user: { id: "teste" } }));
  await screen.findByText(/exige um perfil de gestão de ponto/);
  expect(screen.queryByDisplayValue("filtro fictício")).toBeNull();
});

it("sair oculta o ponto imediatamente", async () => {
  abrir("RH", true);
  await screen.findByText(/2028-02.*FECHADA/);
  act(() => caso.emitir("SIGNED_OUT", null));
  expect(screen.queryByText(/2028-02.*FECHADA/)).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent(/confirmar o perfil/);
});
