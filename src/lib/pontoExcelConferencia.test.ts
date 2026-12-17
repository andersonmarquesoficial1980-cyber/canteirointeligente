import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  analisarBatidas, calcularRanking, carregarReferenciasRdo, diasNoPeriodo, indexarRdo, lerBatida, lerData, lerDuracao,
  lerPlanilhaPonto, matrizDaAba, validarArquivoExcel, vincularEquipes,
  type CelulaPlanilha, type ClienteLeitura, type LinhaPonto,
} from "./pontoExcelConferencia";

// Todos os dados abaixo são sintéticos (nomes, matrículas e equipes fictícios).
const CAB = [
  "Data", "Nome", "Cargo",
  "1ª Entrada", "1ª Saída", "2ª Entrada", "2ª Saída", "3ª Entrada", "3ª Saída", "4ª Entrada", "4ª Saída",
  "Débito", "H. intervalo", "Horas normais",
  "Horas extras fator 1 (70%)", "Horas extras fator 2 (100%)", "Adicional noturno", "Matrícula",
];

type Lin = { data: string; nome?: string; mat: string; b?: string[]; he70?: string; he100?: string; not?: string };
const linha = (l: Lin) => {
  const b = [...(l.b || []), "", "", "", "", "", "", "", ""].slice(0, 8);
  return [l.data, l.nome ?? "PESSOA TESTE", "AJUDANTE", ...b, "00:00", "01:00", "08:00", l.he70 ?? "00:00", l.he100 ?? "00:00", l.not ?? "00:00", l.mat];
};

/** Gera .xlsx em memória e lê de volta, como faria o navegador. */
function viaArquivo(rows: unknown[][], antes: unknown[][] = []): CelulaPlanilha[][] {
  const ws = XLSX.utils.aoa_to_sheet([...antes, CAB, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Relatório");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const lido = XLSX.read(buf, { type: "array" });
  return matrizDaAba(lido.Sheets[lido.SheetNames[0]], XLSX.utils.decode_range, XLSX.utils.encode_cell);
}

const PER = { inicio: "2026-12-07", fim: "2026-12-13" };

describe("leitura da planilha PontoMais", () => {
  it("reconhece cabeçalho após linhas de título e lê data com dia da semana", () => {
    const m = viaArquivo([linha({ data: "Seg 07/12/2026", mat: "000123", b: ["07:00", "11:00", "12:00", "17:00"], he70: "01:30" })], [["Relatório de jornada"], []]);
    const r = lerPlanilhaPonto(m, PER);
    expect(r.linhaCabecalho).toBe(3);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]).toMatchObject({ data: "2026-12-07", matriculaKey: "123", he70: 1.5, he100: 0 });
    expect(r.linhas[0].batidas.slice(0, 4)).toEqual([420, 660, 720, 1020]);
    expect(r.linhas[0].batidas.slice(4)).toEqual([null, null, null, null]);
    expect(r.colunasAusentesOpcionais).toEqual([]);
  });

  it("bloqueia quando faltam colunas obrigatórias", () => {
    const m: CelulaPlanilha[][] = [["Data", "Nome", "1ª Entrada", "1ª Saída"].map((v) => ({ v }))];
    expect(() => lerPlanilhaPonto(m, PER)).toThrow(/Cabeçalho não reconhecido/);
  });

  it("descarta e conta linhas fora do período selecionado", () => {
    const m = viaArquivo([
      linha({ data: "Dom 06/12/2026", mat: "1", he70: "02:00" }),
      linha({ data: "Seg 07/12/2026", mat: "1", he70: "01:00" }),
      linha({ data: "Seg 14/12/2026", mat: "1", he70: "03:00" }),
    ]);
    const r = lerPlanilhaPonto(m, PER);
    expect(r.linhas.map((l) => l.data)).toEqual(["2026-12-07"]);
    expect(r.foraDoPeriodo).toBe(2);
    expect(r.datasNoArquivo).toEqual({ min: "2026-12-06", max: "2026-12-14" });
  });

  it("registra erros sem descartar o arquivo: data inválida, sem matrícula, horas ilegíveis", () => {
    const m = viaArquivo([
      linha({ data: "Ter 31/02/2026", mat: "1" }),
      linha({ data: "Ter 08/12/2026", mat: "" }),
      linha({ data: "Qua 09/12/2026", mat: "2", he70: "duas horas" }),
      ["Total", "", "", "", "", "", "", "", "", "", "", "", "", "", "10:00", "", "", ""],
      linha({ data: "Qui 10/12/2026", mat: "3" }),
    ]);
    const r = lerPlanilhaPonto(m, PER);
    expect(r.erros.map((e) => e.motivo)).toEqual(["Data inválida", "Sem matrícula", "Horas não reconhecidas em: HE 70%"]);
    expect(r.linhas.map((l) => l.matriculaKey)).toEqual(["3"]);
  });

  it("matrícula+data repetidas ficam fora dos totais (nenhuma é escolhida)", () => {
    const m = viaArquivo([
      linha({ data: "Seg 07/12/2026", mat: "0007", he70: "01:00" }),
      linha({ data: "Seg 07/12/2026", mat: "7", he70: "02:00" }),
    ]);
    const r = lerPlanilhaPonto(m, PER);
    expect(r.linhas).toHaveLength(0);
    expect(r.duplicadas.map((d) => d.linha)).toEqual([2, 3]);
  });

  it("aceita hora como número do Excel com formato de hora", () => {
    expect(lerBatida({ v: 0.75, t: "n", z: "hh:mm" })).toBe(1080);
    expect(lerDuracao({ v: 1.5 / 24, t: "n", z: "[h]:mm" })).toBe(1.5);
    expect(lerDuracao({ v: 1.5, t: "n" })).toBeNull(); // número sem formato de hora é ambíguo
    expect(lerDuracao({ v: "-01:15", t: "s" })).toBe(-1.25);
    expect(lerBatida({ v: "25:00", t: "s" })).toBeNaN();
    expect(lerBatida({ v: "", t: "s" })).toBeNull();
    expect(lerData({ v: 46363, t: "n", z: "dd/mm/yyyy" })).toBe("2026-12-07");
    expect(lerData({ v: "segunda-feira, 07/12/2026", t: "s" })).toBe("2026-12-07");
  });
});

