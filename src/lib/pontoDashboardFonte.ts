/**
 * Fontes de leitura do dashboard "Conferência de Ponto". Não calcula nada: só entrega os dias salvos
 * (vigentes) e as chaves com conflito pendente para a mesma apuração da tela de Conferência.
 *
 *  - "tabelas": leitura direta (RLS atual: só perfis Administrador, Gerente, RH, Gestão de Pessoas e admin).
 *  - "rpc": funções de leitura do servidor (fn_ponto_dashboard_*), que também liberam quem recebeu o dashboard
 *    "conferencia_ponto" nominalmente. O servidor decide; sem acesso → SemAcessoPonto (nenhum número exibido).
 *
 * As funções "rpc" estão em supabase/migrations/20261217200000_ponto_dashboard_leitura.sql (aplicada em 2026-12-17).
 * A fonte "tabelas" fica como alternativa (testes e reversão: desligar a constante abaixo).
 */
import { carregarHistoricoPeriodo, chaveDia, type DiaSalvo } from "@/lib/pontoExcelHistorico";
import type { ClienteLeitura } from "@/lib/pontoExcelConferencia";

export type FontePonto = "tabelas" | "rpc";
/** Ligado após aplicar a migração. Desligar volta à leitura direta (só perfis de RH). */
export const PONTO_DASHBOARD_RPC_HABILITADO = true;
export const FONTE_PONTO_PADRAO: FontePonto = PONTO_DASHBOARD_RPC_HABILITADO ? "rpc" : "tabelas";

export class SemAcessoPonto extends Error {
  constructor() { super("Sem acesso aos dados de ponto."); this.name = "SemAcessoPonto"; }
}

type ErroPg = { message?: string; code?: string } | null;
export interface ClienteRpcPaginado {
  rpc(fn: string, args: Record<string, unknown>): { range(de: number, ate: number): PromiseLike<{ data: unknown[] | null; error: ErroPg }> };
}

export interface DiasDashboard { dias: DiaSalvo[]; pendentes: Set<string> }
export interface ImportacaoResumo { created_at: string; arquivo_nome: string | null; data_min: string | null; data_max: string | null }

interface LinhaRpc {
  matricula_key: string; matricula: string; data: string; nome: string | null; cargo: string | null; batidas: Array<string | null>;
  he70_min: number; he100_min: number; noturno_min: number; normais_min: number; debito_min: number; conflito_pendente: boolean;
}

const PAGINA = 1000;
const LIMITE_LINHAS = 120000;

function checar(error: ErroPg) {
  if (!error) return;
  if (error.code === "42501") throw new SemAcessoPonto();
  throw new Error(error.message || "Falha ao consultar os dados de ponto.");
}

/** Converte a linha da função do servidor no formato da apuração (id sintético: a função não expõe ids). */
export function linhaRpcParaDia(r: LinhaRpc): DiaSalvo {
  return {
    id: `${r.matricula_key}|${r.data}`, vigente: true,
    matricula_key: r.matricula_key, matricula: r.matricula, data: r.data, nome: r.nome, cargo: r.cargo,
    batidas: r.batidas, he70_min: r.he70_min, he100_min: r.he100_min, noturno_min: r.noturno_min,
    normais_min: r.normais_min, debito_min: r.debito_min,
  };
}

export async function carregarDiasRpc(sb: ClienteRpcPaginado, companyId: string, inicio: string, fim: string): Promise<DiasDashboard> {
  const linhas: LinhaRpc[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await sb.rpc("fn_ponto_dashboard_dias", { p_company_id: companyId, p_inicio: inicio, p_fim: fim }).range(de, de + PAGINA - 1);
    checar(error);
    const pagina = (data || []) as LinhaRpc[];
    linhas.push(...pagina);
    if (pagina.length < PAGINA) break;
    if (linhas.length >= LIMITE_LINHAS) throw new Error("Período com volume acima do limite da tela. Selecione um intervalo menor.");
  }
  return {
    dias: linhas.map(linhaRpcParaDia),
    pendentes: new Set(linhas.filter((l) => l.conflito_pendente).map(chaveDia)),
  };
}

export async function carregarDiasTabelas(sb: ClienteLeitura, companyId: string, inicio: string, fim: string): Promise<DiasDashboard> {
  const h = await carregarHistoricoPeriodo(sb, companyId, inicio, fim);
  return { dias: h.dias, pendentes: new Set(h.conflitos.map(chaveDia)) };
}

export async function carregarImportacaoRpc(sb: ClienteRpcPaginado, companyId: string, inicio: string, fim: string): Promise<ImportacaoResumo | null> {
  const { data, error } = await sb.rpc("fn_ponto_dashboard_importacao", { p_company_id: companyId, p_inicio: inicio, p_fim: fim }).range(0, 0);
  checar(error);
  return ((data || [])[0] as ImportacaoResumo) ?? null;
}
