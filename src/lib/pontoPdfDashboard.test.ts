import { describe, expect, it } from "vitest";
import { analisarPdfPorDia, linkAjustePdf, totaisNaoLidos, type DiaPdf, type ResumoPdf } from "./pontoPdfDashboard";
import { hm } from "./pontoDashboard";
import type { EfetivoRef, RdoRef } from "./pontoExcelConferencia";

// Tudo fictício: pessoas, matrículas, equipes e horas inventadas.
const COMP = "2026-11-01";
const INI = "2026-11-01";
const FIM = "2026-11-30";
const B = ["07:00", "11:00", "12:00", "18:00", null, null];

const resumo = (id: string, o: Partial<ResumoPdf> = {}): ResumoPdf => ({
  id, employee_id: `emp-${id}`, colaborador_nome: `PESSOA ${id.toUpperCase()}`, equipe_cadastro: "Equipe Cadastro",
  funcao_cadastro: "AJUDANTE", matricula_cadastro: null,
  he_70_horas: 0, he_100_horas: 0, total_horas_extras_horas: 0, credito_horas: 0, debito_horas: 0, horas_normais: 160, adicional_noturno_horas: 0,
  inicial: null, ajustes_dia: [], ...o,
});
const dia = (rid: string, mat: string | null, data: string, he70: number, he100 = 0, o: Partial<DiaPdf> = {}): DiaPdf => ({
  resumo_id: rid, matricula_pdf: mat, data, batidas: B, credito_horas: he70 + he100, debito_horas: 0, horas_normais: 8,
  he_70_horas: he70, he_100_horas: he100, adicional_noturno_horas: 0, ...o,
});
const RDOS = [
  { id: "a", data: "2026-11-03", equipe: "Equipe Norte" }, { id: "b", data: "2026-11-04", equipe: "Equipe Norte" },
  { id: "c", data: "2026-11-05", equipe: "Equipe Sul" }, { id: "d", data: "2026-11-07", equipe: "Equipe Norte" },
  { id: "e", data: "2026-11-07", equipe: "Equipe Sul" }, { id: "f", data: "2026-11-10", equipe: "Equipe Sul" },
  { id: "g", data: "2026-11-03", equipe: "" },
];
const EFETIVO = [
  ...["a", "b", "c", "d", "e", "f"].map((rdo_id) => ({ rdo_id, employee_id: null, matricula: "10" })),
  { rdo_id: "g", employee_id: null, matricula: "20" },
];

function cenario(resumos: ResumoPdf[], dias: DiaPdf[], rdos: RdoRef[] = RDOS, efetivo: EfetivoRef[] = EFETIVO) {
  return analisarPdfPorDia({ competencia: COMP, inicio: INI, fim: FIM, resumos, dias, empregados: [], rdos, efetivo });
}

