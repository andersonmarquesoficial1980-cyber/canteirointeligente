import { useCallback, useEffect, useRef, useState } from "react";
import { apagarRascunho, chaveRascunho, gravarRascunho, lerRascunho, type RascunhoLocal } from "@/lib/rdoRascunhoLocal";

interface Opcoes<T> {
  userId?: string;
  rdoId?: string | null;
  dados: T;
  /** false enquanto o RDO em edição ainda está sendo carregado do servidor. */
  pronto: boolean;
  /** Só há o que guardar depois que o usuário começou o RDO. */
  iniciado: boolean;
}

export function useRdoRascunhoLocal<T>({ userId, rdoId, dados, pronto, iniciado }: Opcoes<T>) {
  const chave = userId ? chaveRascunho(userId, rdoId) : null;
  const [encontrado, setEncontrado] = useState<RascunhoLocal<T> | null>(null);
  const [verificado, setVerificado] = useState(false);
  const [salvoEm, setSalvoEm] = useState<number | null>(null);
  const [falhou, setFalhou] = useState(false);
  const base = useRef<string | null>(null);
  const chavesUsadas = useRef(new Set<string>());
  const atual = useRef({ chave, dados, ativo: false });
  atual.current = { chave, dados, ativo: pronto && iniciado && verificado && !encontrado };

  // Procura uma cópia só ao abrir a tela; a chave muda depois, quando o rascunho ganha ID.
  useEffect(() => {
    if (!chave || verificado) return;
    setEncontrado(lerRascunho<T>(chave));
    setVerificado(true);
  }, [chave, verificado]);

  const gravar = useCallback(() => {
    const { chave: k, dados: d, ativo } = atual.current;
    if (!k || !ativo) return;
    const json = JSON.stringify(d);
    if (json === base.current) return;
    const quando = gravarRascunho(k, json);
    setFalhou(quando === null);
    if (quando === null) return;
    base.current = json;
    chavesUsadas.current.add(k);
    setSalvoEm(quando);
  }, []);

  // Ponto de partida: o que veio do servidor não conta como alteração.
  useEffect(() => {
    if (pronto && verificado && !encontrado && base.current === null) base.current = JSON.stringify(atual.current.dados);
  }, [pronto, verificado, encontrado]);

  const json = JSON.stringify(dados);
  useEffect(() => {
    const t = setTimeout(gravar, 800);
    return () => clearTimeout(t);
  }, [json, pronto, iniciado, verificado, encontrado, gravar]);

  // Celular troca de app ou fecha a aba: grava na hora.
  useEffect(() => {
    const aoEsconder = () => { if (document.visibilityState === "hidden") gravar(); };
    window.addEventListener("pagehide", gravar);
    document.addEventListener("visibilitychange", aoEsconder);
    return () => {
      window.removeEventListener("pagehide", gravar);
      document.removeEventListener("visibilitychange", aoEsconder);
      gravar();
    };
  }, [gravar]);

  /** Depois de salvar no servidor ou enviar: a cópia local perde a função. */
  const limpar = useCallback(() => {
    // A chave troca quando o rascunho ganha ID; apaga só as cópias deste preenchimento.
    chavesUsadas.current.forEach(apagarRascunho);
    chavesUsadas.current.clear();
    base.current = JSON.stringify(atual.current.dados);
    setSalvoEm(null);
  }, []);

  const descartar = useCallback(() => {
    if (atual.current.chave) apagarRascunho(atual.current.chave);
    setEncontrado(null);
  }, []);

  const continuar = useCallback((aplicar: (dados: T) => void) => {
    if (!encontrado) return;
    aplicar(encontrado.dados);
    base.current = JSON.stringify(encontrado.dados);
    if (atual.current.chave) chavesUsadas.current.add(atual.current.chave);
    setSalvoEm(encontrado.salvoEm);
    setEncontrado(null);
  }, [encontrado]);

  return { encontrado, salvoEm, falhou, limpar, descartar, continuar };
}
