import { describe, expect, it } from "vitest";
import { analisarEquipesHe, piorAlertaPorResumo, type ItemAnaliseHe } from "./heAnaliseEquipes";

// Dados fictícios.
const item = (id: string, equipe: string, he: number, o: Partial<ItemAnaliseHe> = {}): ItemAnaliseHe => ({
  id, equipe_label: equipe, colaborador_nome: `PESSOA ${id}`, funcao_label: "AJUDANTE", total_horas_extras_horas: he,
  credito_horas: he, debito_horas: 0, saldo: he, ...o,
});

describe("regra atual de alertas por equipe (movida sem mudança)", () => {
  it("limites originais em horas no mês: 8 h crítico, 4 h alerta, 2 h atenção (com 3+ pessoas)", () => {
    const r = analisarEquipesHe([item("a", "N", 10), item("b", "N", 10), item("c", "N", 10), item("d", "N", 18), item("e", "N", 16), item("f", "N", 12.5)]);
    const sev = Object.fromEntries(r.alertas.map((x) => [x.resumo_id, x.severidade]));
    expect(sev.d).toBe("CRITICO");
    expect(sev.e).toBe("ALERTA");
    expect(r.totalEquipes).toBe(1);
    expect(r.resumoPorEquipe[0]).toMatchObject({ equipe: "N", colaboradores: 6, mediana_he: 11.25 });
  });

  it("equipe de uma pessoa não gera alerta; sem equipe vira 'Sem equipe'", () => {
    const r = analisarEquipesHe([item("a", "", 30)]);
    expect(r.alertas).toEqual([]);
    expect(r.resumoPorEquipe[0].equipe).toBe("Sem equipe");
  });

  it("escala por dia só muda a unidade dos limites absolutos", () => {
    const porMes = analisarEquipesHe([item("a", "N", 10), item("b", "N", 10), item("c", "N", 14.5)]);
    const porDia = analisarEquipesHe([item("a", "N", 10 / 22), item("b", "N", 10 / 22), item("c", "N", 14.5 / 22)], { escalaHoras: 1 / 22 });
    expect(porDia.alertas.map((x) => [x.resumo_id, x.severidade])).toEqual(porMes.alertas.map((x) => [x.resumo_id, x.severidade]));
    expect(porDia.resumoPorEquipe[0].risco_nivel).toBe(porMes.resumoPorEquipe[0].risco_nivel);
  });

  it("pior alerta por resumo é chaveado pelo id (homônimos não se misturam)", () => {
    const r = analisarEquipesHe([item("a", "N", 10), item("b", "N", 10), item("x", "N", 30, { colaborador_nome: "MESMO NOME" }), item("y", "S", 1, { colaborador_nome: "MESMO NOME" }), item("z", "S", 1), item("w", "S", 1)]);
    const m = piorAlertaPorResumo(r.alertas);
    expect(m.has("x")).toBe(true);
    expect(m.has("y")).toBe(false);
  });
});