describe("PDF por dia × RDO", () => {
  const p10 = resumo("p10", { he_70_horas: 8, he_100_horas: 4, total_horas_extras_horas: 12, credito_horas: 12 });
  const dias10 = [
    dia("p10", "0010", "2026-11-03", 2), dia("p10", "0010", "2026-11-04", 2), dia("p10", "0010", "2026-11-05", 3),
    dia("p10", "0010", "2026-11-06", 1), dia("p10", "0010", "2026-11-07", 0, 4),
    dia("p10", "0010", "2026-11-10", 0, 0, { credito_horas: 0, horas_normais: 0 }), // linha sem bloco de totais
  ];

  it("não joga o total mensal numa equipe: distribui por dia e separa motivos", () => {
    const a = cenario([p10], dias10);
    expect(a.ranking.map((t) => [t.equipe, hm(t.heTotal)])).toEqual([["Equipe Norte", "4:00"], ["Equipe Sul", "3:00"]]);
    expect(a.rankingPeriodo.pendencias.map((p) => [p.status, hm(p.heTotal)])).toEqual([["equipes_multiplas", "4:00"], ["sem_rdo", "1:00"]]);
    expect(hm(a.heTotalPdf)).toBe("12:00");
    expect(a.heAtribuida + a.hePendenteDias).toBeCloseTo(12);
    expect(a.pessoasConferidas).toBe(1);
  });

  it("dia com batidas e sem totais lidos não vira zero na equipe", () => {
    const a = cenario([p10], dias10);
    expect(a.diasSemTotais).toEqual([{ resumo_id: "p10", nome: "PESSOA P10", matricula: "10", data: "2026-11-10" }]);
    expect(a.vinculadas.some((v) => v.data === "2026-11-10")).toBe(false);
    expect(totaisNaoLidos(dias10[5])).toBe(true);
    expect(totaisNaoLidos({ ...dias10[5], batidas: [null, null, null, null, null, null] })).toBe(false);
  });

  it("liderança considera HE de dias e de pessoas fora do ranking", () => {
    const a = cenario([p10], dias10);
    expect(a.lideranca).toMatchObject({ tipo: "em_aberto", lider: { equipe: "Equipe Norte" }, hePendente: 5 });
  });

  it("RDO sem equipe: pendência própria, sem inferir equipe", () => {
    const p20 = resumo("p20", { he_70_horas: 1, total_horas_extras_horas: 1, credito_horas: 1 });
    const a = cenario([p20], [dia("p20", "20", "2026-11-03", 1)]);
    expect(a.ranking).toEqual([]);
    expect(a.rankingPeriodo.pendencias.map((p) => p.status)).toEqual(["rdo_sem_equipe"]);
  });

  it("soma diária diferente do mensal (ex.: data repetida): pessoa inteira fora, sem distribuir", () => {
    const r = resumo("p10", { he_70_horas: 10, total_horas_extras_horas: 10, credito_horas: 10 });
    const a = cenario([r], [dia("p10", "10", "2026-11-03", 2), dia("p10", "10", "2026-11-04", 2)]);
    expect(a.pessoasFora).toEqual([{ resumo_id: "p10", nome: "PESSOA P10", motivo: "diario_nao_confere", heTotal: 10, detalhe: "dias 4 h × mensal 10 h" }]);
    expect(a.ranking).toEqual([]);
    expect(a.lideranca).toEqual({ tipo: "sem_ranking", hePendente: 10 });
  });

  it("após ajuste, confere pelo total original e mostra a diferença do ajuste na equipe do dia", () => {
    const r = { ...p10, he_70_horas: 7, total_horas_extras_horas: 11, inicial: { he_70_horas: 8, he_100_horas: 4 }, ajustes_dia: [{ data: "2026-11-05", he_dia_antes: 3, he_dia_depois: 2 }, { data: "2026-11-06", he_dia_antes: 1, he_dia_depois: 1 }] };
    const a = cenario([r], dias10);
    expect(a.pessoasConferidas).toBe(1);
    expect(a.ajustes).toEqual([{ equipe: "Equipe Sul", status: "ok", delta: -1, dias: 1 }]);
    expect(hm(a.ranking.find((t) => t.equipe === "Equipe Sul")!.heTotal)).toBe("3:00"); // ranking = valores do PDF; ajuste à parte
  });

  it("matrícula: do PDF, do cadastro (marcada) ou ausente; divergência fica fora", () => {
    const base = { he_70_horas: 2, total_horas_extras_horas: 2, credito_horas: 2 };
    const cad = cenario([resumo("p10", { ...base, matricula_cadastro: "10" })], [dia("p10", null, "2026-11-03", 2)]);
    expect(cad.matriculaDoCadastro).toBe(1);
    expect(cad.ranking[0].equipe).toBe("Equipe Norte");
    const sem = cenario([resumo("p10", base)], [dia("p10", null, "2026-11-03", 2)]);
    expect(sem.pessoasFora[0].motivo).toBe("sem_matricula");
    const div = cenario([resumo("p10", { ...base, matricula_cadastro: "99" })], [dia("p10", "10", "2026-11-03", 2)]);
    expect(div.pessoasFora[0]).toMatchObject({ motivo: "matricula_diverge", detalhe: "PDF 10 × cadastro 99" });
  });

  it("matrícula repetida no cadastro e no RDO usa os status de conflito existentes", () => {
    const base = { he_70_horas: 2, total_horas_extras_horas: 2, credito_horas: 2 };
    const conflito = cenario([resumo("p10", base)], [dia("p10", "10", "2026-11-03", 2)], RDOS,
      [{ rdo_id: "a", employee_id: null, matricula: "10", nome: "PESSOA A" }, { rdo_id: "b", employee_id: null, matricula: "10", nome: "PESSOA B" }, { rdo_id: "a", employee_id: null, matricula: "10", nome: "OUTRA PESSOA" }]);
    expect(conflito.ranking.length + conflito.rankingPeriodo.pendencias.length).toBeGreaterThan(0);
    const repetida = analisarPdfPorDia({ competencia: COMP, inicio: INI, fim: FIM, resumos: [resumo("p10", base)], dias: [dia("p10", "10", "2026-11-03", 2)], rdos: RDOS, efetivo: EFETIVO,
      empregados: [{ id: "x1", matricula: "10" }, { id: "x2", matricula: "010" }] });
    expect(repetida.rankingPeriodo.pendencias.map((p) => p.status)).toContain("matricula_repetida_cadastro");
  });

  it("resumo zerado e sem dias ficam fora, rotulados; estimativa não entra", () => {
    const a = cenario([resumo("z", { horas_normais: 0 }), resumo("s", { he_70_horas: 3, total_horas_extras_horas: 3, credito_horas: 3 })], []);
    expect(a.pessoasFora.map((p) => [p.motivo, p.heTotal])).toEqual([["resumo_zerado", 0], ["sem_dias_pdf", 3]]);
    expect(a.alertasRegraAtual.resumoPorEquipe.reduce((s, e) => s + e.colaboradores, 0)).toBe(1);
  });

  it("alertas por dia no RDO: compara HE/dia só com quem tem dias suficientes; alerta leva o id do resumo", () => {
    const resumos: ResumoPdf[] = []; const dias: DiaPdf[] = []; const rdos: RdoRef[] = []; const ef: EfetivoRef[] = [];
    const datas = ["2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"];
    datas.forEach((d, i) => rdos.push({ id: `r${i}`, data: d, equipe: "Equipe Norte" }));
    const pessoas: Array<[string, number]> = [["a", 1], ["b", 1], ["c", 1], ["d", 1], ["e", 4]];
    for (const [id, hpd] of pessoas) {
      resumos.push(resumo(id, { he_70_horas: hpd * 4, total_horas_extras_horas: hpd * 4, credito_horas: hpd * 4 }));
      datas.forEach((d, i) => { dias.push(dia(id, id, d, hpd)); ef.push({ rdo_id: `r${i}`, employee_id: null, matricula: id }); });
    }
    // pessoa com só 1 dia na equipe: não entra na comparação
    resumos.push(resumo("f", { he_70_horas: 9, total_horas_extras_horas: 9, credito_horas: 9 }));
    dias.push(dia("f", "f", "2026-11-03", 9)); ef.push({ rdo_id: "r0", employee_id: null, matricula: "f" });
    const a = cenario(resumos, dias, rdos, ef);
    expect(a.alertasPorDia.alertas.map((x) => [x.resumo_id, x.severidade])).toEqual([["e", "CRITICO"]]);
    expect(a.poucosDias.map((p) => [p.resumo_id, p.dias])).toEqual([["f", 1]]);
    expect(a.pessoaEquipe.find((p) => p.resumo_id === "e")).toMatchObject({ dias: 4, heTotal: 16, hePorDia: 4 });
  });

  it("link do ajuste abre a Conferência na competência e no resumo, com retorno ao dashboard", () => {
    expect(linkAjustePdf(COMP, "p10")).toBe("/rh/conferencia-ponto-pdf?competencia=2026-11&ajuste=p10&returnTo=%2Fdashboards%2Fconferencia-ponto");
  });
});
