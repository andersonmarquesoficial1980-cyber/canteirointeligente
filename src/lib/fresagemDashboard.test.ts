import { describe, expect, it } from "vitest";
import type { DadosFresagem, DiarioFresadoraCompleto } from "./fresagemDados";
import type { RdoFresagem } from "./fresagemConferencia";
import {
  dieselPorDia,
  filtrarFresagem,
  horasDoDiario,
  porEspessura,
  porFresadora,
  porObra,
  resumoFresagem,
  serieDiaria,
  trocasDeBits,
} from "./fresagemDashboard";

const diario = (p: Partial<DiarioFresadoraCompleto> & { diarioId: string; frota: string }): DiarioFresadoraCompleto => ({
  data: "2026-12-01", ogs: "2539", periodo: "noturno", situacao: "Trabalhando", operador: "Op", operadorSolo: null,
  frentes: [], horimetroInicial: null, horimetroFinal: null, litrosDiario: null, bits: [], ...p,
});
const frente = (comprimento: number, largura: number, espessura: number | null) => ({ comprimento, largura, espessura, m2: comprimento * largura });
const rdo = (p: Partial<RdoFresagem> & { rdoId: string }): RdoFresagem => ({
  data: "2026-12-01", turno: "noturno", ogs: "2539", status: "enviado", apontador: "José", equipe: null, trechos: [], frotas: [], ...p,
});
const trecho = (area: number, espessura: number | null) => ({ comprimento: null, largura: null, espessura, area });

const dados: DadosFresagem = {
  rdos: [
    rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(380, 5)] }),
    rdo({ rdoId: "r2", data: "2026-12-02", ogs: "2541", frotas: ["FA12"], trechos: [trecho(100, 7)] }),
  ],
  diarios: [
    diario({ diarioId: "d1", frota: "FA20", frentes: [frente(100, 3.8, 5)], horimetroInicial: 100, horimetroFinal: 104,
      litrosDiario: 300, bits: [{ marca: "Wirtgen", quantidade: 150, estado: "Novo", horimetro: "104" }] }),
    diario({ diarioId: "d2", frota: "FA12", data: "2026-12-02", ogs: "2541", frentes: [frente(50, 2, 0.07)], horimetroInicial: 50, horimetroFinal: 52 }),
    diario({ diarioId: "d3", frota: "FA12", data: "2026-12-03", ogs: "2541", situacao: "Disposição" }),
    diario({ diarioId: "d4", frota: "FA20", data: "2026-12-02", situacao: "Trabalhando", frentes: [frente(10, 2, null)],
      horimetroInicial: 104, horimetroFinal: 100, bits: [{ marca: "Wirtgen", quantidade: 40, estado: "Meia Vida", horimetro: null }] }),
  ],
  abastecimentos: [
    { id: "a1", data: "2026-12-01", hora: "06:00", frota: "FA20", litros: 450, horimetro: 100, fonte: "comboio", comboio: "CB01", ogs: null },
    { id: "a2", data: "2026-12-03", hora: "06:00", frota: "FA12", litros: 200, horimetro: 52, fonte: "comboio", comboio: "CB01", ogs: null },
  ],
};

describe("horasDoDiario", () => {
  it("final − inicial; ignora leitura faltando, negativa, zero ou acima de 24 h", () => {
    expect(horasDoDiario({ horimetroInicial: 100, horimetroFinal: 104.5 })).toBe(4.5);
    expect(horasDoDiario({ horimetroInicial: null, horimetroFinal: 104 })).toBeNull();
    expect(horasDoDiario({ horimetroInicial: 104, horimetroFinal: 100 })).toBeNull();
    expect(horasDoDiario({ horimetroInicial: 100, horimetroFinal: 100 })).toBeNull();
    expect(horasDoDiario({ horimetroInicial: 100, horimetroFinal: 130 })).toBeNull();
  });
});

