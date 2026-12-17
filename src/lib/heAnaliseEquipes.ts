/**
 * Análise de H.E. por equipe (regra da tela Conferência de Ponto / PDF): mediana, MAD e dispersão por equipe.
 * Movida de BancoHoras.tsx SEM mudança de regra, para ser usada também no dashboard e testada.
 * O agrupamento usa a equipe que o chamador informar (na Conferência: equipe do cadastro).
 */

export interface AnaliseEquipeAlerta {
  /** Linha do resumo mensal (liga o alerta ao ajuste de H.E.). */
  resumo_id: string;
  equipe: string;
  colaborador: string;
  funcao: string;
  he_total: number;
  credito_horas: number;
  debito_horas: number;
  saldo: number;
  mediana_equipe: number;
  desvio_abs_horas: number;
  score_robusto: number;
  severidade: "CRITICO" | "ALERTA" | "ATENCAO";
  acao_prioritaria: string;
  recomendacao: string;
}

export interface AnaliseEquipeResumo {
  equipe: string;
  colaboradores: number;
  media_he: number;
  mediana_he: number;
  minimo_he: number;
  maximo_he: number;
  amplitude_he: number;
  desvio_padrao_he: number;
  cv_percent: number;
  alertas: number;
  risco_score: number;
  risco_nivel: "BAIXO" | "MEDIO" | "ALTO" | "CRITICO";
}

/** Item analisado: uma linha do resumo mensal (ou um recorte pessoa × equipe), com a equipe já definida. */
export interface ItemAnaliseHe {
  id: string;
  equipe_label: string;
  colaborador_nome: string;
  funcao_label: string;
  total_horas_extras_horas: number;
  credito_horas: number;
  debito_horas: number;
  saldo: number;
}

export interface AnaliseEquipesHe {
  resumoPorEquipe: AnaliseEquipeResumo[];
  alertas: AnaliseEquipeAlerta[];
  totalEquipes: number;
  totalAlertasCriticos: number;
  totalAlertas: number;
  discrepanciaEntreEquipes: number;
}

export function calcMedia(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((acc, n) => acc + n, 0) / nums.length;
}

export function calcMediana(nums: number[]): number {
  if (nums.length === 0) return 0;
  const arr = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 0 ? (arr[mid - 1] + arr[mid]) / 2 : arr[mid];
}

export function calcDesvioPadrao(nums: number[]): number {
  if (nums.length <= 1) return 0;
  const media = calcMedia(nums);
  const variancia = nums.reduce((acc, n) => acc + ((n - media) ** 2), 0) / nums.length;
  return Math.sqrt(variancia);
}

export function sugerirAcaoAlerta(a: {
  severidade: "CRITICO" | "ALERTA" | "ATENCAO";
  saldo: number;
  desvio_abs_horas: number;
}): { acao: string; recomendacao: string } {
  if (a.severidade === "CRITICO") {
    if (a.saldo >= 0) {
      return {
        acao: "Auditar batidas e autorização de H.E.",
        recomendacao: "Comparar histórico diário com escala/equipe e validar se houve evento operacional excepcional.",
      };
    }
    return {
      acao: "Revisar faltas/jornada do período",
      recomendacao: "Conferir ausência, erro de marcação ou alocação indevida na equipe antes de fechar competência.",
    };
  }

  if (a.severidade === "ALERTA") {
    if (a.desvio_abs_horas >= 5) {
      return {
        acao: "Validar coerência com líderes da equipe",
        recomendacao: "Confirmar se a diferença era esperada pela operação (cobertura, apoio, plantão, deslocamento).",
      };
    }
    return {
      acao: "Monitorar próximos fechamentos",
      recomendacao: "Se repetir por 2 competências, abrir revisão de escala e distribuição de carga na equipe.",
    };
  }

  return {
    acao: "Acompanhar tendência",
    recomendacao: "Discrepância leve; manter observação e priorizar casos críticos/alerta nesta rodada.",
  };
}

/**
 * `escalaHoras` muda só a unidade dos limites absolutos (padrão 1 = horas no mês, regra original intacta).
 * Ex.: comparar H.E. por dia → escala 1/22 (limites 8/4/2 h no mês viram ≈0,36/0,18/0,09 h por dia).
 */