const base = (p: Partial<LinhaPonto> & { b: Array<string | null> }): LinhaPonto => {
  const toMin = (s: string | null) => (s === null ? null : Number(s.slice(0, 2)) * 60 + Number(s.slice(3)));
  const textos = [...p.b, null, null, null, null, null, null, null, null].slice(0, 8);
  const { b: _b, ...resto } = p;
  return { linha: 2, data: "2026-12-07", nome: "X", cargo: "", matricula: "1", matriculaKey: "1", he70: 0, he100: 0, noturno: 0, normais: 0, debito: 0, ...resto, batidas: textos.map(toMin), batidasTexto: textos };
};
const tipos = (l: LinhaPonto) => analisarBatidas(l).map((a) => a.tipo);

describe("batidas suspeitas (apenas sinaliza, não corrige)", () => {
  it("jornada normal não gera alerta", () => {
    expect(tipos(base({ b: ["07:00", "11:00", "12:00", "17:00"], he70: 1 }))).toEqual([]);
  });

  it("virada de meia-noite é informativa e o adicional é conferido", () => {
    const sem = analisarBatidas(base({ b: ["22:00", "02:00", "03:00", "06:00"] }));
    expect(sem.map((a) => [a.tipo, a.severidade])).toEqual([["VIRADA_DIA", "info"], ["NOTURNO_SEM_ADICIONAL", "suspeita"]]);
    expect(tipos(base({ b: ["22:00", "02:00", "03:00", "06:00"], noturno: 6 }))).toEqual(["VIRADA_DIA"]);
  });

  it("ímpar, vazia no meio, repetida e virada múltipla", () => {
    expect(tipos(base({ b: ["07:00", "11:00", "12:00"] }))).toEqual(["BATIDAS_IMPARES"]);
    expect(tipos(base({ b: ["07:00", null, "12:00", "17:00"] }))).toEqual(["BATIDA_VAZIA_NO_MEIO", "BATIDAS_IMPARES"]);
    expect(tipos(base({ b: ["07:00", "07:00"] }))).toEqual(["BATIDAS_REPETIDAS"]);
    expect(tipos(base({ b: ["20:00", "02:00", "01:00", "05:00"] }))).toContain("VIRADA_MULTIPLA");
  });

  it("intervalo curto, jornada longa e HE incoerente", () => {
    expect(tipos(base({ b: ["07:00", "15:00"] }))).toEqual(["INTERVALO_CURTO"]);
    expect(tipos(base({ b: ["05:00", "11:00", "11:30", "19:00"] }))).toEqual(expect.arrayContaining(["JORNADA_LONGA", "INTERVALO_CURTO"]));
    expect(tipos(base({ b: ["07:00", "09:00"], he70: 3 }))).toEqual(["HE_ACIMA_DO_TRABALHADO"]);
    expect(tipos(base({ b: [], he100: 2 }))).toEqual(["HE_SEM_BATIDA"]);
    expect(tipos(base({ b: ["07:00", "11:00", "12:00", "17:00"], noturno: 1 }))).toEqual(["ADICIONAL_SEM_HORARIO_NOTURNO"]);
  });

  it("batida ilegível interrompe as outras checagens da linha", () => {
    const l = base({ b: ["07:00", "11:00"] });
    l.batidas[2] = NaN;
    expect(tipos(l)).toEqual(["BATIDA_INVALIDA"]);
  });

  it("não altera os valores da linha", () => {
    const l = base({ b: ["07:00", "15:00"], he70: 5 });
    const antes = JSON.stringify(l);
    analisarBatidas(l);
    expect(JSON.stringify(l)).toBe(antes);
  });
});

