import { describe, expect, it } from "vitest";
import { analisarBatidas, calcularRanking, indexarRdo, vincularEquipes, type EfetivoRef, type RdoRef } from "./pontoExcelConferencia";
import { diaSalvoParaLinha, type DiaSalvo } from "./pontoExcelHistorico";
import { datasDoPeriodo, filtrarDetalhes, hm, montarPainelPonto, periodoDoPreset, podeVerHistoricoPonto } from "./pontoDashboard";

// Todos os dados são fictícios (pessoas, matrículas e equipes inventadas).
const INI = "2026-12-07";
const FIM = "2026-12-13";

const dia = (mat: string, data: string, o: Partial<DiaSalvo> = {}): DiaSalvo => ({
  id: `${mat}-${data}`, matricula_key: mat, matricula: mat, data, nome: `PESSOA ${mat}`, cargo: "AJUDANTE",
  batidas: ["07:00", "11:00", "12:00", "17:00", null, null, null, null],
  he70_min: 0, he100_min: 0, noturno_min: 0, normais_min: 480, debito_min: 0, vigente: true, ...o,
} as DiaSalvo);

function apurar(dias: DiaSalvo[], rdos: RdoRef[], efetivo: EfetivoRef[]) {
  const linhas = dias.map(diaSalvoParaLinha);
  const idx = indexarRdo([], rdos, efetivo);
  const vinculadas = vincularEquipes(linhas, idx);
  const ranking = calcularRanking(vinculadas, INI, FIM);
  return montarPainelPonto({ inicio: INI, fim: FIM, vinculadas, alertas: linhas.flatMap(analisarBatidas), ranking, efetivoSemChave: idx.efetivoSemChave });
}

const DIAS = [
  dia("1", "2026-12-07", { he70_min: 120 }),                                          // Norte
  dia("2", "2026-12-07", { he70_min: 60 }),                                           // Sul
  dia("3", "2026-12-08", { he70_min: 180 }),                                          // sem RDO neste dia (só no dia 09)
  dia("3", "2026-12-09"),                                                             // Sul
  dia("4", "2026-12-08", { he100_min: 60 }),                                          // dois RDOs de equipes diferentes
  dia("5", "2026-12-10", { batidas: ["22:00", "02:00", "03:00", "06:00", null, null, null, null], noturno_min: 360 }), // noturna, com intervalo
  dia("6", "2026-12-11", { batidas: ["07:00", "12:00", "13:00", null, null, null, null, null], he70_min: 30 }),  // ímpar
];
const RDOS: RdoRef[] = [
  { id: "r1", data: "2026-12-07", equipe: "Equipe Norte" },
  { id: "r2", data: "2026-12-07", equipe: "Equipe Sul" },
  { id: "r3", data: "2026-12-09", equipe: "Equipe Sul" },
  { id: "r4", data: "2026-12-08", equipe: "Equipe Norte" },
  { id: "r5", data: "2026-12-08", equipe: "Equipe Sul" },
  { id: "r6", data: "2026-12-10", equipe: "Equipe Norte" },
  { id: "r7", data: "2026-12-11", equipe: "Equipe Sul" },
];
const EFETIVO: EfetivoRef[] = [
  { rdo_id: "r1", employee_id: null, matricula: "1" },
  { rdo_id: "r2", employee_id: null, matricula: "2" },
  { rdo_id: "r3", employee_id: null, matricula: "3" },
  { rdo_id: "r4", employee_id: null, matricula: "4" },
  { rdo_id: "r5", employee_id: null, matricula: "4" },
  { rdo_id: "r6", employee_id: null, matricula: "5" },
  { rdo_id: "r7", employee_id: null, matricula: "6" },
];

