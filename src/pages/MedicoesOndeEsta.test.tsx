import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const m = vi.hoisted(() => ({ equipamentos: [] as any[], gravados: [] as any[], erroRpc: null as any }));
vi.mock("@/hooks/useSmartBack", () => ({ useSmartBack: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async () => ({ data: [{ frota: "COMP025", rdo_data: "2020-01-10", rdo_obra: "Rodovia X", rdo_equipes: ["EQUIPE A"] }], error: m.erroRpc }),
  from: (tabela: string) => {
    let campos: any = null, ids: string[] = [];
    const q: any = {
      select: () => q, eq: () => q, neq: () => q, not: () => q, gte: () => q, order: () => q, ilike: () => q,
      update: (c: any) => { campos = c; return q; }, in: (_: string, v: string[]) => { ids = v; return q; },
      then: (ok: any, falha: any) => Promise.resolve().then(() => {
        if (campos) { m.gravados.push({ ids, campos }); m.equipamentos.filter((e) => ids.includes(e.id)).forEach((e) => Object.assign(e, campos)); return { data: ids.map((id) => ({ id })), error: null }; }
        return { data: tabela === "equipamentos" ? m.equipamentos.map((e) => ({ ...e })) : [], error: null };
      }).then(ok, falha),
    };
    return q;
  },
} }));
import MedicoesOndeEsta from "./MedicoesOndeEsta";

const novo = (frota: string, extra = {}) => ({ id: frota, frota, tipo: "COMPRESSOR", empresa_proprietaria: "VAI LOCAR", categoria_rdo: "PEQUENO PORTE", status: "ativo", data_fim_locacao: null, ...extra });
const montar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><MedicoesOndeEsta /></MemoryRouter>
  </QueryClientProvider>);
afterEach(() => { cleanup(); sessionStorage.clear(); m.gravados = []; m.erroRpc = null; });

it("mostra o último lugar e só registra a devolução com data", async () => {
  m.equipamentos = [novo("COMP025"), novo("ROMP2"), novo("PC01", { categoria_rdo: "LINHA AMARELA" })];
  montar();
  const item = await screen.findByRole("listitem", { name: "COMP025" });
  expect(within(item).getByText("Rodovia X")).toBeTruthy();
  expect(within(screen.getByRole("listitem", { name: "ROMP2" })).getByText("Nunca lançado")).toBeTruthy();
  expect(screen.queryByRole("listitem", { name: "PC01" })).toBeNull();

  fireEvent.click(within(item).getByRole("button", { name: "Registrar devolução" }));
  const janela = await screen.findByRole("dialog");
  fireEvent.click(within(janela).getByRole("button", { name: "Confirmar devolução" }));
  expect(within(janela).getByRole("alert").textContent).toMatch(/Informe a data/);
  expect(m.gravados).toHaveLength(0);
  fireEvent.click(within(janela).getByRole("button", { name: /Usar o último lançamento \(10\/01\/2020\)/ }));
  fireEvent.click(within(janela).getByRole("button", { name: "Confirmar devolução" }));
  await waitFor(() => expect(m.gravados).toHaveLength(1));
  expect(m.gravados[0]).toMatchObject({ ids: ["COMP025"], campos: { status: "devolvido", data_fim_locacao: "2020-01-10" } });
  await waitFor(() => expect(within(screen.getByRole("listitem", { name: "COMP025" })).getByText("Devolvido em")).toBeTruthy());
});

it("avisa quando não consegue carregar, em vez de dizer que nada foi lançado", async () => {
  m.equipamentos = [novo("COMP025")]; m.erroRpc = { message: "falhou" };
  montar();
  expect((await screen.findByRole("alert")).textContent).toMatch(/Não foi possível carregar/);
  expect(screen.queryByText("Nunca lançado")).toBeNull();
});