describe("vínculo com RDO por matrícula + data", () => {
  const emp = [
    { id: "e1", matricula: "101" }, { id: "e2", matricula: "0102" }, { id: "e3", matricula: "103" },
    { id: "e4", matricula: "200" }, { id: "e5", matricula: "200" }, // matrícula repetida no cadastro
  ];
  const rdos = [
    { id: "r1", data: "2026-12-07", equipe: "Equipe Alfa", status_validacao: "validado", tipo_rdo: "manual", encarregado_employee_id: "e3" },
    { id: "r2", data: "2026-12-07", equipe: "Equipe Beta" },
    { id: "r3", data: "2026-12-08", equipe: "" },
    { id: "r4", data: "2026-12-08", equipe: "Equipe Gama", status_validacao: "RASCUNHO" },
    { id: "r5", data: "2026-12-09", equipe: "Equipe Gama", tipo_rdo: "automatico" },
    { id: "r6", data: "2026-12-09", equipe: "equipe  alfa" },
  ];
  const efetivo = [
    { rdo_id: "r1", employee_id: "e1", matricula: null },        // via cadastro
    { rdo_id: "r1", employee_id: null, matricula: "00102" },     // via matrícula do RDO
    { rdo_id: "r2", employee_id: "e2", matricula: "102" },       // e2 também na Beta → ambíguo
    { rdo_id: "r3", employee_id: "e1", matricula: "101" },       // RDO sem equipe
    { rdo_id: "r4", employee_id: "e1", matricula: "101" },       // rascunho: ignorado
    { rdo_id: "r5", employee_id: "e1", matricula: "101" },       // automático: ignorado
    { rdo_id: "r6", employee_id: "e1", matricula: "999" },       // conflito RDO × cadastro
    { rdo_id: "r6", employee_id: null, matricula: null, nome: "FULANO|||CICLANO" }, // sem chave: não vincula por nome
    { rdo_id: "r1", employee_id: "e4", matricula: null },
  ];
  const idx = indexarRdo(emp, rdos, efetivo);
  const l = (mat: string, data: string, he70 = 1): LinhaPonto => ({ ...base({ b: [] }), matricula: mat, matriculaKey: mat.replace(/^0+/, ""), data, he70 });

  it("define a equipe só quando há exatamente uma no dia", () => {
    const v = vincularEquipes([
      l("101", "2026-12-07"), l("102", "2026-12-07"), l("103", "2026-12-07"), l("101", "2026-12-08"),
      l("101", "2026-12-09"), l("101", "2026-12-10"), l("200", "2026-12-07"), l("101", "2026-12-11"),
    ], idx);
    expect(v.map((x) => [x.matriculaKey, x.data, x.status, x.equipe])).toEqual([
      ["101", "2026-12-07", "ok", "Equipe Alfa"],
      ["102", "2026-12-07", "equipes_multiplas", null],
      ["103", "2026-12-07", "ok", "Equipe Alfa"], // encarregado
      ["101", "2026-12-08", "rdo_sem_equipe", null],
      ["101", "2026-12-09", "conflito_matricula", null],
      ["101", "2026-12-10", "sem_rdo", null],
      ["200", "2026-12-07", "matricula_repetida_cadastro", null],
      ["101", "2026-12-11", "sem_rdo", null],
    ]);
    expect(v[1].equipesCandidatas).toEqual(["Equipe Alfa", "Equipe Beta"]);
    expect(idx.efetivoSemChave).toBe(2); // FULANO e CICLANO: duas pessoas sem matrícula
  });

  it("ranking soma só as datas selecionadas e separa pendências", () => {
    const v = vincularEquipes([
      l("101", "2026-12-07", 4), l("103", "2026-12-07", 2), l("102", "2026-12-07", 1), l("101", "2026-12-10", 0.5),
    ], idx);
    const r = calcularRanking(v, "2026-12-07", "2026-12-13");
    expect(r.ranking).toEqual([{ equipe: "Equipe Alfa", he70: 6, he100: 0, heTotal: 6, noturno: 0, pessoas: 2, dias: 2 }]);
    expect(r.pendencias.map((p) => [p.status, p.heTotal])).toEqual([["equipes_multiplas", 1], ["sem_rdo", 0.5]]);
    expect(r.hePendente).toBe(1.5);
    expect(r.liderConfirmado).toBe(true);

    const soDia10 = calcularRanking(v, "2026-12-10", "2026-12-10");
    expect(soDia10.ranking).toEqual([]);
    expect(soDia10.hePendente).toBe(0.5);
    expect(soDia10.liderConfirmado).toBe(false);
  });

  it("semanas diferentes produzem totais diferentes", () => {
    const rd = [{ id: "a", data: "2026-12-07", equipe: "Equipe Alfa" }, { id: "b", data: "2026-12-14", equipe: "Equipe Alfa" }];
    const ef = [{ rdo_id: "a", employee_id: null, matricula: "5" }, { rdo_id: "b", employee_id: null, matricula: "5" }];
    const v = vincularEquipes([l("5", "2026-12-07", 3), l("5", "2026-12-14", 1)], indexarRdo([], rd, ef));
    expect(calcularRanking(v, "2026-12-07", "2026-12-13").ranking[0].heTotal).toBe(3);
    expect(calcularRanking(v, "2026-12-14", "2026-12-20").ranking[0].heTotal).toBe(1);
  });

  it("líder não é confirmado quando as pendências podem virar o ranking", () => {
    const rd = [{ id: "a", data: "2026-12-07", equipe: "A" }, { id: "b", data: "2026-12-07", equipe: "B" }];
    const ef = [{ rdo_id: "a", employee_id: null, matricula: "1" }, { rdo_id: "b", employee_id: null, matricula: "2" }];
    const v = vincularEquipes([l("1", "2026-12-07", 5), l("2", "2026-12-07", 4), l("3", "2026-12-07", 2)], indexarRdo([], rd, ef));
    const r = calcularRanking(v, "2026-12-07", "2026-12-13");
    expect(r.ranking.map((t) => t.equipe)).toEqual(["A", "B"]);
    expect(r.liderConfirmado).toBe(false);
  });
});

