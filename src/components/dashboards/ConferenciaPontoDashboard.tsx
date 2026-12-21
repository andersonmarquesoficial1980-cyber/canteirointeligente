/**
 * WF Dashboards → "Conferência de Ponto" (dashboard próprio, id conferencia_ponto, acesso concedido individualmente).
 *
 * Somente leitura. Usa a mesma apuração da tela Conferência de Ponto (apurarDiasPonto):
 * dias de ponto importados × RDO (matrícula + data) → ranking, pendências de vínculo e avisos de batidas.
 * Importar, resolver conflitos e fechar competência continuam na tela de Conferência (link no rodapé).
 */
import { useNavState } from "@/hooks/useNavState";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, CalendarRange, CheckCircle2, ChevronDown, ChevronRight, Clock, ExternalLink, Info, Lock, Moon, RotateCcw, Search, Trophy,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { apurarDiasPonto } from "@/components/gestaoPessoas/HistoricoPontoExcel";
import type { EstadoConferenciaExcel } from "@/components/gestaoPessoas/ConferenciaPontoExcel";
import type { ClienteLeitura } from "@/lib/pontoExcelConferencia";
import { PONTO_EXCEL_HISTORICO_HABILITADO } from "@/lib/pontoExcelHistorico";
import {
  FONTE_PONTO_PADRAO, SemAcessoPonto, carregarDiasRpc, carregarDiasTabelas, carregarImportacaoRpc,
  type ClienteRpcPaginado, type FontePonto,
} from "@/lib/pontoDashboardFonte";
import {
  ISO_RE, PRESET_LABEL, br, brCurto, datasDoPeriodo, filtrarDetalhes, hm, montarPainelPonto, periodoDoPreset, podeVerHistoricoPonto,
  type LinhaDetalhe, type PainelPonto, type PresetPeriodo,
} from "@/lib/pontoDashboard";
import { ALERTA_LABEL, type StatusVinculo } from "@/lib/pontoExcelConferencia";
import { periodoCompetencia } from "@/lib/bancoHorasPainel";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { usePermissions } from "@/hooks/usePermissions";
import { PdfCompetenciaPonto } from "@/components/dashboards/PdfCompetenciaPonto";
import { PONTO_DASHBOARD_PDF_VISIVEL } from "@/lib/pontoPdfFonte";

// ─── Fontes de atualização (somente leitura) ────────────────────────────────

interface ConsultaMeta {
  select(c: string): ConsultaMeta;
  eq(c: string, v: string): ConsultaMeta;
  gte(c: string, v: string): ConsultaMeta;
  lte(c: string, v: string): ConsultaMeta;
  in(c: string, v: string[]): ConsultaMeta;
  order(c: string, o?: { ascending?: boolean }): ConsultaMeta;
  range(de: number, ate: number): PromiseLike<{ data: unknown[] | null; error: unknown }>;
}
/** Cliente só de leitura: tabelas (RLS) e funções de leitura do servidor. O dashboard não grava nada. */
export type ClienteDashboardPonto = ClienteLeitura & ClienteRpcPaginado;

interface ImportacaoExcel { created_at: string; arquivo_nome: string | null; data_min: string | null; data_max: string | null }
interface JobPdf { status: string; competencia: string; created_at: string; applied_at: string | null }
type Meta =
  | { fase: "carregando" }
  | { fase: "pronto"; importacao: ImportacaoExcel | null | "indisponivel"; job: JobPdf | null | "indisponivel" | "separado" };

