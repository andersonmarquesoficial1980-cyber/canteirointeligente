import { describe, expect, it } from "vitest";
import { contarPessoas, montarRepeticao, type CadastroAtual } from "./rdoRepetir";

const cadastro = (extra: Partial<CadastroAtual> = {}): CadastroAtual => ({ frotas: [], inativos: [], empresas: [], funcionariosTerceiros: [], ...extra });
const vazio = { equipamentos: [], efetivo: [], terceiros: [] };

describe("repetir o último RDO", () => {
  it("copia equipamentos ativos e avisa os que saíram", () => {
    const r = montarRepeticao({ ...vazio, equipamentos: [
      { id: "a", frota: "FA01", categoria: "FRESADORA", tipo: "FRESADORA" }, { frota: "cp02", categoria: "VEÍCULOS EM GERAL", sub_tipo: "CAMINHÃO PIPA" },
      { frota: "ALUGADA" }, { patrimonio: "P1", empresa_dona: "X" },
    ] }, cadastro({ frotas: [{ frota: "FA01", status: "ativo" }, { frota: "CP02", status: "em_manutencao" }] }));
    expect(r.equipamentos.map((e) => e.frota || e.patrimonio)).toEqual(["FA01", "ALUGADA", "P1"]);
    expect(r.equipamentos[0].id).not.toBe("a");
    expect(r.equipamentos[2].is_menor).toBe(true);
    expect(r.fora).toEqual(["cp02 (em manutenção)"]);
  });

  it("tira quem não está ativo, sem trocar matrículas nem levar horário", () => {
    const r = montarRepeticao({ ...vazio, efetivo: [
      { funcao: "RASTELEIRO", nome: "Ana|||Beto|||Caio", matricula: "1|||2|||3", entrada: "07:00", saida: "17:00", employee_id: null },
      { funcao: "OPERADOR", nome: "Duda", matricula: "4", employee_id: "e4" },
      { funcao: "GREIDISTA", nome: "Edu", matricula: "5", employee_id: "e5" },
    ] }, cadastro({ inativos: [
      { id: "e2", name: "Beto", matricula: "2", status: "ferias" }, { id: "e4", name: "Duda", matricula: "4", status: "demitido" },
      { id: "outro", name: "Ana", matricula: "99", status: "demitido" },
    ] }));
    expect(r.efetivo).toHaveLength(2);
    expect(r.efetivo[0]).toMatchObject({ nome: "Ana|||Caio", matricula: "1|||3", entrada: "", saida: "", employee_id: null });
    expect(r.efetivo[1]).toMatchObject({ nome: "Edu", employee_id: "e5" });
    expect(r.fora).toEqual(["Beto (férias)", "Duda (desligado)"]);
    expect(contarPessoas(r.efetivo)).toBe(3);
  });

  it("agrupa terceirizados por empresa e só leva os ativos", () => {
    const t = (funcionario_id: string) => ({ empresa_id: "E", funcionario_id, funcionario_nome: funcionario_id.toUpperCase() });
    const r = montarRepeticao({ ...vazio, terceiros: [t("a"), t("b"), t("c")] },
      cadastro({ empresas: [{ id: "E" }], funcionariosTerceiros: [{ id: "a" }, { id: "c" }] }));
    expect(r.terceirizados).toMatchObject([{ empresa_id: "E", funcionario_ids: ["a", "c"] }]);
    expect(r.fora).toEqual(["B (terceirizado inativo)"]);
  });
});
