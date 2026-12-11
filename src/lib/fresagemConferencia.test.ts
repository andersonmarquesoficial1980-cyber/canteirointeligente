import { describe, expect, it } from "vitest";
import {
  conferirFresagem,
  resumoConferencia,
  normFrota,
  areaFrente,
  type RdoFresagem,
  type DiarioFresadora,
} from "./fresagemConferencia";

const rdo = (p: Partial<RdoFresagem> & { rdoId: string }): RdoFresagem => ({
  data: "2026-12-01", turno: "noturno", ogs: "2539", status: "enviado", apontador: "José", equipe: null,
  trechos: [], frotas: [], ...p,
});
const trecho = (comprimento: number, largura: number) => ({ comprimento, largura, espessura: 5, area: Math.round(comprimento * largura * 100) / 100 });
const diario = (p: Partial<DiarioFresadora> & { diarioId: string; frota: string }): DiarioFresadora => ({
  data: "2026-12-01", ogs: "2539", periodo: "noturno", situacao: "Trabalhando", operador: "Op", operadorSolo: null,
  frentes: [], ...p,
});
const frente = (comprimento: number, largura: number) => ({ comprimento, largura, espessura: 5, m2: comprimento * largura });

describe("conferirFresagem", () => {
  it("área igual no RDO e no diário → Igual", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(100, 3.8), trecho(50, 2)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(100, 3.8), frente(50, 2)] })],
    );
    expect(linhas).toHaveLength(1);
    expect(linhas[0].situacao).toBe("igual");
    expect(linhas[0].areaRdo).toBe(480);
    expect(linhas[0].diferenca).toBe(0);
  });

  it("qualquer diferença é divergência (diário com área 0)", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(596.1, 3.8)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(0, 0)] })],
    );
    expect(linhas[0].situacao).toBe("divergente");
    expect(linhas[0].diferenca).toBe(-2265.18);
  });

  it("diferença de 0,01 m² já é divergência", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [{ comprimento: null, largura: null, espessura: null, area: 100.01 }] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(100, 1)] })],
    );
    expect(linhas[0].situacao).toBe("divergente");
    expect(linhas[0].diferenca).toBe(-0.01);
  });

  it("arredonda a frente do diário como o RDO (2 casas)", () => {
    expect(areaFrente(frente(123.45, 2.05))).toBe(253.07);
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(123.45, 2.05), trecho(10.01, 3.33)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(123.45, 2.05), frente(10.01, 3.33)] })],
    );
    expect(linhas[0].situacao).toBe("igual");
  });

  it("fresadora do RDO sem diário no dia → Sem diário", () => {
    const { linhas } = conferirFresagem([rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(10, 2)] })], []);
    expect(linhas[0].situacao).toBe("sem_diario");
    expect(linhas[0].areaDiario).toBeNull();
  });

  it("diário sem nenhuma frente → Diário sem área", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(10, 2)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [] })],
    );
    expect(linhas[0].situacao).toBe("diario_sem_area");
  });

  it("RDO sem fresadora listada → RDO sem fresadora", () => {
    const { linhas } = conferirFresagem([rdo({ rdoId: "r1", frotas: [], trechos: [trecho(10, 2)] })], []);
    expect(linhas[0].situacao).toBe("sem_fresadora");
  });

  it("RDO com 2 fresadoras compara com a soma dos 2 diários e avisa a que não tem diário", () => {
    const soma = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20", "FA25"], trechos: [trecho(100, 4)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(60, 4)] }), diario({ diarioId: "d2", frota: "FA25", frentes: [frente(40, 4)] })],
    );
    expect(soma.linhas[0].situacao).toBe("igual");
    expect(soma.linhas[0].diarios).toHaveLength(2);

    const falta = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20", "FA25"], trechos: [trecho(100, 4)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(100, 4)] })],
    );
    expect(falta.linhas[0].situacao).toBe("igual");
    expect(falta.linhas[0].alertas).toContain("FA25: sem diário no dia");
  });

  it("mesma fresadora em 2 RDOs no dia vira uma linha só (sem contar o diário 2 vezes)", () => {
    const { linhas } = conferirFresagem(
      [
        rdo({ rdoId: "r1", ogs: "2539", frotas: ["FA20"], trechos: [trecho(50, 4)] }),
        rdo({ rdoId: "r2", ogs: "2540", frotas: ["FA20"], trechos: [trecho(25, 4)] }),
      ],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(75, 4)] })],
    );
    expect(linhas).toHaveLength(1);
    expect(linhas[0].rdos).toHaveLength(2);
    expect(linhas[0].areaRdo).toBe(300);
    expect(linhas[0].situacao).toBe("igual");
  });

  it("obra noturna: não cruza com diário de outra data", () => {
    const { linhas, diariosSemRdo } = conferirFresagem(
      [rdo({ rdoId: "r1", data: "2026-11-27", frotas: ["FA20"], trechos: [trecho(10, 2)] })],
      [diario({ diarioId: "d1", data: "2026-11-28", frota: "FA20", frentes: [frente(10, 2)] })],
    );
    expect(linhas[0].situacao).toBe("sem_diario");
    expect(diariosSemRdo.map((d) => d.diarioId)).toEqual(["d1"]);
  });

  it("diário trabalhando sem RDO de fresagem é listado; folga sem área não", () => {
    const { diariosSemRdo } = conferirFresagem([], [
      diario({ diarioId: "d1", frota: "FA12", frentes: [] }),
      diario({ diarioId: "d2", frota: "FA14", situacao: "Folga", frentes: [] }),
      diario({ diarioId: "d3", frota: "FA18", situacao: "Disposição", frentes: [frente(10, 2)] }),
    ]);
    expect(diariosSemRdo.map((d) => d.diarioId).sort()).toEqual(["d1", "d3"]);
  });

  it("avisa diário em Disposição e diário em outra OGS", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", ogs: "2539", frotas: ["FA20"], trechos: [trecho(10, 2)] })],
      [diario({ diarioId: "d1", frota: "FA20", ogs: "2541 - CCR", situacao: "Disposição", frentes: [frente(10, 2)] })],
    );
    expect(linhas[0].alertas).toEqual(['FA20: diário "Disposição"', "FA20: diário na OGS 2541"]);
  });

  it("normaliza a frota", () => {
    expect(normFrota(" fa-20 ")).toBe("FA20");
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["fa 20"], trechos: [trecho(10, 2)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(10, 2)] })],
    );
    expect(linhas[0].situacao).toBe("igual");
  });

  it("resumo soma áreas e conta situações", () => {
    const { linhas } = conferirFresagem(
      [
        rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(10, 2)] }),
        rdo({ rdoId: "r2", frotas: ["FA25"], trechos: [trecho(10, 3)] }),
      ],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(10, 2)] })],
    );
    const r = resumoConferencia(linhas);
    expect(r).toMatchObject({ total: 2, igual: 1, semDiario: 1, areaRdo: 50, areaDiario: 20, volumeRdo: 2.5, volumeDiario: 1 });
  });

  it("Igual traz volume (área × espessura ÷ 100) e as espessuras dos dois lados", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(100, 3.8), trecho(50, 2)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [frente(100, 3.8), frente(50, 2)] })],
    );
    expect(linhas[0]).toMatchObject({ situacao: "igual", volumeRdo: 24, volumeDiario: 24, difVolume: 0, espRdo: [5], espDiario: [5], motivos: [] });
  });

  it("área igual com espessura diferente → Divergente (espessura e volume)", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [trecho(100, 3.8)] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [{ comprimento: 100, largura: 3.8, espessura: 7, m2: 380 }] })],
    );
    expect(linhas[0]).toMatchObject({ situacao: "divergente", diferenca: 0, difVolume: 7.6, motivos: ["espessura", "volume"], espDiario: [7] });
  });

  it("mesma área e mesmo volume, mas espessuras distribuídas diferente → Divergente (espessura)", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [{ comprimento: 100, largura: 2, espessura: 6, area: 200 }] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [
        { comprimento: 50, largura: 2, espessura: 5, m2: 100 },
        { comprimento: 50, largura: 2, espessura: 7, m2: 100 },
      ] })],
    );
    expect(linhas[0]).toMatchObject({ situacao: "divergente", diferenca: 0, difVolume: 0, motivos: ["espessura"] });
  });

  it("trecho do RDO dividido em várias frentes não cria diferença falsa de volume", () => {
    const f = { comprimento: 11.11, largura: 1, espessura: 7, m2: 11.11 };
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [{ comprimento: null, largura: null, espessura: 7, area: 33.33 }] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [f, f, f] })],
    );
    expect(linhas[0]).toMatchObject({ situacao: "igual", volumeRdo: 2.33, volumeDiario: 2.33 });
  });

  it("avisa espessura abaixo de 1 cm (só microfresagem) e frente sem espessura", () => {
    const { linhas } = conferirFresagem(
      [rdo({ rdoId: "r1", frotas: ["FA20"], trechos: [{ comprimento: 100, largura: 1, espessura: 0.05, area: 100 }] })],
      [diario({ diarioId: "d1", frota: "FA20", frentes: [{ comprimento: 100, largura: 1, espessura: null, m2: 100 }] })],
    );
    expect(linhas[0].alertas).toEqual([
      "RDO: espessura 0,05 cm (abaixo de 1 cm só em microfresagem)",
      "FA20: frente sem espessura",
    ]);
    expect(linhas[0].motivos).toEqual(["espessura", "volume"]);
  });
});