describe("efetivo agrupado no RDO (\"|||\")", () => {
  const rdo = [{ id: "g1", data: "2026-12-07", equipe: "Equipe Alfa" }];
  const lp = (mat: string): LinhaPonto => ({ ...base({ b: [] }), matricula: mat, matriculaKey: mat, data: "2026-12-07", he70: 1 });
  const status = (idx: ReturnType<typeof indexarRdo>, mats: string[]) =>
    vincularEquipes(mats.map(lp), idx).map((x) => [x.matriculaKey, x.status, x.equipe]);

  it("cada matrícula da linha agrupada vira uma pessoa, sem juntar os números", () => {
    const idx = indexarRdo([], rdo, [{ rdo_id: "g1", employee_id: null, matricula: "0123|||0456", nome: "FULANO|||CICLANO" }]);
    expect(status(idx, ["123", "456", "1230456"])).toEqual([
      ["123", "ok", "Equipe Alfa"],
      ["456", "ok", "Equipe Alfa"],
      ["1230456", "sem_rdo", null],
    ]);
    expect(idx.efetivoSemChave).toBe(0);
  });

  it("junção das matrículas não casa com outra matrícula real", () => {
    const idx = indexarRdo([{ id: "e9", matricula: "123" }], rdo, [{ rdo_id: "g1", employee_id: null, matricula: "1|||23" }]);
    expect(status(idx, ["123", "1", "23"])).toEqual([
      ["123", "sem_rdo", null],
      ["1", "ok", "Equipe Alfa"],
      ["23", "ok", "Equipe Alfa"],
    ]);
  });

  it("posição sem matrícula conta como pessoa sem chave; posição vazia dos dois lados não conta", () => {
    const idx = indexarRdo([], rdo, [
      { rdo_id: "g1", employee_id: null, matricula: "101||||||102", nome: "A|||B|||C" }, // B sem matrícula
      { rdo_id: "g1", employee_id: null, matricula: "103", nome: "D|||E" },              // E sem matrícula
      { rdo_id: "g1", employee_id: null, matricula: "104||||||", nome: "F|||" },          // posição final vazia
    ]);
    expect(status(idx, ["101", "102", "103", "104"]).map((s) => s[1])).toEqual(["ok", "ok", "ok", "ok"]);
    expect(idx.efetivoSemChave).toBe(2);
  });

  it("ignora employee_id em linha agrupada (não gera conflito com o cadastro)", () => {
    const idx = indexarRdo([{ id: "e1", matricula: "999" }], rdo, [{ rdo_id: "g1", employee_id: "e1", matricula: "101|||102" }]);
    expect(status(idx, ["101", "102", "999"])).toEqual([
      ["101", "ok", "Equipe Alfa"],
      ["102", "ok", "Equipe Alfa"],
      ["999", "sem_rdo", null],
    ]);
  });

  it("linha agrupada de rascunho continua ignorada", () => {
    const idx = indexarRdo([], [{ ...rdo[0], status_validacao: "rascunho" }], [{ rdo_id: "g1", employee_id: null, matricula: "101|||102" }]);
    expect(status(idx, ["101"]).map((s) => s[1])).toEqual(["sem_rdo"]);
    expect(idx.efetivoSemChave).toBe(0);
  });

  it("mesma pessoa em linha agrupada e em linha simples da mesma equipe não duplica", () => {
    const idx = indexarRdo([], rdo, [
      { rdo_id: "g1", employee_id: null, matricula: "101|||102" },
      { rdo_id: "g1", employee_id: null, matricula: "101" },
    ]);
    const v = vincularEquipes([lp("101")], idx);
    expect([v[0].status, v[0].equipesCandidatas]).toEqual(["ok", ["Equipe Alfa"]]);
  });
});

