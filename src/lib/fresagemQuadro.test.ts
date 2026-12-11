import { describe, expect, it } from "vitest";
import type { DiarioFresadora, RdoFresagem } from "./fresagemConferencia";
import type { DadosFresagem, DiarioFresadoraCompleto } from "./fresagemDados";
import { fmtEsp, localCurto, quadroFresagem, rotuloEquipe, rotuloPeriodo, SEM_FRESADORA } from "./fresagemQuadro";

const diario = (p: Partial<DiarioFresadora> & { diarioId: string; frota: string; data: string }): DiarioFresadoraCompleto => ({
  ogs: "2539", periodo: "noturno", situacao: "Trabalhando", operador: "Op", operadorSolo: null,
  frentes: [], horimetroInicial: null, horimetroFinal: null, litrosDiario: null, bits: [], ...p,
});
const frente = (m2: number, espessura: number | null = 5) => ({ comprimento: m2, largura: 1, espessura, m2 });
const trecho = (area: number, espessura: number | null = 5) => ({ comprimento: null, largura: null, espessura, area });
const rdo = (p: Partial<RdoFresagem> & { rdoId: string }): RdoFresagem => ({
  data: "2026-10-01", turno: "noturno", ogs: "2539", status: "enviado", apontador: null, equipe: null, encarregado: null,
  local: "RODOVIA SP-270", cliente: "MOTIVA", trechos: [], frotas: [], ...p,
});
const dados = (rdos: RdoFresagem[], diarios: DiarioFresadoraCompleto[] = []): DadosFresagem => ({ rdos, diarios, abastecimentos: [] });

describe("rotuloPeriodo", () => {
  it("mês inteiro, mês até hoje, intervalo e um dia", () => {
    expect(rotuloPeriodo("2026-10-01", "2026-10-31")).toEqual({ titulo: "Outubro/2026", texto: "Em outubro" });
    expect(rotuloPeriodo("2026-02-01", "2026-02-28")).toEqual({ titulo: "Fevereiro/2026", texto: "Em fevereiro" });
    expect(rotuloPeriodo("2026-12-01", "2026-12-11")).toEqual({ titulo: "Dezembro/2026 (até 11/12)", texto: "Em dezembro (até 11/12)" });
    expect(rotuloPeriodo("2026-11-01", "2026-12-11")).toEqual({ titulo: "01/11/2026 a 11/12/2026", texto: "De 01/11 a 11/12" });
    expect(rotuloPeriodo("2025-12-15", "2026-01-10").texto).toBe("De 15/12/2025 a 10/01/2026");
    expect(rotuloPeriodo("2026-10-07", "2026-10-07")).toEqual({ titulo: "07/10/2026", texto: "Em 07/10/2026" });
  });
});

describe("rótulos", () => {
  it("equipe do RDO pelo nome depois do código; sem equipe, primeiro nome do encarregado", () => {
    expect(rotuloEquipe("CBUQ03 - GIVANILDO")).toBe("Givanildo");
    expect(rotuloEquipe("CBUQ04 - THIAGO HENRIQUE")).toBe("Thiago Henrique");
    expect(rotuloEquipe("ASFALTO 1")).toBe("Asfalto 1");
    expect(rotuloEquipe(null, "JOSENILDO DA SILVA RAMOS")).toBe("Josenildo");
    expect(rotuloEquipe(null, null)).toBeNull();
  });
  it("local curto e espessura", () => {
    expect(localCurto("RODOVIA SP-264")).toBe("SP-264");
    expect(localCurto("AEROPORTO DE GUARULHOS")).toBe("Aeroporto de Guarulhos");
    expect(localCurto("  ")).toBeNull();
    expect(fmtEsp(5)).toBe("5 cm");
    expect(fmtEsp(0.5)).toBe("0,5 cm");
    expect(fmtEsp(0.35)).toBe("0,35 cm");
  });
});

