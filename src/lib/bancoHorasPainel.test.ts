import { expect, it } from "vitest";
import { periodoCompetencia, filtrarResumosHe } from "./bancoHorasPainel";
import { analisarEquipesHe, piorAlertaPorResumo } from "./heAnaliseEquipes";

it("Banco de Horas mantém a lista completa e filtra o resumo correto entre homônimos", () => {
  const linhas = [2, 2, 20].map((he, i) => ({
    id: String(i), colaborador_nome: "FICTÍCIO", equipe_label: "Norte", funcao_label: "Teste",
    total_horas_extras_horas: he, credito_horas: he, debito_horas: 0, saldo: he,
  }));
  const mapa = piorAlertaPorResumo(analisarEquipesHe(linhas).alertas);
  expect(filtrarResumosHe(linhas, mapa, false)).toBe(linhas);
  expect(filtrarResumosHe(linhas, mapa, true)).toEqual([linhas[2]]);
  expect(linhas).toHaveLength(3);
});

it("Banco de Horas abre a competência do ajuste e ignora meses inválidos", () => {
  expect(periodoCompetencia("2028-02")).toEqual({ inicio: "2028-02-01", fim: "2028-02-29" });
  expect(periodoCompetencia("2027-02")?.fim).toBe("2027-02-28");
  expect(periodoCompetencia("2026-12")?.fim).toBe("2026-12-31");
  for (const mes of [null, "2026-00", "2026-13", "2026-12-01"]) expect(periodoCompetencia(mes)).toBeNull();
});
