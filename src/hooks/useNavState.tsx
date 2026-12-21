import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { DependencyList, Dispatch, EffectCallback, ReactNode, SetStateAction } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { entrarNoPasso, guardarValor, type PassoHistorico } from "@/lib/navMemory";

const NavMemoryContext = createContext<PassoHistorico | null>(null);

export function NavMemoryProvider({ children }: { children: ReactNode }) {
  const { key, pathname, search } = useLocation();
  const tipo = useNavigationType();
  const passo = useMemo(
    () => entrarNoPasso({ key, path: pathname, url: `${pathname}${search}`, tipo }),
    [key, pathname, search, tipo],
  );
  return <NavMemoryContext.Provider value={passo}>{children}</NavMemoryContext.Provider>;
}

/**
 * useState para aba, filtro e período: o valor volta quando o usuário volta à tela ou atualiza a página.
 *
 * `nome` precisa ser único na tela (padrão "Componente.variavel"). O valor precisa caber em JSON.
 * Não usar para formulários de lançamento, dados carregados do banco nem senhas.
 * Só grava o que mudou, para que padrões como "hoje" continuem sendo recalculados.
 */
export function useNavState<T>(nome: string, inicial: T | (() => T)): [T, Dispatch<SetStateAction<T>>];
export function useNavState<T>(nome: string, inicial: T | (() => T)) {
  const passo = useContext(NavMemoryContext);
  const [padrao] = useState(inicial);
  const [valor, setValor] = useState<T>(() => (passo && nome in passo.valores ? (passo.valores[nome] as T) : padrao));
  const passoRef = useRef(passo);
  const ultimo = useRef<T>(valor);
  const tocado = useRef(!!passo && nome in passo.valores);

  useEffect(() => {
    if (passoRef.current !== passo) {
      // A tela continuou montada e o histórico andou (ex.: aba que cria passo no histórico).
      passoRef.current = passo;
      if (passo && !passo.novo) {
        tocado.current = nome in passo.valores;
        const restaurado = tocado.current ? (passo.valores[nome] as T) : padrao;
        ultimo.current = restaurado;
        setValor(() => restaurado);
        return;
      }
      if (passo && (tocado.current || !Object.is(ultimo.current, valor))) {
        tocado.current = true;
        guardarValor(passo, nome, valor);
      }
      ultimo.current = valor;
      return;
    }
    if (Object.is(ultimo.current, valor)) return;
    ultimo.current = valor;
    tocado.current = true;
    if (passo) guardarValor(passo, nome, valor);
  }, [passo, nome, valor, padrao]);

  return [valor, setValor];
}

/**
 * Relatórios com botão "Buscar": se a lista estava na tela, refaz a busca sozinho ao voltar ou atualizar.
 * `pronto` segura a busca até o que ela precisa (empresa, cadastros) estar carregado.
 */
export function useRefazerBusca(buscou: boolean, pronto: boolean, buscar: () => unknown, nome = "busca") {
  const [guardado, setGuardado] = useNavState(`refazer.${nome}`, false);
  const pendente = useRef(guardado);
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;

  useEffect(() => {
    if (buscou) pendente.current = false;
    if (!pendente.current) {
      setGuardado(buscou);
      return;
    }
    if (!pronto) return;
    pendente.current = false;
    void buscarRef.current();
  }, [buscou, pronto, setGuardado]);
}

/** useEffect que não roda na abertura da tela, só quando alguma dependência muda (ex.: limpar o subtipo ao trocar o tipo). */
export function useEfeitoNaMudanca(efeito: EffectCallback, deps: DependencyList) {
  const anteriores = useRef(deps);
  useEffect(() => {
    if (deps.every((d, i) => Object.is(d, anteriores.current[i]))) return;
    anteriores.current = deps;
    return efeito();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * Item aberto dentro da própria tela (ex.: obra ou funcionário selecionado numa lista).
 * Guarda só o id e reabre o item quando a lista carrega.
 */
export function useSelecaoLembrada<T extends { id: string }>(
  nome: string,
  selecionado: T | null,
  lista: T[],
  abrir: (item: T) => unknown,
) {
  const [idGuardado, setIdGuardado] = useNavState(`selecao.${nome}`, "");
  const pendente = useRef(idGuardado);
  const abrirRef = useRef(abrir);
  abrirRef.current = abrir;
  const idAtual = selecionado?.id || "";

  useEffect(() => {
    if (idAtual) pendente.current = "";
    if (!pendente.current) {
      setIdGuardado(idAtual);
      return;
    }
    if (!lista.length) return;
    const alvo = lista.find((item) => item.id === pendente.current);
    pendente.current = "";
    if (alvo) void abrirRef.current(alvo);
    else setIdGuardado("");
  }, [idAtual, lista, setIdGuardado]);
}
