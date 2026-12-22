import { ehEquipamentoMenor } from "@/lib/rdoEquipamentoLista";

/** Monta o que pode ser reaproveitado do último RDO da equipe. Horários, notas, produção e observações nunca são copiados. */
type Linha = Record<string, any>;
export type RdoAnterior = { equipamentos: Linha[]; efetivo: Linha[]; terceiros: Linha[] };
export type CadastroAtual = {
  /** Frotas citadas no RDO anterior e o status atual delas. */
  frotas: { frota: string | null; status: string | null }[];
  /** Funcionários que hoje não estão ativos. */
  inativos: { id: string; name: string | null; matricula: string | null; status: string | null }[];
  empresas: { id: string }[];
  funcionariosTerceiros: { id: string }[];
};

const chave = (v: unknown) => String(v ?? "").trim().toUpperCase();
const STATUS: Record<string, string> = { em_manutencao: "em manutenção", devolvido: "devolvido", ferias: "férias", afastado: "afastamento", demitido: "desligado" };
const motivo = (s: unknown) => STATUS[String(s ?? "")] || String(s || "inativo").replace(/_/g, " ");
const texto = (v: unknown) => String(v ?? "");

export const contarPessoas = (efetivo: Linha[]) =>
  efetivo.reduce((n, e) => n + texto(e.nome).split("|||").filter((p) => p.trim()).length, 0);

export function montarRepeticao(anterior: RdoAnterior, cadastro: CadastroAtual) {
  const fora: string[] = [];

  const situacao = new Map<string, string[]>();
  for (const f of cadastro.frotas) situacao.set(chave(f.frota), [...(situacao.get(chave(f.frota)) || []), texto(f.status)]);
  const equipamentos = anterior.equipamentos.filter((e) => {
    const status = situacao.get(chave(e.frota));
    if (!chave(e.frota) || !status || status.some((s) => ["ativo", "operando"].includes(s.toLowerCase()))) return true;
    fora.push(`${e.frota} (${motivo(status[0])})`);
    return false;
  }).map((e) => ({
    id: crypto.randomUUID(), categoria: texto(e.categoria), subTipo: texto(e.sub_tipo), frota: texto(e.frota), tipo: texto(e.tipo),
    nome: texto(e.nome), patrimonio: texto(e.patrimonio), empresa_dona: texto(e.empresa_dona), is_menor: ehEquipamentoMenor(e), fresadora_conica: "",
    caminhao: texto(e.caminhao_frota),
  }));

  const efetivo = anterior.efetivo.flatMap((e) => {
    const nomes = texto(e.nome).split("|||");
    const matriculas = texto(e.matricula).split("|||");
    const ficam = nomes.map((nome, i) => ({ nome: nome.trim(), matricula: (matriculas[i] || "").trim() })).filter((p) => {
      if (!p.nome) return false;
      const inativo = cadastro.inativos.find((x) =>
        nomes.length === 1 && e.employee_id ? x.id === e.employee_id
          : p.matricula ? chave(x.matricula) === chave(p.matricula) : chave(x.name) === chave(p.nome));
      if (inativo) fora.push(`${p.nome} (${motivo(inativo.status)})`);
      return !inativo;
    });
    // Função lançada sem nome continua; função cujos nomes saíram todos, não.
    if (!ficam.length && nomes.some((n) => n.trim())) return [];
    return [{
      id: crypto.randomUUID(), funcao: texto(e.funcao), nome: ficam.map((p) => p.nome).join("|||"), matricula: ficam.map((p) => p.matricula).join("|||"),
      entrada: "", saida: "", employee_id: ficam.length === 1 && nomes.length === 1 ? e.employee_id || null : null,
    }];
  });

  const porEmpresa = new Map<string, string[]>();
  for (const t of anterior.terceiros) {
    const ativo = cadastro.empresas.some((e) => e.id === t.empresa_id) && cadastro.funcionariosTerceiros.some((f) => f.id === t.funcionario_id);
    if (!ativo) { fora.push(`${t.funcionario_nome || "Terceirizado"} (terceirizado inativo)`); continue; }
    porEmpresa.set(t.empresa_id, [...(porEmpresa.get(t.empresa_id) || []), t.funcionario_id]);
  }
  const terceirizados = [...porEmpresa].map(([empresa_id, funcionario_ids]) => ({ id: crypto.randomUUID(), empresa_id, funcionario_ids }));

  return { equipamentos, efetivo, terceirizados, fora };
}
