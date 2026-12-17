import { describe, expect, it, vi } from "vitest";
import { PONTO_DASHBOARD_PDF_RPC_HABILITADO, carregarPdfRpc, carregarPdfTabelas } from "./pontoPdfFonte";
import { SemAcessoPonto } from "./pontoDashboardFonte";
import type { ClienteLeitura } from "./pontoExcelConferencia";

// Tudo fictício.
const JOB = "11111111-1111-1111-1111-111111111111";
const TABELAS: Record<string, unknown[]> = {
  ponto_he_resumo_mensal: [{
    id: "res-1", employee_id: "emp-1", colaborador_nome: "PESSOA FICTICIA", he_70_horas: "3", he_100_horas: 0, total_horas_extras_horas: 3,
    credito_horas: 3, debito_horas: 0, horas_normais: 16, adicional_noturno_horas: 0,
    job_id: JOB, ini70: "3", ini100: "0", data0: "2026-11-03", antes0: "2", depois0: "1",
    data1: "2026-12-01", antes1: "2", depois1: "0",
  }],
  ponto_he_import_jobs: [{ id: JOB }],
  employees: [{ id: "emp-1", equipe: "Equipe Cadastro", role: "AJUDANTE", matricula: "7" }],
  ponto_he_import_colaboradores: [{ id: "col-1", job_id: JOB, fonte_nome: "PESSOA FICTICIA", fonte_matricula: "007" }],
  ponto_he_import_batidas: [
    { colaborador_id: "col-1", data: "2026-11-03", entrada1: "07:00", saida1: "11:00", entrada2: "12:00", saida2: "18:00", entrada3: null, saida3: null, he_70_horas: 2, credito_horas: 2, horas_normais: 8 },
    { colaborador_id: "col-outro", data: "2026-11-03", entrada1: "07:00", saida1: null, entrada2: null, saida2: null, entrada3: null, saida3: null, he_70_horas: 9 },
  ],
};
function fakeTabelas(tabelas = TABELAS) {
  const chamadas = vi.fn();
  const lidas: string[] = [];
  const sb = {
    from(t: string) {
      lidas.push(t);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "gte", "lte"]) q[m] = (...args: unknown[]) => { chamadas(t, m, ...args); return q; };
      for (const m of ["insert", "update", "upsert", "delete"]) q[m] = () => { throw new Error("escrita proibida"); };
      q.range = async () => ({ data: tabelas[t] ?? [], error: null });
      return q;
    },
  };
  return { sb: sb as unknown as ClienteLeitura, lidas, chamadas };
}

describe("leitura do PDF para o dashboard", () => {
  it("tabelas: liga resumo → job → colaborador → dias e entrega só os campos necessários", async () => {
    const { sb, lidas } = fakeTabelas();
    const r = await carregarPdfTabelas(sb, "empresa-ficticia", "2026-11-01");
    expect(r.resumos[0]).toMatchObject({ id: "res-1", he_70_horas: 3, equipe_cadastro: "Equipe Cadastro", matricula_cadastro: "7", inicial: { he_70_horas: 3, he_100_horas: 0 } });
    expect(r.resumos[0].ajustes_dia).toEqual([{ data: "2026-11-03", he_dia_antes: 2, he_dia_depois: 1 }]);
    expect(r.dias).toEqual([{ resumo_id: "res-1", matricula_pdf: "007", data: "2026-11-03", batidas: ["07:00", "11:00", "12:00", "18:00", null, null], credito_horas: 2, debito_horas: 0, horas_normais: 8, he_70_horas: 2, he_100_horas: 0, adicional_noturno_horas: 0 }]);
    expect(new Set(lidas)).toEqual(new Set(["ponto_he_resumo_mensal", "employees", "ponto_he_import_jobs", "ponto_he_import_colaboradores", "ponto_he_import_batidas"]));
  });

  it("servidor: recusa 42501 vira sem acesso; argumentos só empresa e competência", async () => {
    const rpc = vi.fn(() => ({ range: async () => ({ data: null, error: { code: "42501", message: "sem acesso" } }) }));
    await expect(carregarPdfRpc({ rpc } as never, "empresa-ficticia", "2026-11-01")).rejects.toBeInstanceOf(SemAcessoPonto);
    expect(rpc).toHaveBeenCalledWith("fn_ponto_dashboard_pdf_resumos", { p_company_id: "empresa-ficticia", p_competencia: "2026-11-01" });
  });
});

it("limita a consulta direta ao mês e não solicita JSON bruto, autor ou motivo", async () => {
  const { sb, chamadas } = fakeTabelas();
  await carregarPdfTabelas(sb, "ficticia", "2026-11-01");
  expect(chamadas).toHaveBeenCalledWith("ponto_he_import_batidas", "gte", "data", "2026-11-01");
  expect(chamadas).toHaveBeenCalledWith("ponto_he_import_batidas", "lte", "data", "2026-11-30");
  for (const [, op, campos] of chamadas.mock.calls) {
    if (op === "select") expect(campos).not.toMatch(/(^|,)(source_)?payload(,|$)|motivo|->>by|daily_adjustments(,|$)|\*/);
  }
});

it("competência inválida não dispara consulta", async () => {
  const rpc = vi.fn();
  await expect(carregarPdfRpc({ rpc } as never, "teste", "2026-11-02")).rejects.toThrow(/inválida/);
  expect(rpc).not.toHaveBeenCalled();
});

it("mantém só os dias inclusivos da competência, mesmo com resposta mais ampla", async () => {
  const dias = ["2028-01-31", "2028-02-01", "2028-02-29", "2028-03-01"].map((data) => ({ data, resumo_id: "teste" }));
  const rpc = (fn: string) => ({ range: async () => ({ data: fn.endsWith("_dias") ? dias : [], error: null }) });
  const r = await carregarPdfRpc({ rpc } as never, "teste", "2028-02-01");
  expect(r.dias.map((d) => d.data)).toEqual(["2028-02-01", "2028-02-29"]);
});

it("não busca batidas sem job PDF aplicado da mesma empresa e competência", async () => {
  const { sb, lidas, chamadas } = fakeTabelas({ ...TABELAS, ponto_he_import_jobs: [] });
  const r = await carregarPdfTabelas(sb, "empresa-A", "2026-11-01");
  for (const [campo, valor] of Object.entries({ company_id: "empresa-A", competencia: "2026-11-01", origem: "pdf", status: "aplicado" })) {
    expect(chamadas).toHaveBeenCalledWith("ponto_he_import_jobs", "eq", campo, valor);
  }
  expect(lidas).not.toContain("ponto_he_import_batidas");
  expect(r.dias).toEqual([]);
});

it("a fonte padrão do PDF corresponde à etapa de publicação", () => {
  expect(PONTO_DASHBOARD_PDF_RPC_HABILITADO).toBe(false);
});
