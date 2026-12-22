import { describe, expect, it, vi } from "vitest";
import { gravarComplementosRdo, montarComplementosRdo, montarLinhasRdo, type DadosRdo } from "./rdoLinhas";

const tabelas = (d: DadosRdo) => Object.fromEntries(montarLinhasRdo("r1", "c1", d).map((x) => [x.tabela, x.linhas])) as Record<string, any[]>;
const trecho = { id: "x", tipo_servico: "CAPA", sentido: "CRESCENTE", faixa: "1", estaca_inicial: "10", estaca_final: "20", comprimento_m: "100", largura_m: "3,5", espessura_m: "5", densidade: "2,4", observacoes: "" };

describe("linhas gravadas do RDO", () => {
  it("CAUQ: calcula área, volume e tonelagem com vírgula decimal", () => {
    const [p] = tabelas({ tipoRdo: "CAUQ", producaoCauq: { trechos: [trecho] } }).rdo_producao;
    expect(p).toMatchObject({ rdo_id: "r1", company_id: "c1", sentido_faixa: "CRESCENTE - 1", km_inicial: 10, area_m2: 350, volume_m3: 17.5, tonelagem: 42, espessura_cm: 5 });
  });
  it("Infra: volume com 3 casas e retrabalho", () => {
    const [p] = tabelas({ tipoRdo: "INFRAESTRUTURA", infraProducao: [{ comprimento_m: "10", largura_m: "1,5", espessura_cm: "17", is_retrabalho: true }] }).rdo_producao;
    expect(p).toMatchObject({ area_m2: 15, volume_m3: 2.55, is_retrabalho: true });
  });
  it("Sem Produção dispensa trechos, mas não joga fora sinalização e DMT", () => {
    const t = tabelas({ tipoRdo: "CAUQ", semProducao: true, producaoCauq: { trechos: [trecho] }, sinalizacoesHorizontais: [{ id: "s", tipo: "Bordo" }, { id: "v", tipo: "" }], informacoesDmt: { dmt_usina_km: "12,5" } });
    expect(t.rdo_producao).toBeUndefined();
    expect(t.rdo_sinalizacao_horizontal).toHaveLength(1);
    expect(t.rdo_informacoes_dmt[0]).toMatchObject({ dmt_usina_km: 12.5, dmt_canteiro_km: null });
  });
  it("respeita as marcações 'sem' e remove repetidos", () => {
    const equip = { categoria: "BOBCAT", frota: "B1", tipo: "BOBCAT" };
    const d: DadosRdo = { tipoRdo: "CAUQ", equipamentos: [equip, { ...equip }, { categoria: "BOBCAT" }], nfMassa: [{ nf: "0012", placa: "ABC", tonelagem: "20,5", tipo_material: "Outro", tipo_material_outro: "Binder" }] };
    expect(tabelas(d).rdo_equipamentos).toHaveLength(1);
    expect(tabelas(d).rdo_nf_massa[0]).toMatchObject({ nf: "12", tonelagem: 20.5, tipo_material: "Binder" });
    expect(tabelas({ ...d, semEquipamentos: true, semNota: true })).toEqual({});
  });
  it("Folga e Cancelou não gravam horário", () => {
    const d: DadosRdo = { tipoRdo: "CAUQ", efetivo: [{ funcao: "OPERADOR", nome: "A|||B", employee_id: "e" }], globalEntrada: "07:00", globalSaida: "17:00" };
    expect(tabelas(d).rdo_efetivo[0]).toMatchObject({ entrada: "07:00", saida: "17:00", employee_id: null });
    expect(tabelas({ ...d, semOperacao: true }).rdo_efetivo[0]).toMatchObject({ entrada: null, saida: null });
  });
  it("Pátio grava status e observação nos campos já usados pelos relatórios", () => {
    expect(tabelas({ tipoRdo: "PATIO", equipamentosPatio: [{ frota: "F1", status_patio: "Disposição", observacao: "ok" }] }).rdo_equipamentos[0])
      .toMatchObject({ categoria: "PATIO", sub_tipo: "Disposição", empresa_dona: "ok" });
  });
});

describe("complementos de Canteiro e PV", () => {
  it("separa insumos e atividades, só no tipo certo", () => {
    const d: DadosRdo = { tipoRdo: "CANTEIRO", nfInsumos: [{ nf: "7", material: "CAP", quantidade: "10", photo_url: "u" }, { nf: "" }], teveUsinagem: true, totalUsinado: "350,5", atividadesCanteiro: "x" };
    const r = montarComplementosRdo("r1", "c1", d);
    expect(r.insumos).toEqual([{ rdo_id: "r1", company_id: "c1", nf: "7", fornecedor: null, material: "CAP", quantidade: "10", foto_url: "u" }]);
    expect(r.complemento).toMatchObject({ teve_usinagem: true, total_usinado_ton: 350.5, atividades_canteiro: null });
    expect(montarComplementosRdo("r1", "c1", { ...d, tipoRdo: "CAUQ" })).toEqual({ insumos: [], complemento: null });
    expect(montarComplementosRdo("r1", "c1", { tipoRdo: "PV", pvData: { rua: "A" } }).complemento).toMatchObject({ pv: { rua: "A" } });
  });
  it("sem as tabelas no banco: avisa quando perderia dado e não atrapalha os outros tipos", async () => {
    const insert = vi.fn();
    const client = { from: () => ({ delete: () => ({ eq: async () => ({ error: { code: "PGRST205" } }) }), insert }) };
    expect(await gravarComplementosRdo(client, "r1", "c1", { tipoRdo: "CANTEIRO", atividadesCanteiro: "limpeza" })).toBe(false);
    expect(await gravarComplementosRdo(client, "r1", "c1", { tipoRdo: "CAUQ" })).toBe(true);
    expect(insert).not.toHaveBeenCalled();
  });
  it("outros erros do banco não são engolidos", async () => {
    const client = { from: () => ({ delete: () => ({ eq: async () => ({ error: { code: "42501" } }) }) }) };
    await expect(gravarComplementosRdo(client, "r1", "c1", { tipoRdo: "CANTEIRO" })).rejects.toEqual({ code: "42501" });
  });
});
