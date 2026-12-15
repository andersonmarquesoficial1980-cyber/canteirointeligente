import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSessionCache } from "@/lib/sessionCache";
import { act, renderHook, waitFor } from "@testing-library/react";
import { usePermissions } from "./usePermissions";

type PgError = { message: string; code?: string } | null;
const state = vi.hoisted(() => ({
  role: "admin",
  perms: { is_admin: false, modulo_relatorios: true } as Record<string, boolean>,
  error: null as null | { message: string },
  // fila de respostas da consulta de profiles; quando vazia usa o perfil normal
  profileQueue: [] as Array<{ data: unknown; error: PgError }>,
  profileCalls: 0,
  authCallback: null as null | ((event: string, session: unknown) => void),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } } }),
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        state.authCallback = cb;
        return { data: { subscription: { unsubscribe: () => { state.authCallback = null; } } } };
      },
    },
    from: () => ({
      select: () => ({ eq: () => ({
        single: async () => {
          state.profileCalls++;
          const next = state.profileQueue.shift();
          if (next) return next;
          return { data: { role: state.role, company_id: "company" }, error: null };
        },
        maybeSingle: async () => ({ data: state.perms, error: state.error }),
      }) }),
    }),
  },
}));

beforeEach(() => {
  clearSessionCache();
  state.role = "admin";
  state.perms = { is_admin: false, modulo_relatorios: true };
  state.profileQueue = [];
  state.profileCalls = 0;
});
afterEach(() => vi.useRealTimers());

describe("permissões individuais", () => {
  it("perfil admin legado não ignora as permissões individuais", async () => {
    state.role = "admin";
    const { result } = renderHook(() => usePermissions());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.permissions?.is_admin).toBe(false);
    expect(result.current.permissions?.modulo_relatorios).toBe(true);
  });
  it("superadmin continua com acesso total", async () => {
    state.role = "superadmin";
    const { result } = renderHook(() => usePermissions());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.permissions?.is_admin).toBe(true);
  });
});

describe("aviso 'Acesso pendente de configuração' (semPerfil)", () => {
  it("falha de rede não mostra o aviso e recarrega após as tentativas", async () => {
    vi.useFakeTimers();
    state.profileQueue = [
      { data: null, error: { message: "Failed to fetch" } },
      { data: null, error: { message: "Failed to fetch" } },
    ];
    const { result } = renderHook(() => usePermissions());
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.semPerfil).toBe(false);
    expect(result.current.loading).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(result.current.semPerfil).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(state.profileCalls).toBe(3);
    expect(result.current.semPerfil).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.permissions?.modulo_relatorios).toBe(true);
  });

  it("falha persistente (4 tentativas) nunca mostra o aviso", async () => {
    vi.useFakeTimers();
    state.profileQueue = Array.from({ length: 10 }, () => ({ data: null, error: { message: "Failed to fetch" } }));
    const { result } = renderHook(() => usePermissions());
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(state.profileCalls).toBe(4);
    expect(result.current.semPerfil).toBe(false);
    expect(result.current.loading).toBe(false);
  });

  it("PGRST116 (perfil inexistente) continua mostrando o aviso, sem retry", async () => {
    state.profileQueue = [{ data: null, error: { message: "0 rows", code: "PGRST116" } }];
    const { result } = renderHook(() => usePermissions());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.semPerfil).toBe(true);
    expect(state.profileCalls).toBe(1);
  });

  it("perfil vazio sem erro também mostra o aviso", async () => {
    state.profileQueue = [{ data: null, error: null }];
    const { result } = renderHook(() => usePermissions());
    await waitFor(() => expect(result.current.semPerfil).toBe(true));
  });
});

describe("renovação de sessão", () => {
  it.each(["TOKEN_REFRESHED", "SIGNED_IN"])("%s limpa o cache e recarrega as permissões", async (event) => {
    const { result } = renderHook(() => usePermissions());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.permissions?.modulo_relatorios).toBe(true);
    const calls = state.profileCalls;

    state.perms = { is_admin: false, modulo_relatorios: false };
    act(() => { state.authCallback?.(event, { user: { id: "u1" } }); });
    await waitFor(() => expect(result.current.permissions?.modulo_relatorios).toBe(false));
    expect(state.profileCalls).toBe(calls + 1);
  });
});