const JOB_STATUS: Record<string, string> = {
  criado: "criado (sem arquivos)", arquivos_enviados: "arquivos enviados", parseado: "PDF lido",
  precheck_pendente: "pré-check pendente", precheck_ok: "pré-check aprovado", aplicado: "aplicado", cancelado: "cancelado",
};
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function primeiro<T>(q: PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T | null | "indisponivel"> {
  const { data, error } = await q;
  if (error) return "indisponivel";
  return ((data || [])[0] as T) ?? null;
}

function useMetaPonto(sb: ClienteDashboardPonto, companyId: string | null, inicio: string, fim: string, ativo: boolean, versao: number, fonte: FontePonto) {
  const [meta, setMeta] = useState<Meta>({ fase: "carregando" });
  useEffect(() => {
    if (!ativo || !companyId || !ISO_RE.test(inicio) || !ISO_RE.test(fim) || inicio > fim) return;
    let vivo = true;
    setMeta({ fase: "carregando" });
    const competencias = [...new Set(datasDoPeriodo(inicio, fim).map((d) => `${d.slice(0, 7)}-01`))];
    const db = sb as unknown as { from(t: string): ConsultaMeta };
    (async () => {
      const [importacao, job] = await Promise.all([
        // Última importação Excel cujas datas cruzam o período.
        fonte === "rpc"
          ? carregarImportacaoRpc(sb, companyId, inicio, fim).catch(() => "indisponivel" as const)
          : primeiro<ImportacaoExcel>(db.from("ponto_excel_importacoes").select("created_at,arquivo_nome,data_min,data_max")
            .eq("company_id", companyId).lte("data_min", fim).gte("data_max", inicio).order("created_at", { ascending: false }).range(0, 0)),
        fonte === "rpc" ? "separado" as const : primeiro<JobPdf>(db.from("ponto_he_import_jobs").select("status,competencia,created_at,applied_at")
          .eq("company_id", companyId).in("competencia", competencias).order("created_at", { ascending: false }).range(0, 0)),
      ]).catch(() => ["indisponivel", "indisponivel"] as const);
      if (vivo) setMeta({ fase: "pronto", importacao, job });
    })();
    return () => { vivo = false; };
  }, [sb, companyId, inicio, fim, ativo, versao, fonte]);
  return meta;
}

type EstadoDados = EstadoConferenciaExcel | { fase: "sem_acesso" };

/** Dias salvos pela fonte escolhida + a mesma apuração da Conferência. Falha ou recusa nunca vira zero. */
function useDadosPonto(sb: ClienteDashboardPonto, companyId: string | null, inicio: string, fim: string, ativo: boolean, versao: number, fonte: FontePonto) {
  const [estado, setEstado] = useState<EstadoDados>({ fase: "vazio" });
  const [pendentes, setPendentes] = useState(0);
  useEffect(() => {
    if (!ativo || !companyId) return;
    let vivo = true;
    setEstado({ fase: "carregando", arquivo: "Dias importados (histórico)" });
    (async () => {
      try {
        const d = fonte === "rpc" ? await carregarDiasRpc(sb, companyId, inicio, fim) : await carregarDiasTabelas(sb, companyId, inicio, fim);
        const pronto = await apurarDiasPonto(sb, companyId, inicio, fim, d.dias, d.pendentes);
        if (vivo) { setPendentes(d.pendentes.size); setEstado(pronto); }
      } catch (e) {
        if (!vivo) return;
        if (e instanceof SemAcessoPonto) setEstado({ fase: "sem_acesso" });
        else setEstado({ fase: "erro", arquivo: "Histórico", mensagem: e instanceof Error ? e.message : "Falha ao consultar o histórico." });
      }
    })();
    return () => { vivo = false; };
  }, [sb, companyId, inicio, fim, ativo, versao, fonte]);
  return { estado, pendentes };
}

// ─── Componente principal ───────────────────────────────────────────────────

export interface ConferenciaPontoDashboardProps {
  sb: ClienteDashboardPonto;
  companyId: string | null;
  /** null = perfil ainda carregando. */
  acesso: { role: string | null; perfil: string | null } | null;
  hoje?: Date;
  historicoHabilitado?: boolean;
  /** "tabelas" = RLS atual (só perfis de RH); "rpc" = servidor decide, incluindo concessão individual do dashboard. */
  fonte?: FontePonto;
  /** Por que não há empresa/perfil utilizável (cada caso com mensagem própria; nunca vira "zero"). */
  problemaPerfil?: ProblemaPerfil | null;
  /** Bloco do PDF (testes): fonte do servidor ligada? e leitor injetável. */
  acessoRh?: boolean;
  pdfRpcHabilitado?: boolean;
  /** false = publicação só Excel: o bloco do PDF não é montado (nenhuma leitura de PDF). */
  pdfVisivel?: boolean;
  carregarPdf?: React.ComponentProps<typeof PdfCompetenciaPonto>["carregar"];
}

export type ProblemaPerfil =
  | { tipo: "sem_sessao" }
  | { tipo: "erro_perfil"; mensagem: string }
  | { tipo: "sem_perfil" }
  | { tipo: "superadmin_sem_empresa" }
  | { tipo: "sem_empresa" };

export function ConferenciaPontoDashboard({ sb, companyId, acesso, hoje, historicoHabilitado = PONTO_EXCEL_HISTORICO_HABILITADO, fonte = FONTE_PONTO_PADRAO, problemaPerfil = null, acessoRh = false, pdfRpcHabilitado, carregarPdf, pdfVisivel = PONTO_DASHBOARD_PDF_VISIVEL }: ConferenciaPontoDashboardProps) {
  const [params, setParams] = useSearchParams();
  const padrao = useMemo(() => periodoDoPreset("semana_anterior", hoje ?? new Date()), [hoje]);
  const inicio = ISO_RE.test(params.get("inicio") || "") ? params.get("inicio")! : padrao.inicio;
  const fim = ISO_RE.test(params.get("fim") || "") ? params.get("fim")! : padrao.fim;
  const periodoValido = inicio <= fim;

  const setPeriodo = (ini: string, f: string) => {
    const p = new URLSearchParams(params);
    p.set("inicio", ini); p.set("fim", f);
    setParams(p, { replace: true });
  };

  // Com a fonte "rpc" quem decide é o servidor (recusa → sem_acesso); com "tabelas", a regra de RH espelhada no front
  // só evita consultas que o RLS devolveria vazias (o que pareceria zero).
  const podeVer = acesso !== null && !problemaPerfil && (fonte === "rpc" || podeVerHistoricoPonto(acesso.role, acesso.perfil));
  const ativo = historicoHabilitado && podeVer && periodoValido;
  const [versao, setVersao] = useState(0);
  const dados = useDadosPonto(sb, companyId, inicio, fim, ativo, versao, fonte);
  const recusado = dados.estado.fase === "sem_acesso";
  const meta = useMetaPonto(sb, companyId, inicio, fim, ativo && !recusado, versao, fonte);
  const [consultadoEm, setConsultadoEm] = useState<Date | null>(null);
  const hist = useMemo<EstadoConferenciaExcel>(() => (dados.estado.fase === "sem_acesso" ? { fase: "vazio" } : dados.estado), [dados.estado]);

  useEffect(() => { if (dados.estado.fase === "pronto") setConsultadoEm(new Date()); }, [dados.estado]);
  const atualizar = useCallback(() => setVersao((v) => v + 1), []);

  const painel = useMemo<PainelPonto | null>(() => {
    if (hist.fase !== "pronto") return null;
    const e = hist;
    return montarPainelPonto({ inicio, fim, vinculadas: e.vinculadas, alertas: e.leitura.alertas, ranking: e.ranking, efetivoSemChave: e.efetivoSemChave });
  }, [hist, inicio, fim]);

  const mesPdf = periodoCompetencia(params.get("competencia"))?.inicio.slice(0, 7)
    ?? periodoCompetencia(fim.slice(0, 7))?.inicio.slice(0, 7) ?? padrao.fim.slice(0, 7);
  const mostrarRh = acessoRh && podeVer && !!companyId && !recusado;
  const setMesPdf = (m: string) => { const p = new URLSearchParams(params); p.set("competencia", m); setParams(p, { replace: true }); };

  const presetAtivo = (Object.keys(PRESET_LABEL) as PresetPeriodo[])
    .find((p) => { const x = periodoDoPreset(p, hoje ?? new Date()); return x.inicio === inicio && x.fim === fim; });
  const nDias = periodoValido ? Math.round((new Date(`${fim}T12:00:00`).getTime() - new Date(`${inicio}T12:00:00`).getTime()) / 86400000) + 1 : 0;

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 space-y-4" data-testid="dashboard-ponto">
      {/* Período e escopo efetivos */}
      <section aria-labelledby="ponto-periodo" className="bg-card border rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="ponto-periodo" className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1.5">
              <CalendarRange className="w-4 h-4" aria-hidden /> Período e escopo
            </h2>
            <p className="text-lg sm:text-xl font-extrabold leading-tight mt-0.5" data-testid="periodo-efetivo">
              {periodoValido ? <>{br(inicio)} a {br(fim)} <span className="text-sm font-semibold text-muted-foreground">({nDias} dia{nDias === 1 ? "" : "s"}{presetAtivo ? ` · ${PRESET_LABEL[presetAtivo].toLowerCase()}` : ""})</span></> : "Período inválido"}
            </p>
            <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
              <b className="text-foreground">Escopo:</b> todas as matrículas com ponto importado da empresa no período.
              A equipe de cada pessoa-dia vem do RDO daquele dia (matrícula + data); não se usa equipe de outro dia.
            </p>
          </div>
          <button type="button" onClick={atualizar} disabled={!ativo || hist.fase === "carregando"}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50">
            <RotateCcw className={`w-4 h-4 ${hist.fase === "carregando" ? "animate-spin" : ""}`} aria-hidden /> Atualizar
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div role="group" aria-label="Períodos rápidos" className="flex flex-wrap gap-1.5">
            {(Object.keys(PRESET_LABEL) as PresetPeriodo[]).map((p) => (
              <button key={p} type="button" aria-pressed={presetAtivo === p}
                onClick={() => { const x = periodoDoPreset(p, hoje ?? new Date()); setPeriodo(x.inicio, x.fim); }}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${presetAtivo === p ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>
                {PRESET_LABEL[p]}
              </button>
            ))}
          </div>
          <label className="text-xs">
            <span className="block font-semibold text-muted-foreground">Início</span>
            <input type="date" value={inicio} max={fim} onChange={(e) => e.target.value && setPeriodo(e.target.value, fim)} className="h-9 rounded-lg border bg-background px-2 text-sm" />
          </label>
          <label className="text-xs">
            <span className="block font-semibold text-muted-foreground">Fim</span>
            <input type="date" value={fim} min={inicio} onChange={(e) => e.target.value && setPeriodo(inicio, e.target.value)} className="h-9 rounded-lg border bg-background px-2 text-sm" />
          </label>
        </div>
      </section>

      <Corpo
        estadoAcesso={problemaPerfil ? problemaPerfil.tipo : acesso === null ? "carregando" : !companyId ? "sem_empresa" : (!podeVer || recusado) ? "sem_acesso" : !historicoHabilitado ? "desligado" : !periodoValido ? "periodo_invalido" : "ok"}
        hist={hist} painel={painel} meta={meta} consultadoEm={consultadoEm} inicio={inicio} fim={fim}
        conflitosPendentes={dados.pendentes} fonte={fonte} erroPerfil={problemaPerfil?.tipo === "erro_perfil" ? problemaPerfil.mensagem : null}
        pdfVisivel={pdfVisivel}
      />

      {/* PDF mensal: só com perfil e empresa confirmados e acesso não recusado pelo servidor. */}
      {pdfVisivel && acesso && companyId && !problemaPerfil && podeVer && !recusado && (fonte !== "rpc" || hist.fase === "pronto") && (
        <PdfCompetenciaPonto key={companyId + mesPdf + ":" + versao} podeAjustar={mostrarRh && podeVerHistoricoPonto(acesso.role, acesso.perfil)} sb={sb} companyId={companyId} acesso={acesso} mes={mesPdf} onMes={setMesPdf} rpcHabilitado={pdfRpcHabilitado} carregar={carregarPdf} />
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-muted/30 p-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" aria-hidden /> Painel somente leitura: não importa, não altera vínculos nem horas e não fecha competência.</span>
        {mostrarRh && <Link to={`/rh/conferencia-ponto-pdf?returnTo=${encodeURIComponent("/dashboards/conferencia-ponto")}`} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
          Abrir Conferência de Ponto (importar, resolver conflitos, fechar) <ExternalLink className="w-3.5 h-3.5" aria-hidden />
        </Link>}
      </footer>
    </div>
  );
}

// ─── Estados e corpo ────────────────────────────────────────────────────────

type EstadoAcesso = "carregando" | "sem_empresa" | "sem_acesso" | "desligado" | "periodo_invalido" | "ok" | ProblemaPerfil["tipo"];

function Aviso({ tom, titulo, children }: { tom: "info" | "alerta" | "erro"; titulo: string; children?: React.ReactNode }) {
  const cls = tom === "erro" ? "border-red-300 bg-red-50 text-red-900" : tom === "alerta" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-300 bg-slate-50 text-slate-900";
  const Icon = tom === "info" ? Info : AlertTriangle;
  return (
    <div role={tom === "erro" ? "alert" : "status"} className={`rounded-2xl border p-4 text-sm ${cls}`}>
      <p className="font-bold flex items-center gap-2"><Icon className="w-4 h-4 shrink-0" aria-hidden /> {titulo}</p>
      {children && <div className="mt-1 text-xs leading-relaxed">{children}</div>}
    </div>
  );
}

function Corpo({ estadoAcesso, hist, painel, meta, consultadoEm, inicio, fim, conflitosPendentes, fonte, erroPerfil, pdfVisivel }: {
  estadoAcesso: EstadoAcesso;
  hist: EstadoConferenciaExcel;
  painel: PainelPonto | null; meta: Meta; consultadoEm: Date | null; inicio: string; fim: string; conflitosPendentes: number; fonte: FontePonto; erroPerfil?: string | null; pdfVisivel: boolean;
}) {
  if (estadoAcesso === "carregando") return <Aviso tom="info" titulo="Carregando perfil…" />;
  if (estadoAcesso === "sem_sessao") {
    return (
      <Aviso tom="alerta" titulo="Sessão não confirmada neste navegador">
        Não foi possível confirmar o login com o servidor (sessão expirada ou encerrada em outra aba). Saia e entre novamente.
        Nenhum número foi exibido.
      </Aviso>
    );
  }
  if (estadoAcesso === "erro_perfil") {
    return (
      <Aviso tom="erro" titulo="Não foi possível ler o perfil do usuário">
        {erroPerfil ? `${erroPerfil}. ` : ""}Sem o perfil não se sabe a empresa; recarregue a página. Nenhum número foi exibido.
      </Aviso>
    );
  }
  if (estadoAcesso === "sem_perfil") return <Aviso tom="alerta" titulo="Usuário sem perfil cadastrado">Este login não tem perfil no Workflux, então não há empresa para consultar. Peça a um administrador para conferir o cadastro.</Aviso>;
  if (estadoAcesso === "superadmin_sem_empresa") {
    return (
      <Aviso tom="info" titulo="Superadmin sem empresa no perfil">
        O painel mostra o ponto de uma única empresa: a do perfil do usuário logado. Este login é de superadmin e não tem empresa no perfil,
        então não há dados para mostrar. Para conferir uma empresa, entre com um usuário dela (ou use “Acessar como” no painel de administração).
      </Aviso>
    );
  }
  if (estadoAcesso === "sem_empresa") return <Aviso tom="alerta" titulo="Usuário sem empresa vinculada">O perfil deste login não tem empresa, então não há dados de ponto para mostrar. Peça a um administrador para conferir o cadastro.</Aviso>;
  if (estadoAcesso === "sem_acesso") {
    return (
      <Aviso tom="info" titulo="Sem acesso aos dados de ponto">
        {fonte === "rpc"
          ? <>O servidor não liberou os dados de ponto para este usuário. Confira com o administrador se WF Dashboards e Conferência de Ponto estão liberados na sua empresa.</>
          : <>O histórico de ponto só pode ser lido pelos perfis Administrador, Gerente, RH e Gestão de Pessoas.
            A concessão individual deste dashboard ainda não está ativa no servidor.</>}
        {" "}Sem esse acesso o painel não mostra números, para não exibir zeros que não existem.
      </Aviso>
    );
  }
  if (estadoAcesso === "desligado") return <Aviso tom="alerta" titulo="Histórico de ponto não habilitado">A consulta aos dias de ponto importados está desligada neste ambiente.</Aviso>;
  if (estadoAcesso === "periodo_invalido") return <Aviso tom="alerta" titulo="Período inválido">A data de início precisa ser anterior ou igual à data de fim.</Aviso>;
  if (hist.fase === "vazio" || hist.fase === "carregando") return <Aviso tom="info" titulo="Consultando dias de ponto importados e RDOs do período…" />;
  if (hist.fase === "erro") return <Aviso tom="erro" titulo="Não foi possível carregar os dados">{hist.mensagem} Nenhum número foi exibido para não confundir falha com valor zero.</Aviso>;
  if (!painel) return null;

  return (
    <>
      <Atualizacao painel={painel} meta={meta} consultadoEm={consultadoEm} pdfVisivel={pdfVisivel} />
      {painel.linhas === 0 ? (
        <Aviso tom="alerta" titulo="Nenhum dia de ponto importado neste período">
          Não há dados de ponto entre {br(inicio)} e {br(fim)}. Isso é ausência de importação, não HE igual a zero.
          Importe a planilha da semana na tela de Conferência de Ponto.
          {conflitosPendentes > 0 && ` Há ${conflitosPendentes} dia(s) reenviado(s) com valores diferentes aguardando decisão.`}
        </Aviso>
      ) : (
        <>
          <Totais painel={painel} />
          <Lideranca painel={painel} />
          <Ranking painel={painel} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Pendencias painel={painel} />
            <AvisosBatidas painel={painel} />
          </div>
          <Detalhes painel={painel} />
        </>
      )}
    </>
  );
}

// ─── Atualização ────────────────────────────────────────────────────────────

function Atualizacao({ painel, meta, consultadoEm, pdfVisivel }: { painel: PainelPonto; meta: Meta; consultadoEm: Date | null; pdfVisivel: boolean }) {
  const cobertura = painel.datasPeriodo.length;
  const comDados = painel.datasComDados.length;
  return (
    <section aria-labelledby="ponto-atualizacao" className="bg-card border rounded-2xl p-3 sm:p-4">
      <h2 id="ponto-atualizacao" className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1.5"><Clock className="w-4 h-4" aria-hidden /> Atualização dos dados</h2>
      <dl className="mt-2 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Dias do período com ponto importado</dt>
          <dd className={`font-bold ${comDados < cobertura ? "text-amber-700" : "text-green-700"}`} data-testid="cobertura">
            {comDados} de {cobertura}
          </dd>
          {painel.datasSemDados.length > 0 && (
            <dd className="text-xs text-muted-foreground">Sem dados (não é zero): {painel.datasSemDados.map(brCurto).join(", ")}</dd>
          )}
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Última planilha importada que cobre o período</dt>
          <dd className="font-semibold">
            {meta.fase === "carregando" ? "Consultando…"
              : meta.importacao === "indisponivel" ? "Informação não disponível"
                : meta.importacao === null ? "Nenhuma importação cobre estas datas"
                  : <>{dataHora(meta.importacao.created_at)}<span className="block text-xs font-normal text-muted-foreground">Datas do arquivo: {br(meta.importacao.data_min)} a {br(meta.importacao.data_max)}</span></>}
          </dd>
          <dd className="text-xs text-muted-foreground">Consulta feita às {consultadoEm ? consultadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Importação mensal por PDF (fluxo separado)</dt>
          <dd className="font-semibold">
            {meta.fase === "carregando" ? "Consultando…"
              : meta.job === "separado" ? (pdfVisivel ? "Consulte o painel de PDF por competência" : "Fora deste painel: consulte a tela de RH")
              : meta.job === "indisponivel" ? "Informação não disponível"
                : meta.job === null ? "Nenhum job de PDF nesta competência"
                  : <>Job {JOB_STATUS[meta.job.status] ?? meta.job.status}<span className="block text-xs font-normal text-muted-foreground">Criado em {dataHora(meta.job.created_at)}{meta.job.applied_at ? ` · aplicado em ${dataHora(meta.job.applied_at)}` : ""}</span></>}
          </dd>
          <dd className="text-xs text-muted-foreground">Os totais deste painel vêm dos dias importados por Excel, não do PDF.</dd>
        </div>
      </dl>
    </section>
  );
}

// ─── Totais ─────────────────────────────────────────────────────────────────

function Cartao({ titulo, valor, sub, tom, testId }: { titulo: string; valor: string; sub?: string; tom?: "ok" | "alerta"; testId?: string }) {
  const cor = tom === "alerta" ? "text-amber-700" : tom === "ok" ? "text-green-700" : "text-operational-value";
  return (
    <div className="bg-card border rounded-2xl p-3" data-testid={testId}>
      <p className="text-[11px] text-muted-foreground font-semibold uppercase">{titulo}</p>
      <p className={`text-2xl font-extrabold tabular-nums ${cor}`}>{valor}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Totais({ painel }: { painel: PainelPonto }) {
  return (
    <section aria-labelledby="ponto-totais">
      <h2 id="ponto-totais" className="sr-only">Totais do período</h2>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Cartao testId="kpi-he-total" titulo="HE total" valor={hm(painel.heTotal)} sub={`70%: ${hm(painel.he70)} · 100%: ${hm(painel.he100)}`} />
        <Cartao testId="kpi-he-ranking" titulo="HE no ranking" valor={hm(painel.heVinculada)} sub="equipe definida pelo RDO" tom="ok" />
        <Cartao testId="kpi-he-pendente" titulo="HE fora do ranking" valor={hm(painel.hePendente)} sub={painel.hePendente > 0 ? `${painel.linhasPendentes} pessoa-dia com vínculo pendente` : "nenhuma pendência de vínculo"} tom={painel.hePendente > 0 ? "alerta" : undefined} />
        <Cartao titulo="Adicional noturno" valor={hm(painel.noturno)} />
        <Cartao titulo="Pessoas" valor={String(painel.pessoas)} sub="matrículas com ponto" />
        <Cartao titulo="Pessoa-dia" valor={String(painel.linhas)} sub={`${painel.suspeitas} batida(s) suspeita(s)`} tom={painel.suspeitas > 0 ? "alerta" : undefined} />
      </div>
    </section>
  );
}

// ─── Liderança e ranking ────────────────────────────────────────────────────

function Lideranca({ painel }: { painel: PainelPonto }) {
  const l = painel.lideranca;
  if (l.tipo === "sem_he") return <Aviso tom="info" titulo="Sem horas extras no período">Há dias de ponto importados, mas nenhuma HE lançada (valor zero informado no ponto).</Aviso>;
  if (l.tipo === "sem_ranking") {
    return (
      <Aviso tom="alerta" titulo="Ranking indisponível: nenhuma pessoa-dia com equipe definida pelo RDO">
        {l.hePendente > 0 ? `${hm(l.hePendente)} de HE estão com vínculo pendente (veja os motivos abaixo).` : "Resolva os vínculos para formar o ranking."}
      </Aviso>
    );
  }
  if (l.tipo === "confirmada") {
    return (
      <div role="status" data-testid="lideranca" className="rounded-2xl border border-green-300 bg-green-50 p-4 text-green-900">
        <p className="font-bold flex items-center gap-2"><Trophy className="w-5 h-5" aria-hidden /> Liderança confirmada: {l.lider.equipe} com {hm(l.lider.heTotal)} de HE</p>
        <p className="text-xs mt-1">Vantagem de {hm(l.vantagem)} sobre o 2º lugar{l.hePendente > 0 ? `, maior que os ${hm(l.hePendente)} de HE ainda pendentes` : ""}. As pendências não conseguem mudar o 1º lugar.</p>
      </div>
    );
  }
  return (
    <div role="status" data-testid="lideranca" className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950">
      <p className="font-bold flex items-center gap-2"><AlertTriangle className="w-5 h-5" aria-hidden />
        {l.hePendente > 0
          ? <>Liderança em aberto: {l.lider.equipe} está na frente, mas ainda não é definitiva</>
          : <>Sem liderança definida: empate ou HE zero no 1º lugar</>}
      </p>
      <p className="text-xs mt-1">
        {l.hePendente > 0
          ? <>Há <b>{hm(l.hePendente)}</b> de HE fora do ranking (vínculo pendente), e a vantagem do 1º lugar é de <b>{hm(l.vantagem)}</b>{l.segundo ? ` sobre ${l.segundo.equipe}` : ""}. Se essas horas forem de outra equipe, a liderança pode mudar. Resolva as pendências antes de concluir.</>
          : <>{l.segundo ? `${l.lider.equipe} e ${l.segundo.equipe} têm o mesmo total (${hm(l.lider.heTotal)}).` : `${l.lider.equipe} tem ${hm(l.lider.heTotal)}.`} Não há vencedor definido.</>}
      </p>
    </div>
  );
}

function Ranking({ painel }: { painel: PainelPonto }) {
  if (!painel.ranking.length) return null;
  const max = Math.max(...painel.ranking.map((r) => r.heTotal), 0.0001);
  return (
    <section aria-labelledby="ponto-ranking" className="bg-card border rounded-2xl p-3 sm:p-4">
      <h2 id="ponto-ranking" className="text-xs font-bold uppercase text-muted-foreground">Ranking de horas extras por equipe</h2>
      <p className="text-xs text-muted-foreground">Só entram pessoa-dia com equipe definida por um único RDO válido da data.</p>
      <div className="overflow-x-auto mt-2">
        <table className="w-full text-sm border-collapse">
          <caption className="sr-only">Ranking de HE por equipe no período</caption>
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1.5 pr-2">#</th><th scope="col" className="py-1.5 pr-2">Equipe</th>
              <th scope="col" className="py-1.5 pr-2 w-1/3 hidden sm:table-cell"><span className="sr-only">Proporção</span></th>
              <th scope="col" className="py-1.5 pr-2 text-right">HE total</th><th scope="col" className="py-1.5 pr-2 text-right">HE 70%</th>
              <th scope="col" className="py-1.5 pr-2 text-right">HE 100%</th><th scope="col" className="py-1.5 pr-2 text-right">Ad. noturno</th>
              <th scope="col" className="py-1.5 pr-2 text-right">Pessoas</th><th scope="col" className="py-1.5 text-right">Pessoa-dia</th>
            </tr>
          </thead>
          <tbody>
            {painel.ranking.map((r, i) => (
              <tr key={r.equipe} className={`border-t ${i === 0 ? "font-semibold" : ""}`}>
                <td className="py-1.5 pr-2 tabular-nums">{i + 1}º</td>
                <td className="py-1.5 pr-2">{r.equipe}</td>
                <td className="py-1.5 pr-2 hidden sm:table-cell" aria-hidden>
                  <div className="h-2.5 rounded-full bg-muted"><div className={`h-2.5 rounded-full ${i === 0 ? "bg-operational" : "bg-operational/50"}`} style={{ width: `${(r.heTotal / max) * 100}%` }} /></div>
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{hm(r.heTotal)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{hm(r.he70)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{hm(r.he100)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{hm(r.noturno)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{r.pessoas}</td>
                <td className="py-1.5 text-right tabular-nums">{r.dias}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ─── Pendências de vínculo × avisos de batidas ─────────────────────────────

function Pendencias({ painel }: { painel: PainelPonto }) {
  return (
    <section aria-labelledby="ponto-pendencias" className="bg-card border rounded-2xl p-3 sm:p-4" data-testid="pendencias">
      <h2 id="ponto-pendencias" className="text-xs font-bold uppercase text-muted-foreground">Pendências de vínculo (fora do ranking)</h2>
      <p className="text-xs text-muted-foreground">Pessoa-dia sem uma equipe única definida pelo RDO. As horas não entram em nenhuma equipe.</p>
      {painel.pendencias.length === 0 ? (
        <p className="mt-2 text-sm text-green-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" aria-hidden /> Nenhuma pendência: toda HE do período tem equipe definida.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {painel.pendencias.map((p) => (
            <li key={p.status} className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold">{p.rotulo}</p>
                <p className="text-sm font-bold tabular-nums">{hm(p.heTotal)} <span className="text-xs font-normal text-muted-foreground">de HE</span></p>
              </div>
              <p className="text-xs text-muted-foreground">{p.linhas} pessoa-dia · {p.pessoas} pessoa(s) · 70%: {hm(p.he70)} · 100%: {hm(p.he100)}</p>
              <p className="text-xs mt-1">{p.explicacao}</p>
            </li>
          ))}
        </ul>
      )}
      {painel.efetivoSemChave > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">{painel.efetivoSemChave} pessoa(s) citada(s) no efetivo dos RDOs do período sem matrícula nem funcionário vinculado não puderam ser usadas (não há vínculo por nome).</p>
      )}
    </section>
  );
}

function AvisosBatidas({ painel }: { painel: PainelPonto }) {
  return (
    <section aria-labelledby="ponto-avisos" className="bg-card border rounded-2xl p-3 sm:p-4" data-testid="avisos">
      <h2 id="ponto-avisos" className="text-xs font-bold uppercase text-muted-foreground">Avisos de batidas (não alteram os totais)</h2>
      <p className="text-xs text-muted-foreground">Sinalizações para conferência no ponto. Nada é corrigido automaticamente.</p>
      {painel.avisos.length === 0 ? (
        <p className="mt-2 text-sm text-green-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" aria-hidden /> Nenhum aviso nas batidas do período.</p>
      ) : (
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-sm border-collapse">
            <caption className="sr-only">Avisos de batidas por tipo</caption>
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th scope="col" className="py-1.5 pr-2">Tipo</th><th scope="col" className="py-1.5 pr-2 text-right">Ocorrências</th>
                <th scope="col" className="py-1.5 pr-2 text-right">Pessoas</th><th scope="col" className="py-1.5 text-right">HE nessas linhas</th>
              </tr>
            </thead>
            <tbody>
              {painel.avisos.map((a) => (
                <tr key={a.tipo} className="border-t">
                  <td className="py-1.5 pr-2">
                    <span className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${a.severidade === "suspeita" ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>
                      {a.severidade === "suspeita" ? "Conferir" : "Informativo"}
                    </span>
                    {a.rotulo}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{a.ocorrencias}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{a.pessoas}</td>
                  <td className="py-1.5 text-right tabular-nums">{hm(a.heTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {painel.avisos.some((a) => a.tipo === "VIRADA_DIA") && (
        <p className="mt-2 text-xs text-muted-foreground flex items-start gap-1.5"><Moon className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
          Jornada que atravessa a meia-noite é informativa, não erro. A pessoa-dia usa a data da linha do ponto (início da jornada) para buscar o RDO.</p>
      )}
    </section>
  );
}

// ─── Detalhes por pessoa, matrícula e data ─────────────────────────────────

const LIMITE = 300;
type Filtro = "todas" | "pendentes" | "avisos" | StatusVinculo;

function Detalhes({ painel }: { painel: PainelPonto }) {
  const [busca, setBusca] = useNavState("ConferenciaPontoDashboard.busca", "");
  const [filtro, setFiltro] = useNavState<Filtro>("ConferenciaPontoDashboard.filtro", "todas");
  const [aberta, setAberta] = useState<string | null>(null);
  const linhas = useMemo(() => filtrarDetalhes(painel.detalhes, { busca, filtro }), [painel.detalhes, busca, filtro]);
  const motivos = painel.pendencias.map((p) => p.status);

  return (
    <section aria-labelledby="ponto-detalhes" className="bg-card border rounded-2xl p-3 sm:p-4">
      <h2 id="ponto-detalhes" className="text-xs font-bold uppercase text-muted-foreground">Detalhes por pessoa e dia</h2>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="relative flex-1 min-w-[220px]">
          <span className="sr-only">Buscar por nome, matrícula, equipe ou data</span>
          <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" aria-hidden />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, matrícula, equipe ou data"
            className="w-full h-9 rounded-lg border bg-background pl-8 pr-2 text-sm" />
        </label>
        <label className="text-xs">
          <span className="block font-semibold text-muted-foreground">Mostrar</span>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} className="h-9 rounded-lg border bg-background px-2 text-sm">
            <option value="todas">Todas as pessoa-dia</option>
            <option value="pendentes">Só vínculo pendente</option>
            <option value="avisos">Só com batida para conferir</option>
            {motivos.map((m) => <option key={m} value={m}>Motivo: {painel.pendencias.find((p) => p.status === m)?.rotulo}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-2 text-xs text-operational-neutral" aria-live="polite">
        {linhas.length} de {painel.detalhes.length} pessoa-dia{linhas.length > LIMITE ? ` · mostrando as ${LIMITE} primeiras (refine a busca)` : ""}
      </p>

      <div className="overflow-x-auto mt-1">
        <table className="w-full text-sm border-collapse">
          <caption className="sr-only">Pessoa-dia do período com equipe, motivo e horas</caption>
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1.5 pr-2"><span className="sr-only">Expandir</span></th>
              <th scope="col" className="py-1.5 pr-2">Data</th><th scope="col" className="py-1.5 pr-2">Pessoa</th>
              <th scope="col" className="py-1.5 pr-2">Equipe (RDO do dia)</th><th scope="col" className="py-1.5 pr-2">Situação</th>
              <th scope="col" className="py-1.5 pr-2 text-right">HE</th><th scope="col" className="py-1.5 text-right">Ad. not.</th>
            </tr>
          </thead>
          <tbody>
            {linhas.slice(0, LIMITE).map((l) => (
              <LinhaTabela key={l.chave} l={l} aberta={aberta === l.chave} onToggle={() => setAberta(aberta === l.chave ? null : l.chave)} />
            ))}
          </tbody>
        </table>
        {linhas.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Nenhuma pessoa-dia com esse filtro.</p>}
      </div>
    </section>
  );
}

function LinhaTabela({ l, aberta, onToggle }: { l: LinhaDetalhe; aberta: boolean; onToggle: () => void }) {
  const suspeitas = l.alertas.filter((a) => a.severidade === "suspeita").length;
  const idDet = `det-${l.chave.replace(/[^a-z0-9]/gi, "-")}`;
  return (
    <Fragment>
      <tr className="border-t align-top">
        <td className="py-1.5 pr-1">
          <button type="button" onClick={onToggle} aria-expanded={aberta} aria-controls={idDet}
            aria-label={`${aberta ? "Ocultar" : "Ver"} detalhes de ${l.nome || l.matricula} em ${br(l.data)}`}
            className="p-1 rounded hover:bg-muted">
            {aberta ? <ChevronDown className="w-4 h-4" aria-hidden /> : <ChevronRight className="w-4 h-4" aria-hidden />}
          </button>
        </td>
        <td className="py-1.5 pr-2 whitespace-nowrap tabular-nums">{br(l.data)}{l.viraDia && <Moon className="inline w-3.5 h-3.5 ml-1 text-indigo-600" aria-label="atravessa a meia-noite" />}</td>
        <td className="py-1.5 pr-2"><span className="font-medium">{l.nome || "(sem nome no ponto)"}</span><span className="block text-xs text-muted-foreground">Mat. {l.matricula}</span></td>
        <td className="py-1.5 pr-2">{l.equipe ?? <span className="text-muted-foreground italic">Não definida</span>}</td>
        <td className="py-1.5 pr-2">
          {l.status === "ok"
            ? <span className="text-green-700 text-xs font-semibold">No ranking</span>
            : <span className="text-amber-800 text-xs font-semibold">{l.motivo}</span>}
          {suspeitas > 0 && <span className="block text-xs text-amber-700">{suspeitas} batida(s) para conferir</span>}
        </td>
        <td className="py-1.5 pr-2 text-right tabular-nums">{hm(l.heTotal)}</td>
        <td className="py-1.5 text-right tabular-nums">{hm(l.noturno)}</td>
      </tr>
      {aberta && (
        <tr id={idDet}>
          <td colSpan={7} className="pb-3 pt-1 pl-8 pr-2 bg-muted/30 text-xs">
            <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
              <div><dt className="font-semibold">Evidência do vínculo</dt><dd>{l.evidencia}</dd></div>
              <div><dt className="font-semibold">Equipes citadas nos RDOs da data</dt><dd>{l.equipesCandidatas.length ? l.equipesCandidatas.join(", ") : "Nenhuma informada"}</dd></div>
              <div><dt className="font-semibold">Horas</dt><dd>HE 70%: {hm(l.he70)} · HE 100%: {hm(l.he100)} · Ad. noturno: {hm(l.noturno)}</dd></div>
              <div><dt className="font-semibold">Batidas (como vieram no ponto)</dt><dd className="tabular-nums">{l.batidasTexto.some(Boolean) ? l.batidasTexto.map((b) => b ?? "—").join(" · ") : "Nenhuma batida registrada"}</dd></div>
              {l.cargo && <div><dt className="font-semibold">Cargo no ponto</dt><dd>{l.cargo}</dd></div>}
              <div className="md:col-span-2"><dt className="font-semibold">Avisos de batidas</dt>
                <dd>{l.alertas.length === 0 ? "Nenhum" : (
                  <ul className="list-disc pl-4">{l.alertas.map((a, i) => <li key={i}>{a.severidade === "suspeita" ? "Conferir: " : "Informativo: "}{a.detalhe ? `${a.detalhe} — ` : ""}{labelAlerta(a.tipo)}</li>)}</ul>
                )}</dd>
              </div>
            </dl>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

const labelAlerta = (t: keyof typeof ALERTA_LABEL) => ALERTA_LABEL[t];

// ─── Aba com cliente real e perfil ──────────────────────────────────────────

type Perfil = { role: string | null; perfil: string | null; company_id: string | null };
interface ClienteAuthPerfil {
  auth: {
    getUser(): PromiseLike<{ data: { user: { id: string } | null }; error: { message?: string } | null }>;
    onAuthStateChange(cb: (evento: string) => void): { data: { subscription: { unsubscribe(): void } } };
  };
  from(t: "profiles"): { select(c: string): { eq(c: string, v: string): { maybeSingle(): PromiseLike<{ data: Perfil | null; error: { message?: string } | null }> } } };
}
export type ContextoPerfil =
  | { fase: "carregando" }
  | { fase: "pronto"; companyId: string; acesso: { role: string | null; perfil: string | null } }
  | { fase: "problema"; problema: ProblemaPerfil; acesso: { role: string | null; perfil: string | null } };

/**
 * Perfil do usuário logado (empresa, role, perfil). Falha de sessão ou de leitura NÃO é "sem empresa":
 * cada caso tem estado próprio. Superadmin sem empresa não recebe dados de outra empresa (isolamento mantido).
 * Recarrega quando a sessão muda (login, troca de usuário, renovação do token).
 */
export async function carregarContextoPerfil(cli: ClienteAuthPerfil): Promise<ContextoPerfil> {
  const vazio = { role: null, perfil: null };
  const { data: auth, error: erroAuth } = await cli.auth.getUser();
  const uid = auth?.user?.id;
  if (erroAuth || !uid) return { fase: "problema", problema: { tipo: "sem_sessao" }, acesso: vazio };
  const { data, error } = await cli.from("profiles").select("role, perfil, company_id").eq("user_id", uid).maybeSingle();
  if (error) return { fase: "problema", problema: { tipo: "erro_perfil", mensagem: error.message || "Falha ao consultar o perfil" }, acesso: vazio };
  if (!data) return { fase: "problema", problema: { tipo: "sem_perfil" }, acesso: vazio };
  const acesso = { role: data.role ?? null, perfil: data.perfil ?? null };
  if (!data.company_id) {
    return { fase: "problema", problema: { tipo: data.role === "superadmin" ? "superadmin_sem_empresa" : "sem_empresa" }, acesso };
  }
  return { fase: "pronto", companyId: data.company_id, acesso };
}

export function useContextoPerfil(cli: ClienteAuthPerfil): ContextoPerfil {
  const [ctx, setCtx] = useState<ContextoPerfil>({ fase: "carregando" });
  useEffect(() => {
    let vivo = true;
    let seq = 0;
    const carregar = (saiu = false) => {
      const meu = ++seq;
      setCtx(saiu
        ? { fase: "problema", problema: { tipo: "sem_sessao" }, acesso: { role: null, perfil: null } }
        : { fase: "carregando" });
      if (saiu) return;
      Promise.resolve().then(() => carregarContextoPerfil(cli))
        .then((c) => { if (vivo && meu === seq) setCtx(c); })
        .catch((e) => { if (vivo && meu === seq) setCtx({ fase: "problema", problema: { tipo: "erro_perfil", mensagem: e instanceof Error ? e.message : "Falha ao consultar o perfil" }, acesso: { role: null, perfil: null } }); });
    };
    carregar();
    const { data } = cli.auth.onAuthStateChange((evento) => {
      if (evento !== "INITIAL_SESSION") carregar(evento === "SIGNED_OUT");
    });
    return () => { vivo = false; data.subscription.unsubscribe(); };
  }, [cli]);
  return ctx;
}

export default function ConferenciaPontoAba() {
  const ctx = useContextoPerfil(supabase as unknown as ClienteAuthPerfil);
  if (ctx.fase === "carregando") return <p role="status">Confirmando sessão…</p>;
  return <PainelDaSessao ctx={ctx} />;
}

// Remontado depois da validação de cada sessão, inclusive em trocas na mesma empresa.
function PainelDaSessao({ ctx }: { ctx: Exclude<ContextoPerfil, { fase: "carregando" }> }) {
  const modulos = useCompanyModules();
  const { permissions, loading } = usePermissions();
  const acessoRh = ctx.fase === "pronto" && !modulos.loading && !loading && (
    (ctx.acesso.role === "superadmin" && modulos.isSuperAdmin) ||
    (!modulos.isSuperAdmin && modulos.hasModule("rh") && !!(permissions?.is_admin || permissions?.modulo_rh))
  );
  return (
    <ConferenciaPontoDashboard
      acessoRh={acessoRh}
      sb={supabase as unknown as ClienteDashboardPonto}
      companyId={ctx.fase === "pronto" ? ctx.companyId : null}
      acesso={ctx.acesso}
      problemaPerfil={ctx.fase === "problema" ? ctx.problema : null}
    />
  );
}
