import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { calcularRanking, indexarRdo, matrizDaAba, vincularEquipes, type ClienteLeitura } from "./pontoExcelConferencia";
import {
  PONTO_EXCEL_HISTORICO_HABILITADO, carregarHistoricoPeriodo, chaveDia, diaSalvoParaLinha, diferencas, importarDias,
  lerPlanilhaParaImportacao, linhaParaPayload, mesmoConteudo, planejarImportacao,
  type ConflitoSalvo, type DiaPayload, type DiaSalvo,
} from "./pontoExcelHistorico";

// Todos os dados são sintéticos.
const CAB = ["Data", "Nome", "Cargo", "1ª Entrada", "1ª Saída", "2ª Entrada", "2ª Saída", "3ª Entrada", "3ª Saída", "4ª Entrada", "4ª Saída",
  "Débito", "H. intervalo", "Horas normais", "Horas extras fator 1 (70%)", "Horas extras fator 2 (100%)", "Adicional noturno", "Matrícula"];
const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const rotulo = (iso: string) => `${DIAS_SEMANA[new Date(`${iso}T12:00:00`).getDay()]} ${iso.split("-").reverse().join("/")}`;

function planilha(linhas: Array<{ data: string; mat: string; b?: string[]; he70?: string; he100?: string; not?: string }>) {
  const rows = linhas.map((l) => {
    const b = [...(l.b ?? ["07:00", "11:00", "12:00", "17:00"]), "", "", "", "", "", "", "", ""].slice(0, 8);
    return [rotulo(l.data), "PESSOA FICTICIA", "AUXILIAR", ...b, "00:00", "01:00", "08:00", l.he70 ?? "00:00", l.he100 ?? "00:00", l.not ?? "00:00", l.mat];
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Espelho de ponto"], CAB, ...rows]), "Plan1");
  const lido = XLSX.read(XLSX.write(wb, { type: "array", bookType: "xlsx" }), { type: "array" });
  return lerPlanilhaParaImportacao(matrizDaAba(lido.Sheets.Plan1, XLSX.utils.decode_range, XLSX.utils.encode_cell));
}

/** Banco em memória com as MESMAS regras de fn_ponto_excel_importar / fn_ponto_excel_resolver_conflito. */
class BancoFake {
  versoes: DiaSalvo[] = [];
  conflitos: ConflitoSalvo[] = [];
  private seq = 0;
  importar(dias: DiaPayload[]) {
    const pend = this.pendentes();
    const ids = new Set(pend.map((p) => p.id));
    const plano = planejarImportacao(dias, this.versoes.filter((v) => v.vigente), pend, this.versoes.filter((v) => !v.vigente && !ids.has(v.id)));
    for (const it of plano.itens) {
      if (it.decisao === "nova" || it.decisao === "conflito") {
        const { linha, ...resto } = it.dia;
        const v: DiaSalvo = { ...resto, linha_planilha: linha, id: `v${++this.seq}`, vigente: it.decisao === "nova" };
        this.versoes.push(v);
        if (it.decisao === "conflito") this.conflitos.push({ id: `c${++this.seq}`, matricula_key: v.matricula_key, data: v.data, versao_nova_id: v.id, status: "pendente" });
      }
    }
    return plano;
  }
  pendentes() {
    const ids = new Set(this.conflitos.filter((c) => c.status === "pendente").map((c) => c.versao_nova_id));
    return this.versoes.filter((v) => ids.has(v.id));
  }
  resolver(id: string, acao: "manter" | "substituir") {
    const c = this.conflitos.find((x) => x.id === id)!;
    if (acao === "substituir") {
      this.versoes.forEach((v) => { if (chaveDia(v) === chaveDia(c) && v.vigente) v.vigente = false; });
      this.versoes.find((v) => v.id === c.versao_nova_id)!.vigente = true;
    }
    c.status = acao === "substituir" ? "substituida" : "mantida";
  }
  periodo(inicio: string, fim: string) {
    return this.versoes.filter((v) => v.vigente && v.data >= inicio && v.data <= fim);
  }
  heTotal(inicio: string, fim: string) {
    return this.periodo(inicio, fim).reduce((s, v) => s + v.he70_min + v.he100_min, 0) / 60;
  }
}

describe("payload a partir da planilha", () => {
  it("guarda batidas como texto, preserva vazias e virada da meia-noite, horas em minutos", () => {
    const r = planilha([{ data: "2026-12-07", mat: "00042", b: ["22:00", "02:00", "", "", "03:00", "06:00"], he70: "01:30", not: "06:00" }]);
    const p = linhaParaPayload(r.linhas[0]);
    expect(p).toMatchObject({ matricula_key: "42", data: "2026-12-07", he70_min: 90, he100_min: 0, noturno_min: 360 });
    expect(p.batidas).toEqual(["22:00", "02:00", null, null, "03:00", "06:00", null, null]);
  });

  it("batida ilegível é guardada como veio, sem correção", () => {
    const r = planilha([{ data: "2026-12-07", mat: "1", b: ["7h", "11:00"] }]);
    expect(linhaParaPayload(r.linhas[0]).batidas.slice(0, 2)).toEqual(["7h", "11:00"]);
    expect(r.alertas.map((a) => a.tipo)).toContain("BATIDA_INVALIDA");
  });

  it("volta do banco para a conferência sem perder informação", () => {
    const r = planilha([{ data: "2026-12-07", mat: "1", b: ["22:00", "06:00"], he100: "02:00" }]);
    const p = linhaParaPayload(r.linhas[0]);
    const { linha, ...resto } = p;
    const l = diaSalvoParaLinha({ ...resto, linha_planilha: linha, id: "x", vigente: true });
    expect(l.batidas.slice(0, 2)).toEqual([1320, 360]);
    expect(l.he100).toBe(2);
    expect(linhaParaPayload(l)).toEqual(p);
  });
});

describe("planejamento da importação (mesmas regras do SQL)", () => {
  const dia = (data: string, he70 = 60, b: Array<string | null> = ["07:00", "17:00", null, null, null, null, null, null]): DiaPayload => ({
    matricula_key: "1", matricula: "1", data, nome: "A", cargo: null, batidas: b, he70_min: he70, he100_min: 0, noturno_min: 0, normais_min: 480, debito_min: 0, linha: 2,
  });
  const salvo = (d: DiaPayload, id: string, vigente = true): DiaSalvo => { const { linha: _l, ...r } = d; return { ...r, id, vigente }; };

  it("classifica nova, igual, conflito e já pendente", () => {
    const plano = planejarImportacao(
      [dia("2026-12-01"), dia("2026-12-02"), dia("2026-12-03", 120), dia("2026-12-04", 90)],
      [salvo(dia("2026-12-02"), "a"), salvo(dia("2026-12-03"), "b"), salvo(dia("2026-12-04"), "c")],
      [salvo(dia("2026-12-04", 90), "p", false)],
    );
    expect(plano.itens.map((i) => i.decisao)).toEqual(["nova", "igual", "conflito", "ja_pendente"]);
    expect([plano.novas, plano.iguais, plano.conflitos, plano.jaPendentes]).toEqual([1, 1, 1, 1]);
    const comDecidida = planejarImportacao([dia("2026-12-03", 120)], [salvo(dia("2026-12-03"), "b")], [], [salvo(dia("2026-12-03", 120), "d", false)]);
    expect(comDecidida.itens[0].decisao).toBe("ja_decidida");
    expect([plano.dataMin, plano.dataMax]).toEqual(["2026-12-01", "2026-12-04"]);
  });

  it("nome diferente não é conflito; batida diferente é", () => {
    expect(mesmoConteudo({ ...dia("2026-12-01"), nome: "OUTRA GRAFIA" } as DiaPayload, dia("2026-12-01"))).toBe(true);
    const mudou = dia("2026-12-01", 60, ["07:05", "17:00", null, null, null, null, null, null]);
    expect(mesmoConteudo(mudou, dia("2026-12-01"))).toBe(false);
    expect(diferencas(dia("2026-12-01"), mudou)).toEqual(["1ª entrada: 07:00 → 07:05"]);
    expect(diferencas(dia("2026-12-01"), dia("2026-12-01", 75))).toEqual(["HE 70%: 1:00 → 1:15"]);
  });

  it("recusa matrícula+data repetidas no mesmo envio", () => {
    expect(() => planejarImportacao([dia("2026-12-01"), dia("2026-12-01")], [], [])).toThrow(/repetida/);
  });
});

describe("acúmulo de semanas (banco em memória)", () => {
  const sem1 = () => planilha([ // atravessa o mês: 30/11 a 06/12
    { data: "2026-11-30", mat: "1", he70: "02:00" }, { data: "2026-12-01", mat: "1", he70: "01:00" },
    { data: "2026-12-05", mat: "2", he100: "04:00" }, { data: "2026-12-06", mat: "2", he100: "03:00" },
  ]).linhas.map(linhaParaPayload);
  const sem2 = () => planilha([
    { data: "2026-12-07", mat: "1", he70: "01:30" }, { data: "2026-12-08", mat: "2", he70: "00:30" },
  ]).linhas.map(linhaParaPayload);

  it("acumula sem substituir e não conta reenvio duas vezes", () => {
    const db = new BancoFake();
    expect(db.importar(sem1()).novas).toBe(4);
    expect(db.importar(sem2()).novas).toBe(2);
    const reenvio = db.importar(sem1());
    expect([reenvio.novas, reenvio.iguais, reenvio.conflitos]).toEqual([0, 4, 0]);
    expect(db.versoes).toHaveLength(6);
    expect(db.heTotal("2026-11-30", "2026-12-13")).toBe(12);
  });

  it("qualquer período é calculado pelos dias: semana que atravessa o mês, mês, dia único", () => {
    const db = new BancoFake();
    db.importar(sem1()); db.importar(sem2());
    expect(db.heTotal("2026-11-01", "2026-11-30")).toBe(2);   // novembro: só 30/11
    expect(db.heTotal("2026-12-01", "2026-12-31")).toBe(10);  // dezembro
    expect(db.heTotal("2026-11-30", "2026-12-06")).toBe(10);  // semana 1 inteira
    expect(db.heTotal("2026-12-07", "2026-12-13")).toBe(2);   // semana 2 (diferente da 1)
    expect(db.heTotal("2023-01-01", "2023-12-31")).toBe(0);   // anos atrás, sem dados
  });

  it("envio sobreposto com valor diferente vira conflito; total não muda até a decisão", () => {
    const db = new BancoFake();
    db.importar(sem1());
    const corrigida = planilha([
      { data: "2026-12-01", mat: "1", he70: "03:00" },          // divergente
      { data: "2026-12-05", mat: "2", he100: "04:00" },         // igual
      { data: "2026-12-07", mat: "1", he70: "01:30" },          // nova
    ]).linhas.map(linhaParaPayload);
    const plano = db.importar(corrigida);
    expect([plano.novas, plano.iguais, plano.conflitos]).toEqual([1, 1, 1]);
    expect(db.heTotal("2026-12-01", "2026-12-01")).toBe(1);   // continua a versão original
    expect(db.importar(corrigida).jaPendentes).toBe(1);        // reenviar a corrigida não duplica o conflito

    db.resolver(db.conflitos[0].id, "substituir");
    expect(db.heTotal("2026-12-01", "2026-12-01")).toBe(3);
    expect(db.versoes.filter((v) => v.data === "2026-12-01")).toHaveLength(2); // a antiga continua guardada
    expect(db.importar(corrigida).iguais).toBe(3);
    // reenviar o arquivo ANTIGO depois da decisão não reabre o conflito
    const antigo = db.importar(sem1());
    expect([antigo.jaDecididas, antigo.conflitos]).toEqual([1, 0]);
    expect(db.conflitos.filter((c) => c.status === "pendente")).toHaveLength(0);
  });

  it("manter a versão atual também não reabre o conflito em novo reenvio", () => {
    const db = new BancoFake();
    db.importar(sem1());
    const outra = planilha([{ data: "2026-11-30", mat: "1", he70: "09:00" }]).linhas.map(linhaParaPayload);
    expect(db.importar(outra).conflitos).toBe(1);
    db.resolver(db.conflitos[0].id, "manter");
    expect(db.heTotal("2026-11-30", "2026-11-30")).toBe(2);
    const de_novo = db.importar(outra);
    expect([de_novo.jaDecididas, de_novo.conflitos]).toEqual([1, 0]);
  });

  it("ranking do mês a partir do histórico, com conflito pendente fora do ranking", () => {
    const db = new BancoFake();
    db.importar(sem1()); db.importar(sem2());
    db.importar(planilha([{ data: "2026-12-08", mat: "2", he70: "05:00" }]).linhas.map(linhaParaPayload)); // conflito
    const rdos = [
      { id: "r1", data: "2026-12-01", equipe: "Equipe Norte" }, { id: "r2", data: "2026-12-07", equipe: "Equipe Norte" },
      { id: "r3", data: "2026-12-05", equipe: "Equipe Sul" }, { id: "r4", data: "2026-12-06", equipe: "Equipe Sul" },
      { id: "r5", data: "2026-12-08", equipe: "Equipe Sul" },
    ];
    const ef = [
      { rdo_id: "r1", employee_id: null, matricula: "1" }, { rdo_id: "r2", employee_id: null, matricula: "1" },
      { rdo_id: "r3", employee_id: null, matricula: "2" }, { rdo_id: "r4", employee_id: null, matricula: "2" },
      { rdo_id: "r5", employee_id: null, matricula: "2" },
    ];
    const pend = new Set(db.conflitos.filter((c) => c.status === "pendente").map(chaveDia));
    const linhas = db.periodo("2026-12-01", "2026-12-31").map(diaSalvoParaLinha);
    const r = calcularRanking(vincularEquipes(linhas, indexarRdo([], rdos, ef), pend), "2026-12-01", "2026-12-31");
    expect(r.ranking.map((t) => [t.equipe, t.heTotal])).toEqual([["Equipe Sul", 7], ["Equipe Norte", 2.5]]);
    expect(r.pendencias.map((p) => [p.status, p.heTotal])).toEqual([["conflito_versao", 0.5]]);
    expect(r.liderConfirmado).toBe(true);
  });
});

describe("acesso ao banco", () => {
  it("consulta o período só com select (vigentes + conflitos pendentes)", async () => {
    const filtros: string[] = [];
    const dados: Record<string, unknown[]> = {
      ponto_dia_versoes: [{ id: "v1", matricula_key: "1", data: "2026-12-07", vigente: true }],
      ponto_dia_conflitos: [{ id: "c1", matricula_key: "1", data: "2026-12-07", versao_nova_id: "v9", status: "pendente" }],
    };
    const sb = {
      from(t: string) {
        const q: Record<string, unknown> = {};
        const enc = (nome: string) => (...a: unknown[]) => { filtros.push(`${t}.${nome}(${a.join(",")})`); return q; };
        for (const m of ["eq", "gte", "lte", "order", "in"]) q[m] = enc(m);
        q.select = () => q;
        q.range = async () => ({ data: dados[t], error: null });
        for (const m of ["insert", "update", "upsert", "delete"]) q[m] = () => { throw new Error("escrita proibida"); };
        return q;
      },
    } as unknown as ClienteLeitura;
    const h = await carregarHistoricoPeriodo(sb, "c", "2026-12-01", "2026-12-31");
    expect(h.dias).toHaveLength(1);
    expect(h.conflitos).toHaveLength(1);
    expect(filtros).toEqual(expect.arrayContaining([
      "ponto_dia_versoes.eq(vigente,true)", "ponto_dia_versoes.gte(data,2026-12-01)", "ponto_dia_versoes.lte(data,2026-12-31)",
      "ponto_dia_conflitos.eq(status,pendente)", "ponto_dia_versoes.in(id,v9)",
    ]));
  });

  it("grava só pela função do banco, com os parâmetros esperados", async () => {
    expect(PONTO_EXCEL_HISTORICO_HABILITADO).toBe(true);
    const rpc = vi.fn().mockResolvedValue({ data: { importacao_id: "i", novas: 1, iguais: 0, conflitos: 0, ja_pendentes: 0 }, error: null });
    await expect(importarDias({ rpc }, "c", "a.xlsx", "0".repeat(64), [])).rejects.toThrow(/Nenhuma linha/);
    expect(rpc).not.toHaveBeenCalled();
    const dia = linhaParaPayload(planilha([{ data: "2026-12-07", mat: "1" }]).linhas[0]);
    const r = await importarDias({ rpc }, "c", "a.xlsx", "0".repeat(64), [dia]);
    expect(r.novas).toBe(1);
    expect(rpc).toHaveBeenCalledWith("fn_ponto_excel_importar", { p_company_id: "c", p_arquivo_nome: "a.xlsx", p_arquivo_sha256: "0".repeat(64), p_linhas: [dia] });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Sem permissão para importar ponto desta empresa" } });
    await expect(importarDias({ rpc }, "c", "a.xlsx", "0".repeat(64), [dia])).rejects.toThrow(/Sem permissão/);
  });
});
