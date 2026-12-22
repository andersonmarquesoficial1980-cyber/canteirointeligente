import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Linha = Record<string, any>;
const m = vi.hoisted(() => ({ db: {} as Record<string, Record<string, any>[]> }));
vi.mock("@/hooks/useOnlineStatus", () => ({ useOnlineStatus: () => true }));
vi.mock("@/hooks/useUserProfile", () => {
  const profile = { user_id: "u1", nome_completo: "Teste", perfil: "Apontador", email: "", company_id: "c1" };
  return { useUserProfile: () => ({ profile, loading: false }) };
});
vi.mock("@/hooks/useOfflineSync", () => ({ saveRdoOffline: vi.fn() }));
vi.mock("@/hooks/useDiaryUnlock", () => ({ useDiaryUnlock: () => ({ isBlocked: false, isLoading: false, prazoLabel: "" }) }));
vi.mock("@/components/DiaryDeadlineAlerts", () => ({ DiaryDeadlineDialog: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (t: string) => {
    const f: ((l: Linha) => boolean)[] = [];
    let um = false; let ordem: [string, boolean][] = [];
    const q: any = new Proxy({}, { get: (_o, k: string) => {
      if (k === "then") return (ok: any, er: any) => {
        const linhas = (m.db[t] || []).filter((l) => f.every((x) => x(l)))
          .sort((a, b) => ordem.reduce((r, [c, asc]) => r || (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1), 0));
        return Promise.resolve({ data: um ? linhas[0] ?? null : linhas, error: null }).then(ok, er);
      };
      return (c: string, v: any) => {
        if (k === "eq") f.push((l) => l[c] === v);
        if (k === "neq") f.push((l) => l[c] !== v);
        if (k === "in") f.push((l) => v.includes(l[c]));
        if (k === "lt") f.push((l) => l[c] < v);
        if (k === "gte") f.push((l) => l[c] >= v);
        if (k === "order") ordem = [...ordem, [c, v?.ascending !== false]];
        if (k === "maybeSingle") um = true;
        return q;
      };
    } });
    return q;
  };
  return { supabase: { from, auth: { getUser: async () => ({ data: { user: null } }) } } };
});
import RdoForm from "./RdoForm";

const rdo = (id: string, data: string, extra: Linha = {}) => ({ id, data, company_id: "c1", tipo_rdo: "CAUQ", equipe: "EQ A", encarregado: "João", clima: "Trabalhou", status_validacao: "validado", obra_nome: "100", created_at: data, ...extra });
const pessoa = (id: string, name: string, equipe: string, extra: Linha = {}) => ({ id, name, equipe, matricula: id, role: "OPERADOR", responsavel: "JOÃO DA SILVA", status: "ativo", company_id: "c1", ...extra });

beforeEach(() => {
  localStorage.clear(); window.scrollTo = vi.fn() as any; Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  m.db = {
    employees: [pessoa("1", "Ana", "EQ A"), pessoa("2", "Beto", "EQ A", { status: "ferias" }), pessoa("3", "Caio", "EQ B")],
    equipamentos: [
      { id: "m1", frota: "FA01", tipo: "FRESADORA", categoria_rdo: "FRESAGEM", status: "ativo", company_id: "c1" },
      { id: "m2", frota: "COMP025", tipo: "COMPRESSOR", categoria_rdo: "PEQUENO PORTE", status: "ativo", company_id: "c1" },
      { id: "m3", frota: "RC09", tipo: "ROLO CHAPA", categoria_rdo: "ROLO COMPACTADOR", status: "ativo", company_id: "c1" },
    ],
    rdo_diarios: [rdo("velho", "2026-01-05"), rdo("certo", "2026-01-08"), rdo("rejeitado", "2026-01-09", { status_validacao: "rejeitado" }),
      rdo("folga", "2026-01-09", { clima: "Folga" }), rdo("futuro", "2026-01-12"), rdo("outraEmpresa", "2026-01-09", { company_id: "c2" })],
    rdo_equipamentos: [{ rdo_id: "certo", frota: "FA01", categoria: "FRESADORA", tipo: "FRESADORA" }, { rdo_id: "velho", frota: "COMP025" }],
    rdo_efetivo: [{ rdo_id: "certo", funcao: "OPERADOR", nome: "Ana|||Beto", matricula: "1|||2" }],
  };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const abrir = async () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/rdo?data=2026-01-10"]}><RdoForm /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByText(/Pavimenta|CAUQ/i));
  return await screen.findByLabelText(/Equipe deste RDO/) as HTMLSelectElement;
};

it("repete o RDO certo da equipe, sem quem está de férias", async () => {
  const equipe = await abrir();
  await waitFor(() => expect(within(equipe).getByText("EQ A")).toBeTruthy());
  fireEvent.change(equipe, { target: { value: "EQ A" } });
  const cartao = (await screen.findByText("Repetir o último RDO", {}, { timeout: 3000 })).closest("section")!;
  expect(cartao.textContent).toContain("08/01/2026, OGS 100, da equipe EQ A");
  expect(cartao.textContent).toContain("1 equipamento");
  fireEvent.click(within(cartao).getByRole("button", { name: "Repetir" }));
  await waitFor(() => expect(cartao.textContent).toContain("Não copiados: Beto (férias)"));
  expect(screen.getByRole("combobox", { name: /Frota/ }).textContent).toContain("FA01");
  expect(screen.getByText("Ana")).toBeTruthy();
  expect(screen.queryByText("Beto")).toBeNull();
});

it("a equipe escolhida em Dados carrega os nomes, sem pedir de novo", async () => {
  const equipe = await abrir();
  await waitFor(() => expect(within(equipe).getByText("EQ B")).toBeTruthy());
  expect(screen.getByRole("button", { name: "Escolher equipe" })).toBeTruthy();
  fireEvent.change(equipe, { target: { value: "EQ B" } });
  fireEvent.click(await screen.findByRole("button", { name: "Carregar equipe EQ B (1 pessoa)" }));
  expect(await screen.findByText("Caio")).toBeTruthy();
});

it("marca vários equipamentos de uma vez, sem deixar linha vazia nem repetir", async () => {
  await abrir();
  const botao = await screen.findByRole("button", { name: /Marcar vários/ });
  await waitFor(() => expect((botao as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(botao);
  for (const nome of [/FA01/, /RC09/]) fireEvent.click(await screen.findByRole("checkbox", { name: nome }));
  fireEvent.click(screen.getByRole("button", { name: "Adicionar 2 equipamentos" }));
  await waitFor(() => expect(screen.getAllByRole("combobox", { name: /Frota/ }).map((e) => e.textContent)).toEqual([expect.stringContaining("FA01"), expect.stringContaining("RC09")]));
  fireEvent.click(screen.getByRole("button", { name: /Marcar vários/ }));
  expect((await screen.findByRole("checkbox", { name: /FA01/ }) as HTMLButtonElement).disabled).toBe(true);
});
