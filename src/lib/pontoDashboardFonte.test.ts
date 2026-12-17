import { describe, expect, it, vi } from "vitest";
import { FONTE_PONTO_PADRAO, PONTO_DASHBOARD_RPC_HABILITADO, SemAcessoPonto, carregarDiasRpc, carregarImportacaoRpc, type ClienteRpcPaginado } from "./pontoDashboardFonte";

// Dados fictícios.
const linha = (i: number, o: Record<string, unknown> = {}) => ({
  matricula_key: String(i), matricula: String(i), data: "2026-12-07", nome: `PESSOA ${i}`, cargo: null,
  batidas: ["07:00", "17:00", null, null, null, null, null, null], he70_min: 0, he100_min: 0, noturno_min: 0, normais_min: 480, debito_min: 0,
  conflito_pendente: false, ...o,
});

function cliente(paginas: Array<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>) {
  const chamadas: Array<[string, Record<string, unknown>, number, number]> = [];
  const sb: ClienteRpcPaginado = {
    rpc: (fn, args) => ({ range: async (de, ate) => { chamadas.push([fn, args, de, ate]); return paginas[Math.floor(de / 1000)] ?? { data: [], error: null }; } }),
  };
  return { sb, chamadas };
}

describe("fonte de leitura do dashboard de ponto", () => {
  it("ligada após a migração: fonte padrão = servidor", () => {
    expect(PONTO_DASHBOARD_RPC_HABILITADO).toBe(true);
    expect(FONTE_PONTO_PADRAO).toBe("rpc");
  });

  it("pagina a função, converte para dias vigentes e separa conflitos pendentes", async () => {
    const p1 = Array.from({ length: 1000 }, (_, i) => linha(i));
    const { sb, chamadas } = cliente([{ data: p1, error: null }, { data: [linha(1000, { conflito_pendente: true })], error: null }]);
    const r = await carregarDiasRpc(sb, "empresa", "2026-12-07", "2026-12-13");
    expect(r.dias).toHaveLength(1001);
    expect(r.dias[0]).toMatchObject({ id: "0|2026-12-07", vigente: true, matricula: "0", he70_min: 0 });
    expect(r.dias[0]).not.toHaveProperty("conflito_pendente");
    expect([...r.pendentes]).toEqual(["1000|2026-12-07"]);
    expect(chamadas.map((c) => [c[0], c[2], c[3]])).toEqual([["fn_ponto_dashboard_dias", 0, 999], ["fn_ponto_dashboard_dias", 1000, 1999]]);
    expect(chamadas[0][1]).toEqual({ p_company_id: "empresa", p_inicio: "2026-12-07", p_fim: "2026-12-13" });
  });

  it("recusa do servidor (42501) vira SemAcessoPonto; outras falhas viram erro comum", async () => {
    await expect(carregarDiasRpc(cliente([{ data: null, error: { code: "42501", message: "x" } }]).sb, "e", "2026-12-01", "2026-12-02")).rejects.toBeInstanceOf(SemAcessoPonto);
    await expect(carregarImportacaoRpc(cliente([{ data: null, error: { code: "42501" } }]).sb, "e", "2026-12-01", "2026-12-02")).rejects.toBeInstanceOf(SemAcessoPonto);
    const erro = carregarDiasRpc(cliente([{ data: null, error: { code: "22023", message: "período inválido" } }]).sb, "e", "2026-12-01", "2026-12-02");
    await expect(erro).rejects.toThrow("período inválido");
    await expect(erro).rejects.not.toBeInstanceOf(SemAcessoPonto);
  });

  it("importação: uma linha ou nenhuma (ausência não é erro)", async () => {
    const imp = { created_at: "2026-12-15T10:00:00", arquivo_nome: "x.xlsx", data_min: "2026-12-07", data_max: "2026-12-11" };
    expect(await carregarImportacaoRpc(cliente([{ data: [imp], error: null }]).sb, "e", "2026-12-07", "2026-12-13")).toEqual(imp);
    expect(await carregarImportacaoRpc(cliente([{ data: [], error: null }]).sb, "e", "2026-12-07", "2026-12-13")).toBeNull();
    void vi;
  });
});
