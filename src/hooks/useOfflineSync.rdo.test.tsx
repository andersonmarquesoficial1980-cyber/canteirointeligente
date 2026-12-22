import "fake-indexeddb/auto";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

type Linha = Record<string, any>;
const st = vi.hoisted(() => ({ online: false, falhar: "", db: {} as Record<string, Record<string, any>[]> }));
vi.mock("@/hooks/useOnlineStatus", () => ({ useOnlineStatus: () => st.online }));
// Banco em memória com as regras que importam: autor obrigatório, chave natural única e id idempotente.
vi.mock("@/integrations/supabase/client", () => {
  const from = (t: string) => {
    const linhas = () => (st.db[t] ||= []);
    const filtros: [string, unknown][] = [];
    let op = "select"; let corpo: any; let um = false;
    const casa = (l: Linha) => filtros.every(([c, v]) => l[c] === v);
    const executar = () => {
      if (op !== "select" && st.falhar === t) return { data: null, error: { message: `falha em ${t}` } };
      if (op === "gravar") {
        for (const l of [].concat(corpo) as Linha[]) {
          if (l.id && linhas().some((x) => x.id === l.id)) continue;
          if (t === "rdo_diarios") {
            if (l.user_id !== "u1") return { data: null, error: { code: "42501", message: "sem autor" } };
            if (linhas().some((x) => x.data === l.data && x.obra_nome === l.obra_nome)) return { data: null, error: { code: "23505", message: "repetido" } };
          }
          linhas().push({ ...l });
        }
        return { data: null, error: null };
      }
      const alvo = linhas().filter(casa);
      if (op === "update") alvo.forEach((l) => Object.assign(l, corpo));
      if (op === "delete") st.db[t] = linhas().filter((l) => !casa(l));
      return { data: um ? alvo[0] ?? null : alvo, error: null };
    };
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      eq: (c: string, v: unknown) => { filtros.push([c, v]); return q; },
      maybeSingle: () => { um = true; return q; },
      upsert: (c: any) => { op = "gravar"; corpo = c; return q; },
      insert: (c: any) => { op = "gravar"; corpo = c; return q; },
      update: (c: any) => { op = "update"; corpo = c; return q; },
      delete: () => { op = "delete"; return q; },
      then: (ok: any, erro: any) => Promise.resolve().then(executar).then(ok, erro),
    };
    return q;
  };
  return { supabase: { from, auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) } } };
});
import { offlineDb } from "@/lib/offlineDb";
import { saveRdoOffline, useOfflineSync } from "./useOfflineSync";

const rdo = { data: "2026-12-22", obra_nome: "100", turno: "diurno", tipo_rdo: "CAUQ", preenchido_por: "A", company_id: "c1", clima: "Trabalhou", status_validacao: "enviado" };
const completo = {
  rdoPayload: { ...rdo, user_id: "u1" }, tipoRdo: "CAUQ",
  producaoCauq: { trechos: [{ tipo_servico: "CAPA", comprimento_m: "100", largura_m: "3", espessura_m: "5", densidade: "2,4" }] },
  equipamentos: [{ categoria: "PEQUENO PORTE", frota: "COMP025", tipo: "COMPRESSOR" }, { is_menor: true, patrimonio: "P-1" }],
  nfMassa: [{ nf: "10", placa: "ABC", tonelagem: "20" }],
  efetivo: [{ funcao: "OPERADOR", nome: "Um" }], globalEntrada: "07:00", globalSaida: "17:00",
  terceiros: [{ empresa_id: "e", empresa_nome: "Emp", funcionario_id: "f", funcionario_nome: "Fulano" }],
};
const n = (t: string) => (st.db[t] || []).length;
const pendente = async () => (await offlineDb.pendingRdos.toArray())[0];

beforeEach(async () => { vi.stubGlobal("crypto", webcrypto); st.online = false; st.falhar = ""; st.db = {}; await offlineDb.pendingRdos.clear(); await offlineDb.pendingDiaries.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function tela() {
  const h = renderHook(() => useOfflineSync());
  return (online: boolean) => { st.online = online; h.rerender(); };
}
const guardar = (p: Linha) => act(async () => { await saveRdoOffline(p, "CAUQ"); });

describe("RDO feito sem internet", () => {
  it("chega completo: equipamentos, notas, terceirizados e tonelagem", async () => {
    const rede = tela(); await guardar(completo); rede(true);
    await waitFor(async () => expect((await pendente()).synced).toBe(true));
    expect(st.db.rdo_equipamentos.map((e) => e.frota || e.patrimonio)).toEqual(["COMP025", "P-1"]);
    expect(st.db.rdo_nf_massa[0]).toMatchObject({ nf: "10", tonelagem: 20 });
    expect(st.db.rdo_efetivo_terceiros[0].funcionario_nome).toBe("Fulano");
    expect(st.db.rdo_producao[0]).toMatchObject({ area_m2: 300, tonelagem: 36 });
    expect(st.db.rdo_efetivo[0].entrada).toBe("07:00");
  });
  it("falha no meio e nova tentativa não duplica nada", async () => {
    st.falhar = "rdo_nf_massa";
    const rede = tela(); await guardar(completo); rede(true);
    await waitFor(async () => expect((await pendente()).syncError).toBe("falha em rdo_nf_massa"));
    st.falhar = ""; rede(false); rede(true);
    await waitFor(async () => expect((await pendente()).synced).toBe(true));
    expect([n("rdo_diarios"), n("rdo_equipamentos"), n("rdo_nf_massa"), n("rdo_efetivo_terceiros")]).toEqual([1, 2, 1, 1]);
  });
  it("edição atualiza o mesmo RDO, troca os lançamentos e mantém o autor", async () => {
    st.db = { rdo_diarios: [{ ...rdo, id: "r9", user_id: "autor" }], rdo_equipamentos: [{ id: "velho", rdo_id: "r9", frota: "X" }, { id: "alheio", rdo_id: "outro", frota: "Y" }] };
    const rede = tela(); await guardar({ ...completo, rdoId: "r9", rdoPayload: { ...rdo, turno: "noturno" } }); rede(true);
    await waitFor(async () => expect((await pendente()).synced).toBe(true));
    expect(st.db.rdo_diarios).toHaveLength(1);
    expect(st.db.rdo_diarios[0]).toMatchObject({ id: "r9", user_id: "autor", turno: "noturno" });
    expect(st.db.rdo_equipamentos.map((e) => e.frota || e.patrimonio).sort()).toEqual(["COMP025", "P-1", "Y"]);
  });
  it("mesmo RDO já existente no servidor é atualizado em vez de travar a fila", async () => {
    st.db = { rdo_diarios: [{ ...rdo, id: "r9", user_id: "u1" }] };
    const rede = tela(); await guardar(completo); rede(true);
    await waitFor(async () => expect((await pendente()).synced).toBe(true));
    expect(n("rdo_diarios")).toBe(1);
    expect(st.db.rdo_equipamentos.every((e) => e.rdo_id === "r9")).toBe(true);
  });
  it("item guardado pela versão antiga, sem autor nem campos novos, ainda sincroniza", async () => {
    const rede = tela(); await guardar({ rdoPayload: rdo, tipoRdo: "CAUQ", efetivo: completo.efetivo, sinalizacaoHorizontal: { tipo: "Bordo" } }); rede(true);
    await waitFor(async () => expect((await pendente()).synced).toBe(true));
    expect(st.db.rdo_diarios[0].user_id).toBe("u1");
    expect([n("rdo_efetivo"), n("rdo_sinalizacao_horizontal"), n("rdo_equipamentos")]).toEqual([1, 1, 0]);
  });
});
