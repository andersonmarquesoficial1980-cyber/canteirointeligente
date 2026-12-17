/**
 * Análise do PDF (PontoMais) por DIA × RDO, para o dashboard Conferência de Ponto. Somente leitura.
 *
 * Fonte: valores por dia que o leitor do PDF já extrai (guardados na preparação da importação) + resumo mensal.
 * Regra de equipe igual à do Excel: RDO da data, por matrícula (vincularEquipes). Nenhum total mensal é atribuído
 * inteiro a uma equipe; dia sem equipe confirmada fica fora do ranking com o motivo.
 *
 * Só usa os dias de uma pessoa quando a soma diária confere com o total mensal ORIGINAL do PDF (antes de ajustes);
 * do contrário a pessoa inteira fica fora ("diário não confere"), sem tentar adivinhar.
 */
import {
  indexarRdo, normalizarMatricula, vincularEquipes,
  type EfetivoRef, type EmpregadoRef, type LinhaPonto, type LinhaVinculada, type RankingPeriodo, type RdoRef, type TotalEquipe,
} from "@/lib/pontoExcelConferencia";
import { calcularRanking } from "@/lib/pontoExcelConferencia";
import { analisarEquipesHe, type AnaliseEquipesHe, type ItemAnaliseHe } from "@/lib/heAnaliseEquipes";
import { lideranca as liderancaDoRanking, type Lideranca } from "@/lib/pontoDashboard";

// ─── Entradas (como a função de leitura do servidor devolve) ────────────────

export interface AjusteDiaPdf { data: string; he_dia_antes?: number | null; he_dia_depois?: number | null }
export interface ResumoPdf {
  id: string;
  employee_id: string | null;
  colaborador_nome: string;
  /** Equipe atual no cadastro (só para a "regra atual"); nunca usada na atribuição por dia. */
  equipe_cadastro: string | null;
  funcao_cadastro: string | null;
  matricula_cadastro: string | null;
  he_70_horas: number; he_100_horas: number; total_horas_extras_horas: number;
  credito_horas: number; debito_horas: number; horas_normais: number; adicional_noturno_horas: number;
  /** Valores antes de qualquer ajuste manual (payload.he_manual.initial), quando houver. */
  inicial: { he_70_horas: number; he_100_horas: number } | null;
  ajustes_dia: AjusteDiaPdf[];
}
export interface DiaPdf {
  resumo_id: string;
  matricula_pdf: string | null;
  data: string;
  batidas: Array<string | null>;
  credito_horas: number; debito_horas: number; horas_normais: number;
  he_70_horas: number; he_100_horas: number; adicional_noturno_horas: number;
}

// ─── Saídas ─────────────────────────────────────────────────────────────────

export type MotivoPessoaPdf = "resumo_zerado" | "sem_dias_pdf" | "diario_nao_confere" | "sem_matricula" | "matricula_diverge";
export const MOTIVO_PESSOA_LABEL: Record<MotivoPessoaPdf, string> = {
  resumo_zerado: "Resumo do PDF zerado (estimativa por batidas só na Conferência)",
  sem_dias_pdf: "Sem dias do PDF guardados para esta pessoa",
  diario_nao_confere: "Soma dos dias não confere com o total mensal do PDF",
  sem_matricula: "Sem matrícula no PDF nem no cadastro",
  matricula_diverge: "Matrícula do PDF diferente da do cadastro (possível homônimo ou vínculo por nome)",
};
export const MOTIVO_PESSOA_EXPLICACAO: Record<MotivoPessoaPdf, string> = {
  resumo_zerado: "O PDF não trouxe horas para a pessoa. A tela de Conferência pode estimar pelas batidas; estimativa não entra em totais, ranking nem alertas.",
  sem_dias_pdf: "Não há linhas por dia do job aplicado; sem dia não dá para saber em qual RDO a HE aconteceu.",
  diario_nao_confere: "Pode haver data repetida (ex.: quebra de página) ou dia sem totais lidos. A pessoa inteira fica fora para não distribuir horas por suposição.",
  sem_matricula: "Sem matrícula não há como cruzar com o efetivo do RDO.",
  matricula_diverge: "O vínculo da importação pode ter sido por nome; não se escolhe qual matrícula vale.",
};

