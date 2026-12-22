import { equipamentoGravavel, equipamentoIncompleto } from "@/lib/rdoEquipamentoLista";

export type ResumoBloco = { texto: string; estado: "ok" | "pendente" | "neutro" };

const cheio = (v: unknown) => String(v ?? "").trim() !== "";
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const ok = (texto: string): ResumoBloco => ({ texto, estado: "ok" });
const pendente = (texto: string): ResumoBloco => ({ texto, estado: "pendente" });
const neutro = (texto: string): ResumoBloco => ({ texto, estado: "neutro" });

/** Linhas de um bloco: ignora as vazias e aponta as que têm campo obrigatório faltando. */
export function resumoLinhas<T extends object>(linhas: T[], opcoes: {
  um: string; varios: string; obrigatorios?: (keyof T)[]; ignorar?: (keyof T)[]; exigido?: boolean; detalhe?: string;
}): ResumoBloco {
  const ignorar = new Set<PropertyKey>(["id", ...(opcoes.ignorar || [])]);
  const usadas = linhas.filter((l) => Object.entries(l).some(([k, v]) => !ignorar.has(k) && typeof v !== "boolean" && cheio(v)));
  if (!usadas.length) return opcoes.exigido ? pendente("A preencher") : neutro("Opcional, nada lançado");
  const texto = [plural(usadas.length, opcoes.um, opcoes.varios), opcoes.detalhe].filter(Boolean).join(" · ");
  const incompletas = usadas.filter((l) => (opcoes.obrigatorios || []).some((k) => !cheio(l[k]))).length;
  return incompletas ? pendente(`${texto} · ${plural(incompletas, "incompleta", "incompletas")}`) : ok(texto);
}

export function resumoEquipamentos(itens: Parameters<typeof equipamentoGravavel>[0][], sem: boolean, tiposPendentes: string[] = []): ResumoBloco {
  if (tiposPendentes.length) return pendente(`Falta conferir: ${tiposPendentes.join(", ")}`);
  if (sem) return ok("Sem equipamentos");
  const total = itens.filter(equipamentoGravavel).length;
  const incompletos = itens.filter(equipamentoIncompleto).length;
  if (incompletos) return pendente(`${plural(total, "equipamento", "equipamentos")} · ${plural(incompletos, "incompleto", "incompletos")}`);
  return total ? ok(plural(total, "equipamento", "equipamentos")) : pendente("A preencher");
}

export function resumoEquipe(linhas: { nome: string; funcao: string }[], sem: boolean): ResumoBloco {
  if (sem) return ok("Sem equipe em campo");
  const pessoas = linhas.reduce((n, l) => n + l.nome.split("|||").filter(cheio).length, 0);
  if (!pessoas) return pendente("A preencher");
  const semNome = linhas.filter((l) => cheio(l.funcao) && !cheio(l.nome)).length;
  return semNome ? pendente(`${plural(pessoas, "pessoa", "pessoas")} · ${plural(semNome, "função sem nome", "funções sem nome")}`)
    : ok(plural(pessoas, "pessoa", "pessoas"));
}

export function resumoTerceirizados(linhas: { empresa_id: string; funcionario_ids: string[] }[], sem: boolean, exigido: boolean): ResumoBloco {
  if (sem) return ok("Sem terceirizados");
  const usadas = linhas.filter((l) => l.empresa_id || l.funcionario_ids.length);
  if (!usadas.length) return exigido ? pendente("A preencher") : neutro("Opcional, nada lançado");
  const pessoas = usadas.reduce((n, l) => n + l.funcionario_ids.length, 0);
  return usadas.some((l) => !l.empresa_id || !l.funcionario_ids.length)
    ? pendente(`${plural(pessoas, "pessoa", "pessoas")} · incompleto`) : ok(plural(pessoas, "pessoa", "pessoas"));
}

export function resumoDados(campos: { nome: string; valor: string; exigido: boolean }[]): ResumoBloco {
  const faltam = campos.filter((c) => c.exigido && !cheio(c.valor)).map((c) => c.nome);
  return faltam.length ? pendente(`Falta: ${faltam.join(", ")}`) : ok("Preenchido");
}

export function resumoDmt(d: { dmt_usina_km: string; dmt_canteiro_km: string }): ResumoBloco {
  const partes = [cheio(d.dmt_usina_km) && `Usina ${d.dmt_usina_km} km`, cheio(d.dmt_canteiro_km) && `Canteiro ${d.dmt_canteiro_km} km`].filter(Boolean);
  return partes.length ? ok(partes.join(" · ")) : neutro("Opcional, nada lançado");
}

export function resumoTexto(valor: string, exigido: boolean): ResumoBloco {
  return cheio(valor) ? ok("Preenchido") : exigido ? pendente("A preencher") : neutro("Opcional, nada lançado");
}

export const resumoDispensado = (texto: string): ResumoBloco => ok(texto);
