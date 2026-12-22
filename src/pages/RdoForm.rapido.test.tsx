import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chaveRascunho, lerRascunho } from "@/lib/rdoRascunhoLocal";

type Linha = Record<string, any>;
const m = vi.hoisted(() => ({ db: {} as Record<string, Record<string, any>[]>, gravado: {} as Record<string, any[]>, user: null as null | { id: string } }));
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
    const val = (l: Linha, c: string) => c.split(".").reduce((o: any, k) => o?.[k], l);
    const f: ((l: Linha) => boolean)[] = [];
    let um = false; let ordem: [string, boolean][] = [];
    const q: any = new Proxy({}, { get: (_o, k: string) => {
      if (k === "then") return (ok: any, er: any) => {
        const linhas = (m.db[t] || []).filter((l) => f.every((x) => x(l)))
          .sort((a, b) => ordem.reduce((r, [c, asc]) => r || (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1), 0));
        return Promise.resolve({ data: um ? linhas[0] ?? null : linhas, error: null }).then(ok, er);
      };
      return (c: string, v: any) => {
        if (k === "eq") f.push((l) => val(l, c) === v);
        if (k === "neq") f.push((l) => l[c] !== v);
        if (k === "in") f.push((l) => v.includes(val(l, c)));
        if (k === "lt") f.push((l) => l[c] < v);
        if (k === "gte") f.push((l) => val(l, c) >= v);
        if (k === "lte") f.push((l) => val(l, c) <= v);
        if (k === "order") ordem = [...ordem, [c, v?.ascending !== false]];
        if (k === "maybeSingle") um = true;
        if (k === "insert") m.gravado[t] = [...(m.gravado[t] || []), ...[c].flat() as any[]];
        return q;
      };
    } });
    return q;
  };
  return { supabase: { from, auth: { getUser: async () => ({ data: { user: m.user } }) } } };
});
import RdoForm from "./RdoForm";

const rdo = (id: string, data: string, extra: Linha = {}) => ({ id, data, company_id: "c1", tipo_rdo: "CAUQ", equipe: "EQ A", encarregado: "João", clima: "Trabalhou", status_validacao: "validado", obra_nome: "100", created_at: data, ...extra });
const pessoa = (id: string, name: string, equipe: string, extra: Linha = {}) => ({ id, name, equipe, matricula: id, role: "OPERADOR", responsavel: "JOÃO DA SILVA", status: "ativo", company_id: "c1", ...extra });