export interface PessoaForaPdf {
  resumo_id: string; nome: string; motivo: MotivoPessoaPdf; heTotal: number; detalhe?: string;
}
export interface DiaSemTotais { resumo_id: string; nome: string; matricula: string; data: string }
export interface AjusteEquipe { equipe: string | null; status: string; delta: number; dias: number }
export interface PessoaEquipePdf {
  resumo_id: string; nome: string; matricula: string; equipe: string; dias: number; heTotal: number; hePorDia: number;
}
export interface AnalisePdf {
  competencia: string;
  pessoas: number;
  heTotalPdf: number;
  heAtribuida: number;
  hePendenteDias: number;
  heForaPessoas: number;
  ranking: TotalEquipe[];
  rankingPeriodo: RankingPeriodo;
  lideranca: Lideranca;
  vinculadas: LinhaVinculada[];
  /** Pessoa-dia → resumo (para ligar o detalhe ao ajuste). */
  resumoDaLinha: Map<string, string>;
  pessoasFora: PessoaForaPdf[];
  diasSemTotais: DiaSemTotais[];
  pessoasConferidas: number;
  matriculaDoCadastro: number;
  ajustes: AjusteEquipe[];
  alertasRegraAtual: AnaliseEquipesHe;
  alertasPorDia: AnaliseEquipesHe;
  poucosDias: PessoaEquipePdf[];
  pessoaEquipe: PessoaEquipePdf[];
}

/** Parâmetros propostos (revisáveis) da comparação por dia no RDO. */
export const PDF_TOLERANCIA_HORAS = 0.05;
export const PDF_MIN_DIAS_COMPARACAO = 3;
export const PDF_DIAS_REFERENCIA_MES = 22;

const r2 = (n: number) => Number(n.toFixed(2));
const he = (x: { he_70_horas: number; he_100_horas: number }) => Number(x.he_70_horas || 0) + Number(x.he_100_horas || 0);

/** Linha com batidas e nenhum total: o leitor não achou o bloco de totais (não é "zero horas"). */
export function totaisNaoLidos(d: DiaPdf): boolean {
  const temBatida = d.batidas.some((b) => !!b && b.trim() !== "");
  const totais = [d.credito_horas, d.debito_horas, d.horas_normais, d.he_70_horas, d.he_100_horas, d.adicional_noturno_horas];
  return temBatida && totais.every((v) => !Number(v));
}

const resumoZerado = (r: ResumoPdf) =>
  [r.credito_horas, r.debito_horas, r.horas_normais, r.he_70_horas, r.he_100_horas, r.total_horas_extras_horas].every((v) => !Number(v));