describe("arquivo e período", () => {
  it("aceita só .xlsx até 10 MB", () => {
    expect(validarArquivoExcel({ name: "ponto.xlsx", size: 1000 })).toBeNull();
    expect(validarArquivoExcel({ name: "ponto.pdf", size: 1000 })).toMatch(/xlsx/);
    expect(validarArquivoExcel({ name: "ponto.xlsx", size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
  });
  it("conta dias do período", () => {
    expect(diasNoPeriodo("2026-12-07", "2026-12-13")).toBe(7);
    expect(diasNoPeriodo("2026-12-13", "2026-12-07")).toBe(0);
  });
});

describe("carga de referências", () => {
  it("usa apenas select e ignora efetivo de RDO rascunho/automático", async () => {
    const chamadas: string[] = [];
    const colunas: Record<string, string> = {};
    const tabelas: Record<string, unknown[]> = {
      employees: [{ id: "e1", matricula: "1" }],
      rdo_diarios: [{ id: "r1", data: "2026-12-07", equipe: "A" }, { id: "r2", data: "2026-12-07", equipe: "B", status_validacao: "rascunho" }],
      rdo_efetivo: [{ rdo_id: "r1", employee_id: "e1", matricula: "1" }],
    };
    const sb = {
      from(t: string) {
        const q: Record<string, unknown> = {
          select: (c: string) => { chamadas.push(`${t}.select`); colunas[t] = c; return q; },
          eq: () => q, gte: () => q, lte: () => q, order: () => q,
          in: (_c: string, ids: string[]) => { chamadas.push(`${t}.in:${ids.join(",")}`); return q; },
          range: async () => ({ data: tabelas[t], error: null }),
          insert: () => { throw new Error("escrita proibida"); },
          update: () => { throw new Error("escrita proibida"); },
          upsert: () => { throw new Error("escrita proibida"); },
          delete: () => { throw new Error("escrita proibida"); },
        };
        return q;
      },
    };
    const ref = await carregarReferenciasRdo(sb as unknown as ClienteLeitura, "c1", "2026-12-07", "2026-12-13");
    expect(ref.efetivo).toHaveLength(1);
    expect(chamadas).toContain("rdo_efetivo.in:r1");
    expect(colunas.rdo_efetivo).toBe("rdo_id,employee_id,matricula,nome"); // nome: conta pessoas sem matrícula em linhas agrupadas
  });
});