describe("período", () => {
  it("presets de semana (segunda a domingo) e mês, com virada de ano", () => {
    const hoje = new Date(2026, 11, 17); // quinta-feira
    expect(periodoDoPreset("semana_atual", hoje)).toEqual({ inicio: "2026-12-14", fim: "2026-12-20" });
    expect(periodoDoPreset("semana_anterior", hoje)).toEqual({ inicio: "2026-12-07", fim: "2026-12-13" });
    expect(periodoDoPreset("mes_atual", hoje)).toEqual({ inicio: "2026-12-01", fim: "2026-12-31" });
    expect(periodoDoPreset("mes_anterior", hoje)).toEqual({ inicio: "2026-11-01", fim: "2026-11-30" });
    const janeiro = new Date(2026, 0, 2);
    expect(periodoDoPreset("semana_anterior", janeiro)).toEqual({ inicio: "2025-12-22", fim: "2025-12-28" });
    expect(periodoDoPreset("mes_anterior", janeiro)).toEqual({ inicio: "2025-12-01", fim: "2025-12-31" });
    const domingo = new Date(2026, 11, 20);
    expect(periodoDoPreset("semana_atual", domingo)).toEqual({ inicio: "2026-12-14", fim: "2026-12-20" });
  });

  it("lista as datas do intervalo e rejeita intervalo invertido", () => {
    expect(datasDoPeriodo("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(datasDoPeriodo("2026-12-10", "2026-12-01")).toEqual([]);
  });

  it("acesso espelha a regra do banco (RH, Gestão de Pessoas, Gerente, Administrador, admin)", () => {
    expect(podeVerHistoricoPonto("admin", "Apontador")).toBe(true);
    expect(podeVerHistoricoPonto(null, "RH")).toBe(true);
    expect(podeVerHistoricoPonto(null, "Gestão de Pessoas")).toBe(true);
    expect(podeVerHistoricoPonto("user", "Apontador")).toBe(false);
    expect(podeVerHistoricoPonto(null, null)).toBe(false);
  });
});

describe("painel da conferência de ponto", () => {
  const p = apurar(DIAS, RDOS, EFETIVO);

  it("totais iguais à apuração: HE no ranking + HE pendente = HE total", () => {
    expect(p.linhas).toBe(7);
    expect(p.pessoas).toBe(6);
    expect(hm(p.heTotal)).toBe("7:30");
    expect(hm(p.heVinculada)).toBe("3:30");
    expect(hm(p.hePendente)).toBe("4:00");
    expect(p.heVinculada + p.hePendente).toBeCloseTo(p.heTotal);
    expect(p.ranking.map((r) => [r.equipe, hm(r.heTotal)])).toEqual([["Equipe Norte", "2:00"], ["Equipe Sul", "1:30"]]);
  });

  it("liderança em aberto quando a HE pendente supera a vantagem do 1º lugar", () => {
    expect(p.lideranca).toMatchObject({ tipo: "em_aberto", lider: { equipe: "Equipe Norte" }, segundo: { equipe: "Equipe Sul" } });
    if (p.lideranca.tipo !== "em_aberto") throw new Error();
    expect(hm(p.lideranca.vantagem)).toBe("0:30");
    expect(hm(p.lideranca.hePendente)).toBe("4:00");
  });

  it("não infere equipe de outro dia: matrícula com RDO só em 09/12 fica sem equipe em 08/12", () => {
    const d = p.detalhes.find((x) => x.matricula === "3" && x.data === "2026-12-08")!;
    expect(d.status).toBe("sem_rdo");
    expect(d.equipe).toBeNull();
    expect(d.evidencia).toMatch(/não se usa a equipe de outro dia/);
    expect(p.detalhes.find((x) => x.matricula === "3" && x.data === "2026-12-09")!.equipe).toBe("Equipe Sul");
  });

  it("múltiplos RDOs: lista as equipes candidatas sem escolher uma", () => {
    const d = p.detalhes.find((x) => x.matricula === "4")!;
    expect(d.status).toBe("equipes_multiplas");
    expect(d.equipe).toBeNull();
    expect(d.equipesCandidatas).toEqual(["Equipe Norte", "Equipe Sul"]);
    expect(d.evidencia).toMatch(/Nenhuma foi escolhida/);
  });

  it("pendências por motivo com contagem e HE, separadas dos avisos de batidas", () => {
    expect(p.pendencias.map((x) => [x.status, x.linhas, x.pessoas, hm(x.heTotal)])).toEqual([
      ["sem_rdo", 1, 1, "3:00"],
      ["equipes_multiplas", 1, 1, "1:00"],
    ]);
    expect(p.linhasPendentes).toBe(2);
    // avisos não mudam vínculo: a pessoa com batida ímpar continua no ranking
    const impar = p.detalhes.find((x) => x.matricula === "6")!;
    expect(impar.status).toBe("ok");
    expect(p.avisos.map((a) => [a.tipo, a.severidade, a.ocorrencias, a.pessoas, hm(a.heTotal)])).toEqual([
      ["BATIDAS_IMPARES", "suspeita", 1, 1, "0:30"],
      ["VIRADA_DIA", "info", 1, 1, "0:00"],
    ]);
    expect(p.suspeitas).toBe(1);
    expect(p.informativos).toBe(1);
  });

  it("jornada noturna: aviso informativo, vínculo pela data da linha", () => {
    const d = p.detalhes.find((x) => x.matricula === "5")!;
    expect(d.viraDia).toBe(true);
    expect(d.status).toBe("ok");
    expect(d.equipe).toBe("Equipe Norte");
    expect(hm(d.noturno)).toBe("6:00");
    expect(d.alertas.map((a) => a.severidade)).toEqual(["info"]);
  });

  it("dias sem importação aparecem como ausência, não como zero", () => {
    expect(p.datasComDados).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(p.datasSemDados).toEqual(["2026-12-12", "2026-12-13"]);
  });

  it("liderança confirmada quando a vantagem supera a HE pendente", () => {
    const c = apurar(DIAS.slice(0, 2), RDOS, EFETIVO);
    expect(c.lideranca).toMatchObject({ tipo: "confirmada", lider: { equipe: "Equipe Norte" } });
    if (c.lideranca.tipo !== "confirmada") throw new Error();
    expect(hm(c.lideranca.vantagem)).toBe("1:00");
    expect(c.pendencias).toEqual([]);
  });

  it("HE zero informada é diferente de ranking indisponível", () => {
    expect(apurar([dia("3", "2026-12-09")], RDOS, EFETIVO).lideranca).toEqual({ tipo: "sem_he" });
    expect(apurar([dia("3", "2026-12-08", { he70_min: 60 })], RDOS, EFETIVO).lideranca).toEqual({ tipo: "sem_ranking", hePendente: 1 });
  });

  it("filtro dos detalhes não altera totais: busca por nome, matrícula, equipe ou data e por motivo", () => {
    expect(filtrarDetalhes(p.detalhes, { filtro: "pendentes" }).map((d) => d.matricula)).toEqual(["3", "4"]);
    expect(filtrarDetalhes(p.detalhes, { filtro: "avisos" }).map((d) => d.matricula)).toEqual(["6"]);
    expect(filtrarDetalhes(p.detalhes, { filtro: "equipes_multiplas" }).map((d) => d.matricula)).toEqual(["4"]);
    expect(filtrarDetalhes(p.detalhes, { busca: "pessoa 5" }).map((d) => d.matricula)).toEqual(["5"]);
    expect(filtrarDetalhes(p.detalhes, { busca: "09/12" }).map((d) => d.matricula)).toEqual(["3"]);
    expect(filtrarDetalhes(p.detalhes, { busca: "norte" }).map((d) => d.matricula)).toEqual(["1", "4", "5"]);
    expect(p.linhas).toBe(7);
  });
});