export function analisarPdfPorDia(input: {
  competencia: string; inicio: string; fim: string;
  resumos: ResumoPdf[]; dias: DiaPdf[];
  empregados: EmpregadoRef[]; rdos: RdoRef[]; efetivo: EfetivoRef[];
}): AnalisePdf {
  const { resumos, inicio, fim } = input;
  const diasPorResumo = new Map<string, DiaPdf[]>();
  for (const d of input.dias) {
    const l = diasPorResumo.get(d.resumo_id) || [];
    l.push(d); diasPorResumo.set(d.resumo_id, l);
  }

  const pessoasFora: PessoaForaPdf[] = [];
  const diasSemTotais: DiaSemTotais[] = [];
  const linhas: LinhaPonto[] = [];
  const resumoDaLinha = new Map<string, string>();
  const matriculaPorResumo = new Map<string, string>();
  let matriculaDoCadastro = 0;
  let pessoasConferidas = 0;

  for (const r of resumos) {
    const heAtual = he(r);
    if (resumoZerado(r)) { pessoasFora.push({ resumo_id: r.id, nome: r.colaborador_nome, motivo: "resumo_zerado", heTotal: 0 }); continue; }
    const dias = (diasPorResumo.get(r.id) || []).filter((d) => d.data >= inicio && d.data <= fim);
    if (dias.length === 0) { pessoasFora.push({ resumo_id: r.id, nome: r.colaborador_nome, motivo: "sem_dias_pdf", heTotal: r2(heAtual) }); continue; }

    const matPdf = normalizarMatricula(dias.find((d) => d.matricula_pdf)?.matricula_pdf);
    const matCad = normalizarMatricula(r.matricula_cadastro);
    if (matPdf && matCad && matPdf !== matCad) {
      pessoasFora.push({ resumo_id: r.id, nome: r.colaborador_nome, motivo: "matricula_diverge", heTotal: r2(heAtual), detalhe: `PDF ${matPdf} × cadastro ${matCad}` });
      continue;
    }
    const mat = matPdf || matCad;
    if (!mat) { pessoasFora.push({ resumo_id: r.id, nome: r.colaborador_nome, motivo: "sem_matricula", heTotal: r2(heAtual) }); continue; }

    const base = r.inicial ? he(r.inicial) : heAtual;
    const soma = dias.reduce((s, d) => s + he(d), 0);
    if (Math.abs(soma - base) > PDF_TOLERANCIA_HORAS) {
      pessoasFora.push({ resumo_id: r.id, nome: r.colaborador_nome, motivo: "diario_nao_confere", heTotal: r2(heAtual), detalhe: `dias ${r2(soma)} h × mensal ${r2(base)} h` });
      continue;
    }

    pessoasConferidas += 1;
    if (!matPdf) matriculaDoCadastro += 1;
    matriculaPorResumo.set(r.id, mat);
    for (const d of dias) {
      if (totaisNaoLidos(d)) { diasSemTotais.push({ resumo_id: r.id, nome: r.colaborador_nome, matricula: mat, data: d.data }); continue; }
      resumoDaLinha.set(`${mat}|${d.data}`, r.id);
      linhas.push({
        linha: 0, data: d.data, nome: r.colaborador_nome, cargo: r.funcao_cadastro || "", matricula: mat, matriculaKey: mat,
        batidas: [], batidasTexto: d.batidas, he70: Number(d.he_70_horas || 0), he100: Number(d.he_100_horas || 0),
        noturno: Number(d.adicional_noturno_horas || 0), normais: Number(d.horas_normais || 0), debito: Number(d.debito_horas || 0),
      } as LinhaPonto);
    }
  }

  const idx = indexarRdo(input.empregados, input.rdos, input.efetivo);
  const vinculadas = vincularEquipes(linhas, idx);
  const rankingPeriodo = calcularRanking(vinculadas, inicio, fim);
  const heForaPessoas = r2(pessoasFora.reduce((s, p) => s + p.heTotal, 0));
  // Liderança considera também a HE de pessoas inteiras fora do ranking.
  const vantagem = rankingPeriodo.ranking.length === 0 ? 0
    : rankingPeriodo.ranking.length === 1 ? rankingPeriodo.ranking[0].heTotal : rankingPeriodo.ranking[0].heTotal - rankingPeriodo.ranking[1].heTotal;
  const hePendenteTotal = r2(rankingPeriodo.hePendente + heForaPessoas);
  const rpLideranca: RankingPeriodo = {
    ...rankingPeriodo, hePendente: hePendenteTotal,
    liderConfirmado: rankingPeriodo.ranking.length > 0 && rankingPeriodo.ranking[0].heTotal > 0 && hePendenteTotal < vantagem,
  };

  // Ajustes manuais: diferença do dia, na equipe do RDO daquele dia (só HE total; 70/100 do ajuste é proporcional ao mês).
  const vincPorChave = new Map(vinculadas.map((v) => [`${v.matriculaKey}|${v.data}`, v]));
  const ajustesMap = new Map<string, AjusteEquipe>();
  for (const r of resumos) {
    const mat = matriculaPorResumo.get(r.id);
    for (const a of r.ajustes_dia || []) {
      if (a.data < inicio || a.data > fim) continue;
      const delta = Number(a.he_dia_depois ?? 0) - Number(a.he_dia_antes ?? 0);
      if (!delta) continue;
      const v = mat ? vincPorChave.get(`${mat}|${a.data}`) : undefined;
      const equipe = v && v.status === "ok" ? v.equipe : null;
      const status = !mat ? "pessoa_fora" : !v ? "dia_sem_linha" : v.status;
      const k = `${equipe ?? ""}|${status}`;
      const cur = ajustesMap.get(k) || { equipe, status, delta: 0, dias: 0 };
      cur.delta = r2(cur.delta + delta); cur.dias += 1;
      ajustesMap.set(k, cur);
    }
  }

  // Pessoa × equipe (dias atribuídos) para a comparação por dia.
  const pe = new Map<string, PessoaEquipePdf>();
  for (const v of vinculadas) {
    if (v.status !== "ok" || !v.equipe || v.data < inicio || v.data > fim) continue;
    const rid = resumoDaLinha.get(`${v.matriculaKey}|${v.data}`)!;
    const k = `${rid}|${v.equipe}`;
    const cur = pe.get(k) || { resumo_id: rid, nome: v.nome, matricula: v.matricula, equipe: v.equipe, dias: 0, heTotal: 0, hePorDia: 0 };
    cur.dias += 1; cur.heTotal = r2(cur.heTotal + v.he70 + v.he100);
    pe.set(k, cur);
  }
  const pessoaEquipe = [...pe.values()].map((p) => ({ ...p, hePorDia: r2(p.heTotal / p.dias) }));
  const comparaveis = pessoaEquipe.filter((p) => p.dias >= PDF_MIN_DIAS_COMPARACAO);
  const poucosDias = pessoaEquipe.filter((p) => p.dias < PDF_MIN_DIAS_COMPARACAO);
  const porResumo = new Map(resumos.map((r) => [r.id, r]));
  const itemDia = (p: PessoaEquipePdf): ItemAnaliseHe => {
    const r = porResumo.get(p.resumo_id);
    const saldo = r ? Number(r.credito_horas || 0) - Number(r.debito_horas || 0) : 0;
    return { id: p.resumo_id, equipe_label: p.equipe, colaborador_nome: p.nome, funcao_label: r?.funcao_cadastro || "Sem função", total_horas_extras_horas: p.hePorDia, credito_horas: r?.credito_horas || 0, debito_horas: r?.debito_horas || 0, saldo };
  };
  const alertasPorDia = analisarEquipesHe(comparaveis.map(itemDia), { escalaHoras: 1 / PDF_DIAS_REFERENCIA_MES });

  // Regra atual (equipe do cadastro, total do mês), sem estimativas: mesma função da Conferência.
  const alertasRegraAtual = analisarEquipesHe(resumos.filter((r) => !resumoZerado(r)).map((r) => ({
    id: r.id, equipe_label: (r.equipe_cadastro || "Sem equipe").trim(), colaborador_nome: r.colaborador_nome,
    funcao_label: r.funcao_cadastro || "Sem função", total_horas_extras_horas: Number(r.total_horas_extras_horas || 0),
    credito_horas: Number(r.credito_horas || 0), debito_horas: Number(r.debito_horas || 0),
    saldo: r2(Number(r.credito_horas || 0) - Number(r.debito_horas || 0)),
  })));

  return {
    competencia: input.competencia,
    pessoas: resumos.length,
    heTotalPdf: r2(resumos.reduce((s, r) => s + he(r), 0)),
    heAtribuida: rankingPeriodo.heVinculada,
    hePendenteDias: rankingPeriodo.hePendente,
    heForaPessoas,
    ranking: rankingPeriodo.ranking,
    rankingPeriodo,
    lideranca: liderancaDoRanking(rpLideranca),
    vinculadas,
    resumoDaLinha,
    pessoasFora,
    diasSemTotais,
    pessoasConferidas,
    matriculaDoCadastro,
    ajustes: [...ajustesMap.values()].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
    alertasRegraAtual,
    alertasPorDia,
    poucosDias,
    pessoaEquipe,
  };
}

/** Link para o ajuste individual na tela de Conferência (o ajuste grava dados e continua lá). */
export const linkAjustePdf = (competencia: string, resumoId: string) =>
  `/rh/conferencia-ponto-pdf?${new URLSearchParams({ competencia: competencia.slice(0, 7), ajuste: resumoId, returnTo: "/dashboards/conferencia-ponto" }).toString()}`;
