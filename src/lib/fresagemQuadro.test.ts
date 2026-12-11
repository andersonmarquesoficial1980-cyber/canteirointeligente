import { describe, expect, it } from "vitest";
import type { DiarioFresadora, RdoFresagem } from "./fresagemConferencia";
import type { DadosFresagem, DiarioFresadoraCompleto } from "./fresagemDados";
import { fmtEsp, localCurto, quadroFresagem, rotuloEquipe, rotuloPeriodo } from "./fresagemQuadro";

const diario = (p: Partial<DiarioFresadora> & { diarioId: string; frota: string; data: string }): DiarioFresadoraCompleto => ({
  ogs: "2539", periodo: "noturno", situacao: "Trabalhando", operador: "Op", operadorSolo: null, cliente: "MOTIVA",
  local: "RODOVIA SP-270", frentes: [], horimetroInicial: null, horimetroFinal: null, litrosDiario: null, bits: [], ...p,
});
const frente = (m2: number, espessura: number | null = 5) => ({ comprimento: m2, largura: 1, espessura, m2 });
const rdo = (p: Partial<RdoFresagem> & { rdoId: string }): RdoFresagem => ({
  data: "2026-10-01", turno: "noturno", ogs: "2539", status: "enviado", apontador: null, equipe: null, encarregado: null,
  trechos: [], frotas: [], ...p,
});
const dados = (diarios: DiarioFresadoraCompleto[], rdos: RdoFresagem[] = []): DadosFresagem => ({ diarios, rdos, abastecimentos: [] });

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

describe("quadroFresagem", () => {
  const base = dados(
    [
      diario({ diarioId: "a1", frota: "FA20", data: "2026-10-01", frentes: [frente(1000), frente(400, 7)], local: "RODOVIA SP-270" }),
      diario({ diarioId: "a2", frota: "FA20", data: "2026-10-02", frentes: [frente(2000)] }),
      diario({ diarioId: "a3", frota: "FA20", data: "2026-10-03", frentes: [frente(600, 4)], local: "RODOVIA SP-280" }),
      diario({ diarioId: "b1", frota: "FA-12", data: "2026-10-01", frentes: [frente(800)], local: "RODOVIA SP-264" }),
      diario({ diarioId: "b2", frota: "FA12", data: "2026-10-02", frentes: [frente(700, 7)], local: "RODOVIA SP-264" }),
      diario({ diarioId: "b3", frota: "FA12", data: "2026-10-04", frentes: [], situacao: "Disposição" }),
    ],
    [
      rdo({ rdoId: "r1", frotas: ["FA20"], equipe: "CBUQ03 - GIVANILDO", encarregado: "GIVANILDO BATISTA ESTEVAO",
        trechos: [{ comprimento: null, largura: null, espessura: 5, area: 1500 }] }),
      rdo({ rdoId: "r2", frotas: ["FA20"], equipe: null, encarregado: "GIVANILDO BATISTA ESTEVAO",
        trechos: [{ comprimento: null, largura: null, espessura: 5, area: 2000 }] }),
      rdo({ rdoId: "r3", frotas: ["FA12"], equipe: "CBUQ04 - THIAGO HENRIQUE", encarregado: "THIAGO HENRIQUE F PIMENTEL",
        trechos: [{ comprimento: null, largura: null, espessura: 5, area: 1600 }] }),
      rdo({ rdoId: "r4", frotas: ["FA12"], equipe: null, encarregado: "THIAGO HENRIQUE F PIMENTEL", trechos: [] }),
    ],
  );
  const q = quadroFresagem(base, "2026-10-01", "2026-10-31");

  it("KPIs do diário, com o RDO só para comparar", () => {
    expect(q.area).toBe(5500);
    expect(q.volume).toBe(291); // (3.800 × 5 + 1.100 × 7 + 600 × 4) ÷ 100
    expect(q.dias).toBe(3);
    expect(q.mediaDia).toBe(1833.33);
    expect(q.espMedia).toBe(5.29);
    expect(q.areaRdo).toBe(5100);
    expect(q.volumeRdo).toBe(255);
    expect(q.cliente).toBe("MOTIVA");
    expect(q.periodo.titulo).toBe("Outubro/2026");
  });

  it("produção por fresadora: maior área primeiro, dias com área, m²/dia e equipe do RDO", () => {
    expect(q.fresadoras.map((f) => f.frota)).toEqual(["FA20", "FA12"]);
    const [fa20, fa12] = q.fresadoras;
    expect(fa20).toMatchObject({ area: 4000, dias: 3, m2Dia: 1333.33, participacao: 72.73, equipe: "Givanildo" });
    expect(fa12).toMatchObject({ area: 1500, dias: 2, m2Dia: 750, participacao: 27.27, equipe: "Thiago Henrique" });
    expect(fa20.volume).toBe(1000 * 5 / 100 + 400 * 7 / 100 + 2000 * 5 / 100 + 600 * 4 / 100);
  });

  it("série por dia só com dias de produção, somando as fresadoras", () => {
    expect(q.serie).toEqual([
      { data: "2026-10-01", total: 2200, porFrota: { FA20: 1400, FA12: 800 } },
      { data: "2026-10-02", total: 2700, porFrota: { FA20: 2000, FA12: 700 } },
      { data: "2026-10-03", total: 600, porFrota: { FA20: 600 } },
    ]);
  });

  it("destaque e leitura executiva no texto do controle de frotas", () => {
    expect(q.destaque).toBe("FA20: produtividade diária 78% superior à FA12");
    expect(q.leitura.producao).toBe(
      "Em outubro, as duas fresadoras produziram juntas 5.500,00 m². FA20: 4.000,00 m² (72,7% do total) | FA12: 1.500,00 m² (27,3% do total).",
    );
    expect(q.leitura.espessuras).toBe("Espessuras: 5 cm em 69,1% da área; 7 cm em 20,0% (SP-264 e SP-270); 4 cm em 10,9% (SP-280).");
  });

  it("uma fresadora só: sem destaque; dois clientes: sem cliente no título", () => {
    const uma = quadroFresagem(dados([diario({ diarioId: "x", frota: "FA26", data: "2026-12-03", frentes: [frente(4800, 0.5)] })]), "2026-12-01", "2026-12-11");
    expect(uma.destaque).toBeNull();
    expect(uma.leitura.producao).toBe("Em dezembro (até 11/12), a FA26 produziu 4.800,00 m².");
    expect(uma.leitura.espessuras).toBe("Espessura: 0,5 cm em 100% da área.");
    const dois = quadroFresagem(dados([
      diario({ diarioId: "x", frota: "FA26", data: "2026-12-03", frentes: [frente(10)], cliente: "BH - AIRPORT" }),
      diario({ diarioId: "y", frota: "FA18", data: "2026-12-03", frentes: [frente(10)], cliente: "GRU - AIRPORT" }),
    ]), "2026-12-01", "2026-12-11");
    expect(dois.cliente).toBeNull();
    expect(dois.destaque).toBe("FA18 e FA26: mesma produtividade diária");
  });

  it("sem produção: tudo zerado e texto claro", () => {
    const v = quadroFresagem(dados([diario({ diarioId: "z", frota: "FA14", data: "2026-10-05", situacao: "Disposição" })]), "2026-10-01", "2026-10-31");
    expect(v).toMatchObject({ area: 0, volume: 0, dias: 0, mediaDia: null, espMedia: null, fresadoras: [], serie: [], destaque: null, cliente: null });
    expect(v.leitura.producao).toBe("Em outubro, nenhuma área fresada foi lançada nos diários das fresadoras.");
    expect(v.leitura.espessuras).toBeNull();
  });
});