describe("quadroFresagem (produção pelo RDO)", () => {
  const GIVANILDO = { equipe: "CBUQ03 - GIVANILDO", encarregado: "GIVANILDO BATISTA ESTEVAO" };
  const rdos = [
    rdo({ rdoId: "r1", data: "2026-10-01", frotas: ["FA20"], ...GIVANILDO, trechos: [trecho(1500)] }),
    // sem equipe: herda a equipe do mesmo encarregado
    rdo({ rdoId: "r2", data: "2026-10-02", frotas: ["FA20"], encarregado: "GIVANILDO BATISTA ESTEVAO", trechos: [trecho(2000)] }),
    rdo({ rdoId: "r3", data: "2026-10-01", frotas: ["FA12"], equipe: "CBUQ04 - THIAGO HENRIQUE", local: "RODOVIA SP-264", trechos: [trecho(1000, 7)] }),
    // 2 fresadoras: divide pela área do diário do dia (FA20 600 × FA12 200 → 75% × 25%)
    rdo({ rdoId: "r4", data: "2026-10-03", frotas: ["FA20", "FA-12"], ...GIVANILDO, local: "RODOVIA SP-280", trechos: [trecho(900, 4), trecho(300)] }),
    // 2 fresadoras e nenhum diário com área no dia: meio a meio
    rdo({ rdoId: "r5", data: "2026-10-04", frotas: ["FA20", "FA12"], ...GIVANILDO, local: "RODOVIA SP-280", trechos: [trecho(800)] }),
    // sem fresadora nos equipamentos do RDO
    rdo({ rdoId: "r6", data: "2026-10-05", frotas: [], local: "RODOVIA SP-264", trechos: [trecho(100, null)] }),
  ];
  const diarios = [
    diario({ diarioId: "d1", frota: "FA20", data: "2026-10-01", frentes: [frente(1400)] }),
    diario({ diarioId: "d2", frota: "FA20", data: "2026-10-02", frentes: [frente(2000)] }),
    diario({ diarioId: "d3", frota: "FA20", data: "2026-10-03", frentes: [frente(600, 4)] }),
    diario({ diarioId: "d4", frota: "FA12", data: "2026-10-01", frentes: [frente(1000, 7)] }),
    diario({ diarioId: "d5", frota: "FA-12", data: "2026-10-03", frentes: [frente(200)] }),
    diario({ diarioId: "d6", frota: "FA12", data: "2026-10-04", frentes: [], situacao: "Disposição" }),
    diario({ diarioId: "d7", frota: "FA20", data: "2026-10-04", frentes: [] }),
  ];
  const q = quadroFresagem(dados(rdos, diarios), "2026-10-01", "2026-10-31");

  it("KPIs do RDO, com o diário só para comparar", () => {
    expect(q.area).toBe(6600);
    expect(q.volume).toBe(336); // 33.600 m²·cm ÷ 100 (o trecho sem espessura não entra no volume)
    expect(q.dias).toBe(5);
    expect(q.mediaDia).toBe(1320);
    expect(q.espMedia).toBe(5.17); // 33.600 ÷ 6.500 m² com espessura
    expect(q.areaDiario).toBe(5200);
    expect(q.volumeDiario).toBe(274);
    expect(q.cliente).toBe("MOTIVA");
    expect(q.periodo.titulo).toBe("Outubro/2026");
  });

  it("divisão do RDO com 2 fresadoras e área sem fresadora por último", () => {
    expect(q.fresadoras.map((f) => f.frota)).toEqual(["FA20", "FA12", SEM_FRESADORA]);
    const [fa20, fa12, sem] = q.fresadoras;
    expect(fa20).toMatchObject({ area: 4800, volume: 233.25, dias: 4, m2Dia: 1200, participacao: 72.73, equipe: "Givanildo", semFresadora: false });
    expect(fa12).toMatchObject({ area: 1700, volume: 102.75, dias: 3, m2Dia: 566.67, participacao: 25.76, equipe: "Givanildo / Thiago Henrique" });
    expect(sem).toMatchObject({ area: 100, volume: 0, dias: 1, participacao: 1.52, equipe: null, semFresadora: true });
  });

  it("série por dia com a parte de cada fresadora", () => {
    expect(q.serie).toEqual([
      { data: "2026-10-01", total: 2500, porFrota: { FA20: 1500, FA12: 1000 } },
      { data: "2026-10-02", total: 2000, porFrota: { FA20: 2000 } },
      { data: "2026-10-03", total: 1200, porFrota: { FA20: 900, FA12: 300 } },
      { data: "2026-10-04", total: 800, porFrota: { FA20: 400, FA12: 400 } },
      { data: "2026-10-05", total: 100, porFrota: { [SEM_FRESADORA]: 100 } },
    ]);
  });

  it("destaque só entre fresadoras e leitura executiva", () => {
    expect(q.destaque).toBe("FA20: produtividade diária 112% superior à FA12");
    expect(q.leitura.producao).toBe(
      "Em outubro, foram fresados 6.600,00 m². FA20: 4.800,00 m² (72,7% do total) | FA12: 1.700,00 m² (25,8% do total)"
        + ` | ${SEM_FRESADORA}: 100,00 m² (1,5% do total).`,
    );
    expect(q.leitura.espessuras).toBe(
      "Espessuras: 5 cm em 69,7% da área; 7 cm em 15,2% (SP-264); 4 cm em 13,6% (SP-280); sem espessura em 1,5% (SP-264).",
    );
  });

  it("filtro de fresadora mostra só a parte dela, com a mesma divisão", () => {
    const so = quadroFresagem(dados(rdos, diarios), "2026-10-01", "2026-10-31", "FA-12");
    expect(so).toMatchObject({ area: 1700, dias: 3, areaDiario: 1200, volumeDiario: 80, destaque: null });
    expect(so.fresadoras.map((f) => f.frota)).toEqual(["FA12"]);
    expect(so.leitura.producao).toBe("Em outubro, a FA12 produziu 1.700,00 m².");
  });

  it("filtro de obra não muda a divisão quando os pesos vêm de todos os diários", () => {
    // diário da FA12 de 03/10 lançado em outra OGS: sai do filtro da obra, mas continua pesando na divisão
    const todos = diarios.map((x) => (x.diarioId === "d5" ? { ...x, ogs: "2553" } : x));
    const daObra = dados(rdos, todos.filter((x) => x.ogs === "2539"));
    expect(quadroFresagem(daObra, "2026-10-01", "2026-10-31").fresadoras[1].area).toBe(1400); // sem pesos: FA20 leva o r4 todo
    const q2 = quadroFresagem(daObra, "2026-10-01", "2026-10-31", null, todos);
    expect(q2.fresadoras.map((f) => [f.frota, f.area])).toEqual([["FA20", 4800], ["FA12", 1700], [SEM_FRESADORA, 100]]);
    expect(q2.areaDiario).toBe(5000);
  });

  it("uma fresadora só: sem destaque; dois clientes: sem cliente no título", () => {
    const uma = quadroFresagem(dados([rdo({ rdoId: "x", data: "2026-12-03", frotas: ["FA26"], trechos: [trecho(4800, 0.5)] })]), "2026-12-01", "2026-12-11");
    expect(uma.destaque).toBeNull();
    expect(uma.leitura.producao).toBe("Em dezembro (até 11/12), a FA26 produziu 4.800,00 m².");
    expect(uma.leitura.espessuras).toBe("Espessura: 0,5 cm em 100% da área.");
    const dois = quadroFresagem(dados([
      rdo({ rdoId: "x", data: "2026-12-03", frotas: ["FA26"], trechos: [trecho(10)], cliente: "BH - AIRPORT" }),
      rdo({ rdoId: "y", data: "2026-12-03", frotas: ["FA18"], trechos: [trecho(10)], cliente: "GRU - AIRPORT" }),
    ]), "2026-12-01", "2026-12-11");
    expect(dois.cliente).toBeNull();
    expect(dois.destaque).toBe("FA18 e FA26: mesma produtividade diária");
  });

  it("sem produção no RDO: tudo zerado e texto claro, mesmo com área no diário", () => {
    const v = quadroFresagem(
      dados([rdo({ rdoId: "z", frotas: ["FA14"], trechos: [] })], [diario({ diarioId: "w", frota: "FA14", data: "2026-10-05", frentes: [frente(50)] })]),
      "2026-10-01", "2026-10-31",
    );
    expect(v).toMatchObject({ area: 0, volume: 0, dias: 0, mediaDia: null, espMedia: null, fresadoras: [], serie: [], destaque: null, cliente: null, areaDiario: 50 });
    expect(v.leitura.producao).toBe("Em outubro, nenhuma área de fresagem foi lançada nos RDOs.");
    expect(v.leitura.espessuras).toBeNull();
    expect(quadroFresagem(dados([]), "2026-10-01", "2026-10-31", "FA14").leitura.producao)
      .toBe("Em outubro, nenhuma área de fresagem foi lançada nos RDOs da FA14.");
  });
});