describe("resumoFresagem", () => {
  const r = resumoFresagem(dados);
  it("área e volume do diário, com RDO ao lado", () => {
    expect(r.area).toBe(500); // 380 + 100 + 20
    expect(r.volume).toBe(19.07); // 380×5% + 100×0,07% (frente sem espessura não tem volume)
    expect(r.areaRdo).toBe(480);
    expect(r.volumeRdo).toBe(26);
  });
  it("espessura média ponderada pela área e contagem de espessuras fora do padrão", () => {
    expect(r.espMedia).toBe(3.97); // (380×5 + 100×0,07) / 480
    expect(r.frentesAbaixoDe1).toBe(1);
    expect(r.frentesSemEspessura).toBe(1);
  });
  it("horas, produtividade e dias trabalhando sem horímetro", () => {
    expect(r.horas).toBe(6);
    expect(r.produtividade).toBe(80); // (380 + 100) / (4 + 2)
    expect(r.diasTrabalhando).toBe(3);
    expect(r.trabalhandoSemHorimetro).toBe(1);
  });
  it("bits por estado e por 1.000 m²", () => {
    expect(r).toMatchObject({ bitsQtd: 190, bitsTrocas: 2, bitsNovos: 150, bitsMeiaVida: 40, bitsPorMilM2: 380 });
  });
  it("diesel do WF Abastecimento e do diário ficam separados", () => {
    expect(r).toMatchObject({ dieselWf: 650, abastecimentosWf: 2, dieselDiario: 300, diariosComDiesel: 1 });
  });
  it("traz o resumo da conferência RDO × diário", () => {
    expect(r.conferencia.total).toBe(2);
    expect(r.conferencia.igual).toBe(1);
    expect(r.conferencia.divergente).toBe(1);
  });
});

describe("porFresadora", () => {
  it("conta dias por situação e soma produção, bits e diesel separados", () => {
    const [fa20, fa12] = porFresadora(dados);
    expect(fa20).toMatchObject({ frota: "FA20", trabalhando: 2, area: 400, volume: 19, horas: 4, produtividade: 95, bitsQtd: 190, bitsTrocas: 2, dieselWf: 450, dieselDiario: 300 });
    expect(fa12).toMatchObject({ frota: "FA12", trabalhando: 1, disposicao: 1, area: 100, volume: 0.07, dieselWf: 200, dieselDiario: 0 });
  });
});

describe("porObra", () => {
  it("agrupa diário e RDO pela OGS", () => {
    const linhas = porObra(dados);
    expect(linhas[0]).toMatchObject({ ogs: "2539", dias: 2, fresadoras: ["FA20"], area: 400, areaRdo: 380, volumeRdo: 19 });
    expect(linhas[1]).toMatchObject({ ogs: "2541", dias: 1, fresadoras: ["FA12"], area: 100, areaRdo: 100, volumeRdo: 7 });
  });
});

describe("porEspessura", () => {
  it("separa por espessura, com 'sem espessura' por último e a área do RDO ao lado", () => {
    const linhas = porEspessura(dados);
    expect(linhas.map((l) => l.esp)).toEqual([0.07, 5, 7, null]);
    expect(linhas[0]).toMatchObject({ frentes: 1, area: 100, volume: 0.07, areaRdo: 0 });
    expect(linhas[1]).toMatchObject({ frentes: 1, area: 380, volume: 19, areaRdo: 380 });
    expect(linhas[2]).toMatchObject({ frentes: 0, area: 0, areaRdo: 100 });
    expect(linhas[3]).toMatchObject({ frentes: 1, area: 20, volume: 0 });
  });
});

describe("listas", () => {
  it("trocas de bits mais recentes primeiro", () => {
    expect(trocasDeBits(dados).map((b) => [b.data, b.frota, b.quantidade])).toEqual([["2026-12-02", "FA20", 40], ["2026-12-01", "FA20", 150]]);
  });
  it("diesel por dia: WF e diário lado a lado", () => {
    expect(dieselPorDia(dados)).toEqual([
      { data: "2026-12-03", frota: "FA12", litrosWf: 200, abastecimentos: 1, litrosDiario: 0 },
      { data: "2026-12-01", frota: "FA20", litrosWf: 450, abastecimentos: 1, litrosDiario: 300 },
    ]);
  });
  it("série diária por fresadora", () => {
    expect(serieDiaria(dados)).toEqual({
      dados: [{ data: "2026-12-01", FA20: 380 }, { data: "2026-12-02", FA12: 100, FA20: 20 }],
      frotas: ["FA12", "FA20"],
    });
  });
});

describe("filtrarFresagem", () => {
  it("filtra por fresadora", () => {
    const f = filtrarFresagem(dados, { frota: "fa-12" });
    expect(f.diarios.map((d) => d.diarioId)).toEqual(["d2", "d3"]);
    expect(f.rdos.map((r) => r.rdoId)).toEqual(["r2"]);
    expect(f.abastecimentos.map((a) => a.id)).toEqual(["a2"]);
  });
  it("com OGS, o diesel entra só nos dias em que a fresadora teve diário nessa OGS", () => {
    const f = filtrarFresagem(dados, { ogs: "2539" });
    expect(f.diarios.map((d) => d.diarioId)).toEqual(["d1", "d4"]);
    expect(f.abastecimentos.map((a) => a.id)).toEqual(["a1"]);
  });
});