export function analisarEquipesHe(itens: ItemAnaliseHe[], opts: { escalaHoras?: number } = {}): AnaliseEquipesHe {
  const e = opts.escalaHoras ?? 1;
    const grupos = new Map<string, ItemAnaliseHe[]>();
    for (const r of itens) {
      const equipe = (r.equipe_label || "Sem equipe").trim();
      if (!grupos.has(equipe)) grupos.set(equipe, []);
      grupos.get(equipe)!.push(r);
    }

    const resumoPorEquipe: AnaliseEquipeResumo[] = [];
    const alertas: AnaliseEquipeAlerta[] = [];

    for (const [equipe, membros] of grupos.entries()) {
      const heVals = membros.map((m) => Number(m.total_horas_extras_horas || 0));
      const media = calcMedia(heVals);
      const mediana = calcMediana(heVals);
      const minimo = Math.min(...heVals);
      const maximo = Math.max(...heVals);
      const amplitude = maximo - minimo;
      const desvio = calcDesvioPadrao(heVals);
      const cvPercent = media > 0 ? Number(((desvio / media) * 100).toFixed(2)) : 0;

      const absDesvios = heVals.map((v) => Math.abs(v - mediana));
      const mad = calcMediana(absDesvios);

      let alertasEquipe = 0;
      let alertasCriticosEquipe = 0;
      for (const m of membros) {
        const he = Number(m.total_horas_extras_horas || 0);
        const desvioAbs = Math.abs(he - mediana);
        const scoreRobusto = mad > 0 ? desvioAbs / (1.4826 * mad) : (desvio > 0 ? desvioAbs / desvio : 0);

        let severidade: AnaliseEquipeAlerta["severidade"] | null = null;
        if (membros.length >= 2 && (desvioAbs >= 8 * e || scoreRobusto >= 3.5)) severidade = "CRITICO";
        else if (membros.length >= 2 && (desvioAbs >= 4 * e || scoreRobusto >= 2.5)) severidade = "ALERTA";
        else if (membros.length >= 3 && (desvioAbs >= 2 * e || scoreRobusto >= 1.8)) severidade = "ATENCAO";

        if (severidade) {
          const acaoSug = sugerirAcaoAlerta({
            severidade,
            saldo: Number(m.saldo || 0),
            desvio_abs_horas: Number((desvioAbs / e).toFixed(2)),
          });

          alertas.push({
            resumo_id: m.id,
            equipe,
            colaborador: m.colaborador_nome,
            funcao: m.funcao_label,
            he_total: he,
            credito_horas: Number(m.credito_horas || 0),
            debito_horas: Number(m.debito_horas || 0),
            saldo: Number(m.saldo || 0),
            mediana_equipe: mediana,
            desvio_abs_horas: Number(desvioAbs.toFixed(2)),
            score_robusto: Number(scoreRobusto.toFixed(2)),
            severidade,
            acao_prioritaria: acaoSug.acao,
            recomendacao: acaoSug.recomendacao,
          });
          alertasEquipe += 1;
          if (severidade === "CRITICO") alertasCriticosEquipe += 1;
        }
      }

      const riscoBruto =
        (cvPercent * 0.9)
        + ((amplitude / e) * 2)
        + ((membros.length > 0 ? alertasEquipe / membros.length : 0) * 40)
        + (alertasCriticosEquipe * 15);
      const riscoScore = Number(Math.max(0, Math.min(100, riscoBruto)).toFixed(1));
      const riscoNivel: AnaliseEquipeResumo["risco_nivel"] = riscoScore >= 75
        ? "CRITICO"
        : riscoScore >= 55
          ? "ALTO"
          : riscoScore >= 35
            ? "MEDIO"
            : "BAIXO";

      resumoPorEquipe.push({
        equipe,
        colaboradores: membros.length,
        media_he: Number(media.toFixed(2)),
        mediana_he: Number(mediana.toFixed(2)),
        minimo_he: Number(minimo.toFixed(2)),
        maximo_he: Number(maximo.toFixed(2)),
        amplitude_he: Number(amplitude.toFixed(2)),
        desvio_padrao_he: Number(desvio.toFixed(2)),
        cv_percent: cvPercent,
        alertas: alertasEquipe,
        risco_score: riscoScore,
        risco_nivel: riscoNivel,
      });
    }

    const severidadePeso = { CRITICO: 3, ALERTA: 2, ATENCAO: 1 } as const;
    alertas.sort((a, b) => {
      const diffSev = severidadePeso[b.severidade] - severidadePeso[a.severidade];
      if (diffSev !== 0) return diffSev;
      return b.desvio_abs_horas - a.desvio_abs_horas;
    });

    resumoPorEquipe.sort((a, b) => b.amplitude_he - a.amplitude_he);

    const medias = resumoPorEquipe.map((r) => r.media_he);
    const discrepanciaEntreEquipes = medias.length >= 2
      ? Number((Math.max(...medias) - Math.min(...medias)).toFixed(2))
      : 0;

    return {
      resumoPorEquipe,
      alertas,
      totalEquipes: resumoPorEquipe.length,
      totalAlertasCriticos: alertas.filter((a) => a.severidade === "CRITICO").length,
      totalAlertas: alertas.length,
      discrepanciaEntreEquipes,
    };
}

/** Pior alerta por resumo (severidade e, no empate, maior desvio). Chave = id do resumo, não o nome. */
export function piorAlertaPorResumo(alertas: AnaliseEquipeAlerta[]): Map<string, AnaliseEquipeAlerta> {
  const peso = (s: AnaliseEquipeAlerta["severidade"]) => (s === "CRITICO" ? 3 : s === "ALERTA" ? 2 : 1);
  const map = new Map<string, AnaliseEquipeAlerta>();
  for (const a of alertas) {
    const atual = map.get(a.resumo_id);
    if (!atual || peso(a.severidade) > peso(atual.severidade) || a.desvio_abs_horas > atual.desvio_abs_horas) map.set(a.resumo_id, a);
  }
  return map;
}