beforeEach(() => {
  localStorage.clear(); window.scrollTo = vi.fn() as any; Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  m.gravado = {}; m.user = null;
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

it("kit do caminhão: cobra motivo do confirmado, marca o que veio e avisa do que está em outro RDO", async () => {
  const cad = (frota: string, tipo: string, categoria_rdo: string) => ({ id: frota, frota, tipo, categoria_rdo, status: "ativo", company_id: "c1" });
  m.db.equipamentos.push(cad("CC01", "CAMINHÃO CARROCERIA", "VEÍCULOS"), cad("ROMP2", "ROMPEDOR", "PEQUENO PORTE"));
  const pai = (data: string) => ({ data, company_id: "c1", status_validacao: "enviado", obra_nome: "777", equipe: "EQ B", turno: "Noturno" });
  m.db.rdo_equipamentos.push(
    { rdo_id: "k1", frota: "CC01", categoria: "VEÍCULOS EM GERAL", sub_tipo: "CAMINHÃO CARROCERIA", rdo_diarios: pai("2026-01-08") },
    ...["COMP025", "ROMP2"].map((frota) => ({ rdo_id: "k1", frota, categoria: "PEQUENO PORTE", tipo: "X", caminhao_frota: "CC01", rdo_diarios: pai("2026-01-08") })),
    { rdo_id: "k2", frota: "ROMP2", categoria: "PEQUENO PORTE", rdo_diarios: pai("2026-01-10") },
  );
  await abrir();
  const botao = await screen.findByRole("button", { name: /Marcar vários/ });
  await waitFor(() => expect((botao as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(botao);
  fireEvent.click(await screen.findByRole("checkbox", { name: /CC01/ }));
  fireEvent.click(screen.getByRole("button", { name: "Adicionar 1 equipamento" }));
  const kit = await screen.findByRole("region", { name: "Kit do caminhão CC01" });
  fireEvent.change(within(kit).getByLabelText("Motivo de COMP025 não ter vindo"), { target: { value: "Ficou na obra" } });
  expect(screen.queryByText("Lançado também em outro RDO deste dia")).toBeNull();
  fireEvent.click(within(kit).getByRole("checkbox", { name: /ROMP2/ }));
  expect((screen.getByLabelText("Veio em qual caminhão?") as HTMLSelectElement).value).toBe("CC01");
  expect(screen.getByText("Lançado também em outro RDO deste dia").parentElement!.textContent).toContain("ROMP2: OGS 777, equipe EQ B, turno Noturno");
  expect((within(kit).getByLabelText("Motivo de COMP025 não ter vindo") as HTMLSelectElement).value).toBe("Ficou na obra");
  fireEvent.click(within(kit).getByRole("checkbox", { name: /COMP025/ }));
  expect(within(kit).queryByLabelText(/Motivo de COMP025/)).toBeNull();
});

it("o apontador escolhe os equipamentos do kit de cada caminhão, mesmo sem histórico", async () => {
  const cad = (frota: string, tipo: string, categoria_rdo: string) => ({ id: frota, frota, tipo, categoria_rdo, status: "ativo", company_id: "c1" });
  m.db.equipamentos.push(cad("CC01", "CAMINHÃO CARROCERIA", "VEÍCULOS"), cad("CC02", "CAMINHÃO CARROCERIA", "VEÍCULOS"), cad("ROMP2", "ROMPEDOR", "PEQUENO PORTE"));
  await abrir();
  const botao = await screen.findByRole("button", { name: /Marcar vários/ });
  await waitFor(() => expect((botao as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(botao);
  for (const nome of [/CC01/, /CC02/]) fireEvent.click(await screen.findByRole("checkbox", { name: nome }));
  fireEvent.click(screen.getByRole("button", { name: "Adicionar 2 equipamentos" }));

  fireEvent.click(await screen.findByRole("button", { name: "Escolher equipamentos para o CC01" }));
  const lista = await screen.findByRole("dialog");
  expect(within(lista).getAllByRole("checkbox")).toHaveLength(2); // só pequeno porte
  fireEvent.click(within(lista).getByRole("checkbox", { name: /COMP025/ }));
  fireEvent.click(within(lista).getByRole("button", { name: "Adicionar 1 equipamento" }));
  const kit = await screen.findByRole("region", { name: "Kit do caminhão CC01" });
  expect(within(kit).getByRole("checkbox", { name: /COMP025/ }).getAttribute("aria-checked")).toBe("true");
  expect((screen.getByLabelText("Veio em qual caminhão?") as HTMLSelectElement).value).toBe("CC01");

  fireEvent.click(screen.getByRole("button", { name: "Escolher equipamentos para o CC02" }));
  const outra = await screen.findByRole("dialog");
  expect((within(outra).getByRole("checkbox", { name: /COMP025.*Está no CC01/ }) as HTMLButtonElement).disabled).toBe(true);
  expect((within(outra).getByRole("checkbox", { name: /ROMP2/ }) as HTMLButtonElement).disabled).toBe(false);
});

const reabrir = async (extra: Linha) => {
  m.db.rdo_diarios.push(rdo("aberto", "2026-01-10", extra));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/rdo?edit=aberto"]}><RdoForm /></MemoryRouter></QueryClientProvider>);
  const caixa = (nome: RegExp) => screen.getByRole("checkbox", { name: nome });
  await screen.findByRole("checkbox", { name: /Sem Equipamentos/ });
  await screen.findByDisplayValue("2026-01-10");
  const marcada = (el: HTMLElement) => el.getAttribute("aria-checked") === "true" || (el as HTMLInputElement).checked === true;
  return () => [/Sem Equipamentos/, /Sem Equipe em Campo/, /Sem efetivos terceirizados/].map((n) => marcada(caixa(n)));
};

it("rascunho reaberto com blocos vazios não marca as caixas \"Sem\" sozinho", async () => {
  const caixas = await reabrir({ status_validacao: "rascunho" });
  expect(caixas()).toEqual([false, false, false]);
});

it("RDO enviado sem linhas continua reabrindo com as caixas \"Sem\" marcadas", async () => {
  const caixas = await reabrir({ status_validacao: "enviado" });
  await waitFor(() => expect(caixas()).toEqual([true, true, true]));
});

it("rascunho reaberto traz os equipamentos e deixa a equipe a preencher", async () => {
  m.db.rdo_equipamentos.push({ id: "x", rdo_id: "aberto", frota: "FA01", categoria: "FRESADORA", tipo: "FRESADORA" });
  const caixas = await reabrir({ status_validacao: "rascunho" });
  expect(screen.getByRole("combobox", { name: /Frota/ }).textContent).toContain("FA01");
  expect(caixas()).toEqual([false, false, false]);
});

it("Pátio enviado sem mão de obra não reabre com a caixa invisível marcada", async () => {
  m.db.rdo_diarios.push(rdo("patio", "2026-01-10", { tipo_rdo: "PATIO", status_validacao: "enviado" }));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/rdo?edit=patio"]}><RdoForm /></MemoryRouter></QueryClientProvider>);
  await screen.findByText("Mão de obra no pátio");
  fireEvent.change(screen.getByPlaceholderText(/Registre aqui/), { target: { value: "mudou" } });
  await waitFor(() => expect(lerRascunho<any>(chaveRascunho("u1", "patio"))?.dados).toMatchObject({ observacoesGerais: "mudou", semEquipeCampo: false }), { timeout: 3000 });
});

it("Pátio reaberto traz os equipamentos gravados e salvar de novo não perde nenhum", async () => {
  m.user = { id: "u1" };
  m.db.rdo_diarios.push(rdo("patio", "2026-01-10", { tipo_rdo: "PATIO", status_validacao: "rascunho", turno: "diurno", obra_nome: "BASE / PÁTIO CENTRAL" }));
  const linhas = [
    { frota: "FA01", categoria: "PATIO", sub_tipo: "Disposição", tipo: "FRESADORA", nome: "W200", patrimonio: null, empresa_dona: null },
    // Saiu do cadastro ativo depois do lançamento: não está na lista de opções.
    { frota: "BC70", categoria: "PATIO", sub_tipo: "Manutenção", tipo: "BOBCAT", nome: "S185", patrimonio: null, empresa_dona: "Troca de pneu" },
  ];
  m.db.rdo_equipamentos.push(...linhas.map((l, i) => ({ id: `p${i}`, rdo_id: "patio", ...l })));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/rdo?edit=patio"]}><RdoForm /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByDisplayValue("Troca de pneu")).toBeTruthy();
  const campos = () => screen.getAllByRole("combobox").map((e) => e.textContent).join("|");
  await waitFor(() => expect(campos()).toMatch(/FRESADORA.*FA01.*Disposição.*BOBCAT.*BC70.*Manutenção/));
  await new Promise((ok) => setTimeout(ok, 200));
  fireEvent.click(screen.getAllByRole("button", { name: /Rascunho/ })[0]);
  await waitFor(() => expect(m.gravado.rdo_equipamentos).toEqual(linhas.map((l) => ({ rdo_id: "patio", ...l }))));
});

it("rascunho com kit reaberto e salvo de novo mantém cada item no seu caminhão", async () => {
  m.user = { id: "u1" };
  m.db.rdo_equipamentos.push(
    { id: "a", rdo_id: "aberto", frota: "CC01", categoria: "VEÍCULOS EM GERAL", sub_tipo: "CAMINHÃO CARROCERIA", tipo: "CAMINHÃO CARROCERIA", caminhao_frota: null },
    { id: "b", rdo_id: "aberto", frota: "COMP025", categoria: "PEQUENO PORTE", tipo: "COMPRESSOR", caminhao_frota: "CC01" },
  );
  const caixas = await reabrir({ status_validacao: "rascunho", turno: "diurno" });
  expect(await screen.findByRole("region", { name: "Kit do caminhão CC01" })).toBeTruthy();
  expect(caixas()).toEqual([false, false, false]);
  fireEvent.click(screen.getAllByRole("button", { name: /Rascunho/ })[0]);
  await waitFor(() => expect(m.gravado.rdo_equipamentos?.map((e) => [e.frota, e.caminhao_frota])).toEqual([["CC01", null], ["COMP025", "CC01"]]));
});
