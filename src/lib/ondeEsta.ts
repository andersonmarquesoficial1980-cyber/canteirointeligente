/** Rastreio "Onde está" dos equipamentos locados: último uso, tempo parado e devolução. Sem I/O. */
import { chaveFrota } from "@/lib/rdoKitCaminhao";

export type EquipamentoLocado = {
  id: string; frota: string | null; tipo?: string | null; nome?: string | null; empresa_proprietaria?: string | null;
  categoria_rdo?: string | null; condicao?: string | null; status?: string | null; data_fim_locacao?: string | null;
};
/** Linha do RPC equipamentos_ultimo_apontamento. */
export type UltimoApontamento = {
  frota: string; diario_data?: string | null; diario_local?: string | null; diario_operador?: string | null;
  rdo_data?: string | null; rdo_obra?: string | null; rdo_encarregado?: string | null; rdo_equipes?: string[] | null;
  patio_ultima_data?: string | null;
};
export type LigacaoCaminhao = { frota: string; caminhao: string; data: string };

export type Situacao = "em_uso" | "parado" | "nunca" | "sem_data" | "uso_apos" | "devolvido";
export type LinhaOndeEsta = {
  id: string; frota: string; tipo: string; empresa: string; pequenoPorte: boolean; devolvido: boolean; dataDevolucao: string | null;
  ultimaData: string | null; dias: number | null; local: string; responsavel: string; equipes: string; caminhao: string; situacao: Situacao;
};

/** Até este número de dias desde o último lançamento o equipamento conta como em uso. */
export const DIAS_EM_USO = 7;
const texto = (v: unknown) => String(v ?? "").trim();

export const hojeSaoPaulo = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
export const dataBR = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
export const estaDevolvido = (status?: string | null) => texto(status).toLowerCase() === "devolvido";

/** Mensagem de erro da data de devolução, ou vazio se serve. */
export function erroDataDevolucao(data: string, hoje: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < "2000-01-01") return "Informe a data em que o equipamento foi devolvido.";
  return data > hoje ? "A data de devolução não pode ser no futuro." : "";
}

/** Último dia que ainda pode ser cobrado: a devolução encerra a contagem dentro do período. */
export const fimDaCobranca = (fim: string, eq: { status?: string | null; data_fim_locacao?: string | null }) =>
  estaDevolvido(eq.status) && eq.data_fim_locacao && eq.data_fim_locacao < fim ? eq.data_fim_locacao : fim;

export function montarOndeEsta(
  equipamentos: EquipamentoLocado[], apontamentos: UltimoApontamento[], ligacoes: LigacaoCaminhao[], hoje: string,
): LinhaOndeEsta[] {
  const porFrota = new Map(apontamentos.map((a) => [chaveFrota(a.frota), a]));
  const caminhoes = new Map(ligacoes.map((l) => [`${chaveFrota(l.frota)}|${l.data}`, l.caminhao]));
  return equipamentos.filter((e) => chaveFrota(e.frota)).map((e): LinhaOndeEsta => {
    const chave = chaveFrota(e.frota);
    const a = porFrota.get(chave);
    // No empate de data vale o RDO de obra, que diz a equipe e o caminhão.
    const usos = [
      { data: a?.rdo_data, local: texto(a?.rdo_obra), responsavel: texto(a?.rdo_encarregado), equipes: (a?.rdo_equipes || []).join(", ") },
      { data: a?.diario_data, local: texto(a?.diario_local), responsavel: texto(a?.diario_operador), equipes: "" },
      { data: a?.patio_ultima_data, local: "Pátio Central", responsavel: "", equipes: "" },
    ].filter((u) => u.data).sort((x, y) => y.data!.localeCompare(x.data!));
    const ultimo = usos[0];
    const ultimaData = ultimo?.data ?? null;
    const dias = ultimaData ? Math.max(0, diasEntre(ultimaData, hoje)) : null;
    const devolvido = estaDevolvido(e.status);
    const dataDevolucao = devolvido ? e.data_fim_locacao || null : null;
    const situacao: Situacao = devolvido
      ? !dataDevolucao ? "sem_data" : ultimaData && ultimaData > dataDevolucao ? "uso_apos" : "devolvido"
      : dias === null ? "nunca" : dias <= DIAS_EM_USO ? "em_uso" : "parado";
    return {
      id: e.id, frota: texto(e.frota), tipo: texto(e.tipo) || texto(e.nome), empresa: texto(e.empresa_proprietaria),
      pequenoPorte: texto(e.categoria_rdo).toUpperCase() === "PEQUENO PORTE", devolvido, dataDevolucao, ultimaData, dias,
      local: ultimo?.local || "", responsavel: ultimo?.responsavel || "", equipes: ultimo?.equipes || "",
      caminhao: ultimaData && ultimaData === a?.rdo_data ? caminhoes.get(`${chave}|${ultimaData}`) || "" : "", situacao,
    };
  }).sort((x, y) => x.empresa.localeCompare(y.empresa, "pt-BR") || x.frota.localeCompare(y.frota, "pt-BR", { numeric: true }));
}
