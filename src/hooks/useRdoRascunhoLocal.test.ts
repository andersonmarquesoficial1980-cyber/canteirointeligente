import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRdoRascunhoLocal } from "./useRdoRascunhoLocal";
import { chaveRascunho, gravarRascunho, lerRascunho, VALIDADE_MS } from "@/lib/rdoRascunhoLocal";

const novo = chaveRascunho("u1");
type P = { rdoId?: string | null; dados: { v: string }; pronto: boolean; iniciado: boolean };
const montar = (p: P) => renderHook((x: P) => useRdoRascunhoLocal({ userId: "u1", ...x }), { initialProps: p });
const espera = () => act(() => { vi.advanceTimersByTime(1000); });

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe("cópia automática do RDO", () => {
  it("guarda só depois de iniciado e ao mudar", () => {
    const h = montar({ dados: { v: "" }, pronto: true, iniciado: false });
    h.rerender({ dados: { v: "a" }, pronto: true, iniciado: false }); espera();
    expect(lerRascunho(novo)).toBeNull();
    h.rerender({ dados: { v: "b" }, pronto: true, iniciado: true }); espera();
    expect(lerRascunho<{ v: string }>(novo)?.dados.v).toBe("b");
  });
  it("abrir um RDO salvo sem alterar não cria cópia", () => {
    const h = montar({ rdoId: "r", dados: { v: "" }, pronto: false, iniciado: false });
    h.rerender({ rdoId: "r", dados: { v: "servidor" }, pronto: true, iniciado: true }); espera(); h.unmount();
    expect(lerRascunho(chaveRascunho("u1", "r"))).toBeNull();
  });
  it("não sobrescreve a cópia encontrada antes da escolha, e continua a partir dela", () => {
    gravarRascunho(novo, '{"v":"antigo"}');
    const h = montar({ dados: { v: "" }, pronto: true, iniciado: true });
    h.rerender({ dados: { v: "x" }, pronto: true, iniciado: true }); espera();
    expect(lerRascunho<{ v: string }>(novo)?.dados.v).toBe("antigo");
    const aplicar = vi.fn(); act(() => h.result.current.continuar(aplicar));
    expect(aplicar).toHaveBeenCalledWith({ v: "antigo" });
    expect(h.result.current.encontrado).toBeNull();
  });
  it("limpar apaga também a cópia feita antes de o rascunho ganhar ID, sem tocar em outra", () => {
    gravarRascunho(chaveRascunho("u1", "outro"), '{"v":"z"}');
    const h = montar({ dados: { v: "" }, pronto: true, iniciado: true });
    h.rerender({ dados: { v: "a" }, pronto: true, iniciado: true }); espera();
    h.rerender({ rdoId: "r", dados: { v: "a" }, pronto: true, iniciado: true });
    act(() => h.result.current.limpar()); h.unmount();
    expect(lerRascunho(novo)).toBeNull();
    expect(lerRascunho(chaveRascunho("u1", "r"))).toBeNull();
    expect(lerRascunho(chaveRascunho("u1", "outro"))).not.toBeNull();
  });
  it("grava na hora ao sair da tela e descarta cópia vencida", () => {
    const h = montar({ dados: { v: "" }, pronto: true, iniciado: true });
    h.rerender({ dados: { v: "fim" }, pronto: true, iniciado: true }); h.unmount();
    expect(lerRascunho<{ v: string }>(novo)?.dados.v).toBe("fim");
    expect(lerRascunho(novo, Date.now() + VALIDADE_MS + 1)).toBeNull();
  });
});
