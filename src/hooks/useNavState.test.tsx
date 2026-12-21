import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { BrowserRouter, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavMemoryProvider, useEfeitoNaMudanca, useNavState, useRefazerBusca, useSelecaoLembrada } from "./useNavState";
import { useSmartBack } from "./useSmartBack";

const buscarNoBanco = vi.fn();
const OBRAS = [{ id: "o1", nome: "Obra 1" }, { id: "o2", nome: "Obra 2" }];

function Relatorio() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  const [params, setParams] = useSearchParams();
  const [ogs, setOgs] = useNavState("Relatorio.ogs", "");
  const [tipo, setTipo] = useNavState("Relatorio.tipo", "todos");
  const [frota, setFrota] = useNavState("Relatorio.frota", "todas");
  const [buscou, setBuscou] = useState(false);
  const [obra, setObra] = useState<(typeof OBRAS)[number] | null>(null);
  useEfeitoNaMudanca(() => { setFrota("todas"); }, [tipo]);
  const buscar = () => { setBuscou(true); buscarNoBanco(ogs); };
  useRefazerBusca(buscou, true, buscar);
  useSelecaoLembrada("Relatorio", obra, OBRAS, (o) => setObra(o));
  return <div>
    <h1>Relatório</h1>
    <input aria-label="ogs" value={ogs} onChange={(e) => setOgs(e.target.value)} />
    <p data-testid="estado">{`${tipo}|${frota}|${buscou}|${obra?.nome ?? "-"}|${params.get("aba") ?? "inicio"}`}</p>
    <button onClick={() => setTipo("caminhao")}>tipo</button>
    <button onClick={() => setFrota("CM01")}>frota</button>
    <button onClick={buscar}>buscar</button>
    <button onClick={() => setObra(OBRAS[1])}>obra</button>
    <button onClick={() => setParams({ q: "1" }, { replace: true })}>query</button>
    <button onClick={() => setParams({ aba: "quadro" })}>quadro</button>
    <button onClick={() => navigate("/detalhe?returnTo=%2Frelatorio%3Frestore%3D1")}>detalhe</button>
    <button onClick={goBack}>voltar</button>
  </div>;
}
function Detalhe() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  return <div><h1>Detalhe</h1><button onClick={goBack}>voltar</button><button onClick={() => navigate("/relatorio")}>menu relatorio</button></div>;
}
function Inicio() {
  const navigate = useNavigate();
  return <div><h1>Início</h1><button onClick={() => navigate("/relatorio")}>abrir</button></div>;
}
const abrirApp = () => render(<BrowserRouter><NavMemoryProvider><Routes>
  <Route path="/" element={<Inicio />} /><Route path="/relatorio" element={<Relatorio />} /><Route path="/detalhe" element={<Detalhe />} />
</Routes></NavMemoryProvider></BrowserRouter>);
const clicar = (nome: string) => fireEvent.click(screen.getByRole("button", { name: nome }));
const titulo = (nome: string) => screen.findByRole("heading", { name: nome });
const estado = () => screen.getByTestId("estado").textContent;

describe("memória de navegação", () => {
  beforeEach(() => {
    sessionStorage.clear();
    buscarNoBanco.mockClear();
    window.history.pushState(null, "", "/");
  });
  afterEach(cleanup);

  const preencher = async () => {
    clicar("abrir");
    await titulo("Relatório");
    fireEvent.change(screen.getByLabelText("ogs"), { target: { value: "123" } });
    clicar("tipo");
    clicar("frota");
    clicar("obra");
    clicar("buscar");
    expect(estado()).toBe("caminhao|CM01|true|Obra 2|inicio");
  };

  it("volta com os filtros, refaz a busca e não duplica a tela no histórico", async () => {
    abrirApp();
    await preencher();
    clicar("detalhe");
    await titulo("Detalhe");
    clicar("voltar");
    await titulo("Relatório");
    await waitFor(() => expect(estado()).toBe("caminhao|CM01|true|Obra 2|inicio"));
    expect(screen.getByLabelText("ogs")).toHaveValue("123");
    expect(buscarNoBanco).toHaveBeenCalledTimes(2);
    expect(buscarNoBanco).toHaveBeenLastCalledWith("123");
    clicar("voltar");
    await titulo("Início");
  });

  it("atualizar a página mantém filtros, mesmo depois de a tela trocar a query", async () => {
    abrirApp();
    await preencher();
    clicar("query");
    cleanup();
    abrirApp();
    await waitFor(() => expect(estado()).toBe("caminhao|CM01|true|Obra 2|inicio"));
    expect(screen.getByLabelText("ogs")).toHaveValue("123");
  });

  it("entrar de novo pelo menu abre com os valores padrão", async () => {
    abrirApp();
    await preencher();
    clicar("detalhe");
    await titulo("Detalhe");
    clicar("menu relatorio");
    await titulo("Relatório");
    expect(estado()).toBe("todos|todas|false|-|inicio");
    expect(buscarNoBanco).toHaveBeenCalledTimes(1);
  });

  it("aba na URL: voltar retorna à aba anterior com os filtros dela", async () => {
    abrirApp();
    await preencher();
    clicar("quadro");
    fireEvent.change(screen.getByLabelText("ogs"), { target: { value: "999" } });
    act(() => { window.history.back(); });
    await waitFor(() => expect(estado()).toContain("|inicio"));
    await waitFor(() => expect(screen.getByLabelText("ogs")).toHaveValue("123"));
  });

  it("sem histórico, voltar usa o returnTo", async () => {
    window.history.replaceState(null, "", "/detalhe?returnTo=%2Frelatorio");
    abrirApp();
    clicar("voltar");
    await titulo("Relatório");
  });
});
