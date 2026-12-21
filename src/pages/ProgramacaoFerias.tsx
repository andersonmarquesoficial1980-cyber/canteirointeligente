import { useNavState } from "@/hooks/useNavState";
import { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import {
  ArrowLeft, Calendar, Plus, ChevronRight, AlertTriangle,
  CheckCircle, Clock, Users, Search, X, ChevronDown, ChevronUp
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useSmartBack } from "@/hooks/useSmartBack";
import { currentCompanyId, PLATFORM_OWNER_EMAILS } from "@/config/company";
import { assessVacationPlan, activeVacation, summarizeVacation } from "@/lib/vacationPlanning";
import { isPendenciaFerias, periodoSugeridoFerias, type PendenciaFeriasRow } from "@/lib/feriasPendencia";
import { ProgramarFeriasModal } from "@/components/gestaoPessoas/ProgramarFeriasModal";
import { vacationReadiness } from "@/lib/vacationReadiness";
import { ManualVacationHistory, type ManualHistoryPayload } from "@/components/ManualVacationHistory";


interface Employee {
  id: string;
  name: string;
  matricula: string | null;
  role: string;
  data_admissao: string;
  centro_custo?: string;
  status?: string | null;
}

interface VacationPeriod {
  id: string;
  employee_id: string;
  periodo_inicio: string;
  periodo_fim: string;
  dias_direito: number;
  dias_gozados: number;
  dias_coletiva: number;
  status: string;
}

type VacationWorkflowStatus = "programada" | "aguardando_confirmacao" | "confirmada" | "nao_confirmada";

interface VacationRecord {
  id: string;
  employee_id: string;
  vacation_period_id: string | null;
  tipo: "individual" | "coletiva";
  data_inicio: string;
  data_fim: string;
  dias: number;
  observacao?: string;
  workflow_status?: VacationWorkflowStatus;
  reminder_sent_at?: string | null;
  confirmado_em?: string | null;
  confirmado_por_user_id?: string | null;
  confirmacao_observacao?: string | null;
}

interface ManualHistoryRecord {
  id: string;
  employee_id: string;
  data_inicio: string;
  data_fim: string;
  dias: number;
  tipo: "individual" | "coletiva";
  fonte: string;
  periodo_inicio: string | null;
  periodo_fim: string | null;
}

interface EmployeeWithVacation extends Employee {
  periodos: VacationPeriod[];
  records: VacationRecord[];
  manualHistory: ManualHistoryRecord[];
  pendenciaFerias?: PendenciaFeriasRow | null;
}

function fmtDate(d?: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function addYears(dateStr: string, years: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setFullYear(d.getFullYear() + years);
  return d.toISOString().split("T")[0];
}

function diffDays(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);
}

function isDateInRange(ref: string, inicio: string, fim: string) {
  return ref >= inicio && ref <= fim;
}

function employeeOnVacationNow(records: VacationRecord[], refDate: string, employeeStatus?: string | null) {
  return activeVacation(records, refDate, employeeStatus);
}

function statusColor(status: string) {
  if (status === "gozado") return "#22c55e";
  if (status === "parcial") return "#f97316";
  if (status === "vencido") return "#ef4444";
  return "#3b82f6";
}

function statusLabel(status: string) {
  if (status === "gozado") return "Gozado";
  if (status === "parcial") return "Parcial";
  if (status === "vencido") return "Vencido";
  return "Aberto";
}

function workflowColor(status?: VacationWorkflowStatus) {
  if (status === "confirmada") return "#16a34a";
  if (status === "nao_confirmada") return "#b45309";
  if (status === "aguardando_confirmacao") return "#d97706";
  return "#2563eb";
}

function workflowLabel(status?: VacationWorkflowStatus) {
  if (status === "nao_confirmada") return "Cancelada";
  return "Programada";
}

// ─── Calcula períodos aquisitivos dos últimos 24 meses ───────────────────────
function calcPeriodosEsperados(admissao: string): { inicio: string; fim: string }[] {
  const hoje = new Date();
  const periodos: { inicio: string; fim: string }[] = [];
  const adm = new Date(admissao);

  // Primeiro período começa na data de admissão
  let inicio = new Date(adm);
  for (let i = 0; i < 5; i++) {
    const fim = new Date(inicio);
    fim.setFullYear(fim.getFullYear() + 1);
    fim.setDate(fim.getDate() - 1);

    // Só inclui períodos que terminaram há menos de 24 meses
    const mesesAtras = (hoje.getFullYear() - fim.getFullYear()) * 12 + hoje.getMonth() - fim.getMonth();
    if (mesesAtras <= 24 && inicio <= hoje) {
      periodos.push({
        inicio: inicio.toISOString().split("T")[0],
        fim: fim.toISOString().split("T")[0],
      });
    }
    inicio = new Date(fim);
    inicio.setDate(inicio.getDate() + 1);
    if (inicio > hoje) break;
  }
  return periodos;
}

// ─── Card de funcionário ──────────────────────────────────────────────────────
function CardFuncionario({
  emp,
  onRegistrar,
  onRegistrarHistorico,
  onToggle,
  onAbrirFicha,
  onMarcarNaoConfirmada,
  onEditarProgramacao,
  onEncerrarAgora,
  onCancelarPedido,
  expanded,
  canManageWorkflow,
  canManageHistory,
}: {
  emp: EmployeeWithVacation;
  onRegistrar: () => void;
  onRegistrarHistorico: () => void;
  onToggle: () => void;
  onAbrirFicha: () => void;
  onMarcarNaoConfirmada: (recordId: string) => void;
  onEditarProgramacao: (record: VacationRecord) => void;
  onEncerrarAgora: (record: VacationRecord) => void;
  onCancelarPedido: (pendenciaId: string) => void;
  expanded: boolean;
  canManageWorkflow: boolean;
  canManageHistory: boolean;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const periodoAtual = emp.periodos.find(p => p.status !== "gozado") || emp.periodos[0];
  const saldo = periodoAtual ? periodoAtual.dias_direito - periodoAtual.dias_gozados - periodoAtual.dias_coletiva : null;
  const conferencia = vacationReadiness({ admission: emp.data_admissao, periods: emp.periodos, history: emp.manualHistory, records: emp.records });
  const temColetiva = periodoAtual && periodoAtual.dias_coletiva > 0;
  const alerta = saldo !== null && saldo < 0;

  const hoje = new Date().toISOString().split("T")[0];
  const podeGozan = periodoAtual ? periodoAtual.periodo_fim <= hoje : false;
  // Programação ativa = programada/confirmada/aguardando (tudo vale como "Programada") que ainda não terminou.
  const registroAtivo = emp.records.find((r) => {
    const status = r.workflow_status || "programada";
    return status !== "nao_confirmada" && r.data_fim >= hoje;
  });
  const btnSec = { height: 34, borderRadius: 8, background: "white", fontSize: 12, fontWeight: 700, cursor: "pointer" } as const;

  return (
    <div style={{ background: "white", borderRadius: 14, marginBottom: 8, overflow: "hidden", boxShadow: "0 1px 8px rgba(0,0,0,0.06)" }}>
      {/* Linha principal */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", cursor: "pointer" }} onClick={onToggle}>
        <div style={{ width: 40, height: 40, borderRadius: "50%", background: "linear-gradient(135deg,#092239,#006C88)", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontWeight: 900, fontSize: 14, flexShrink: 0 }}>
          {emp.name.charAt(0)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: "#1e293b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emp.name}</p>
          <p style={{ fontSize: 11, color: "#9ca3af" }}>Mat. {emp.matricula ?? "—"} · {emp.role}</p>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <p style={{ fontSize: 11, fontWeight: 700, color: "#92400e" }}>{conferencia.label}</p>
        </div>
        {expanded ? <ChevronUp size={16} color="#9ca3af" /> : <ChevronDown size={16} color="#9ca3af" />}
      </div>

      {/* Detalhes expandidos */}
      {expanded && (
        <div style={{ borderTop: "1px solid #f1f5f9", padding: "12px 14px 14px" }}>
          <div style={{ background: "#fffbeb", padding: "10px 12px", borderRadius: 10, marginBottom: 12, fontSize: 12, color: "#92400e" }}>
            <strong>Conferência necessária · Não há saldo homologado no sistema</strong>
            {conferencia.reasons.map(reason => <p key={reason}>• {reason}</p>)}
          </div>
          {periodoAtual && (
            <div style={{ background: "#f8fafc", borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: "#64748b", marginBottom: 6 }}>PERÍODO AQUISITIVO ATUAL</p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 80 }}>
                  <p style={{ fontSize: 10, color: "#9ca3af" }}>Início</p>
                  <p style={{ fontSize: 12, fontWeight: 600 }}>{fmtDate(periodoAtual.periodo_inicio)}</p>
                </div>
                <div style={{ flex: 1, minWidth: 80 }}>
                  <p style={{ fontSize: 10, color: "#9ca3af" }}>Fim</p>
                  <p style={{ fontSize: 12, fontWeight: 600 }}>{fmtDate(periodoAtual.periodo_fim)}</p>
                </div>
                <div style={{ flex: 1, minWidth: 60 }}>
                  <p style={{ fontSize: 10, color: "#9ca3af" }}>Direito</p>
                  <p style={{ fontSize: 12, fontWeight: 600 }}>{periodoAtual.dias_direito}d</p>
                </div>
                <div style={{ flex: 1, minWidth: 60 }}>
                  <p style={{ fontSize: 10, color: "#9ca3af" }}>Gozados</p>
                  <p style={{ fontSize: 12, fontWeight: 600, color: "#22c55e" }}>{periodoAtual.dias_gozados}d</p>
                </div>
                {temColetiva && (
                  <div style={{ flex: 1, minWidth: 60 }}>
                    <p style={{ fontSize: 10, color: "#9ca3af" }}>Coletiva</p>
                    <p style={{ fontSize: 12, fontWeight: 600, color: "#f97316" }}>{periodoAtual.dias_coletiva}d</p>
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 60 }}>
                  <p style={{ fontSize: 10, color: "#9ca3af" }}>Contador legado (não homologado)</p>
                                      <p style={{ fontSize: 12, fontWeight: 700, color: alerta ? "#ef4444" : "#0055AA" }}>{saldo}d</p>
                </div>
              </div>
              <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 20, background: statusColor(periodoAtual.status) + "20", color: statusColor(periodoAtual.status), fontWeight: 700 }}>
                  {statusLabel(periodoAtual.status)}
                </span>
                {podeGozan && periodoAtual.status !== "gozado" && (
                  <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 20, background: "#fef3c7", color: "#92400e", fontWeight: 700 }}>
                    ⚠️ Aquisição encerrada — RH deve conferir saldo
                  </span>
                )}
              </div>
            </div>
          )}

          {registroAtivo && (
            <div style={{ background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
              <p style={{ fontSize: 11, fontWeight: 800, color: "#166534", marginBottom: 4 }}>🏖️ Férias programadas</p>
              <p style={{ fontSize: 12, color: "#14532d", marginBottom: canManageWorkflow ? 8 : 0 }}>
                {fmtDate(registroAtivo.data_inicio)} → {fmtDate(registroAtivo.data_fim)} · {registroAtivo.dias}d
              </p>
              {canManageWorkflow && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button onClick={() => onEditarProgramacao(registroAtivo)} style={{ ...btnSec, border: "1px solid #86efac", color: "#166534" }}>
                    ✏️ Editar datas
                  </button>
                  <button onClick={() => onMarcarNaoConfirmada(registroAtivo.id)} style={{ ...btnSec, border: "1px solid #fdba74", color: "#9a3412" }}>
                    ❌ Cancelar programação
                  </button>
                </div>
              )}
            </div>
          )}

          {emp.manualHistory.length > 0 && (
            <div style={{ marginBottom: 12, padding: 10, borderRadius: 10, background: "#f0f9ff" }}>
              <p style={{ fontSize: 11, fontWeight: 800, color: "#075985", marginBottom: 6 }}>FÉRIAS JÁ GOZADAS · HISTÓRICO INFORMADO PELO RH</p>
              <p style={{ fontSize: 11, color: "#475569", marginBottom: 6 }}>Registros históricos não homologam o saldo automaticamente.</p>
              {emp.manualHistory.map((h) => (
                <p key={h.id} style={{ fontSize: 12, marginBottom: 6 }}>
                  {fmtDate(h.data_inicio)} → {fmtDate(h.data_fim)} · {h.dias} dias · {h.tipo === "coletiva" ? "Coletiva" : "Individual"} · Fonte: {h.fonte}
                  <span style={{ color: "#64748b" }}> · {h.periodo_inicio ? `Aquisitivo ${fmtDate(h.periodo_inicio)}–${fmtDate(h.periodo_fim)}` : "Período aquisitivo a conferir"}</span>
                </p>
              ))}
            </div>
          )}

          {emp.pendenciaFerias && (
            <div style={{ background: "#fef9c3", border: "1px solid #fde047", borderRadius: 10, padding: "10px 12px", marginBottom: 12, fontSize: 12, color: "#713f12" }}>
              <strong>📋 Pendência “Dar férias” (WF Programador)</strong>
              <div>Previsto: {fmtDate(emp.pendenciaFerias.data_efetiva)} · {periodoSugeridoFerias(emp.pendenciaFerias).dias} dias{emp.pendenciaFerias.solicitado_por_nome ? ` · por ${emp.pendenciaFerias.solicitado_por_nome}` : ""}</div>
              {emp.pendenciaFerias.justificativa && <div style={{ opacity: 0.8 }}>{emp.pendenciaFerias.justificativa}</div>}
              {canManageWorkflow && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                  <button type="button" onClick={onRegistrar} style={{ ...btnSec, padding: "0 12px", border: "none", background: "#16a34a", color: "white" }}>
                    📅 Programar férias
                  </button>
                  <button type="button" onClick={() => onCancelarPedido(emp.pendenciaFerias!.id)} style={{ ...btnSec, padding: "0 12px", border: "1px solid #fca5a5", color: "#991b1b" }}>
                    Descartar pedido
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Admissão */}
          <p style={{ fontSize: 11, color: "#9ca3af", marginBottom: 12 }}>
            Admissão: {fmtDate(emp.data_admissao)}
          </p>

          {canManageHistory && (
            <button type="button" onClick={onRegistrarHistorico} style={{ width: "100%", height: 40, marginBottom: 8, borderRadius: 10, border: "1px solid #0369a1", background: "#f0f9ff", color: "#075985", fontWeight: 700, fontSize: 12 }}>
              Registrar férias já gozadas
            </button>
          )}
          <div style={{ display: "grid", gridTemplateColumns: emp.pendenciaFerias ? "1fr" : "1fr 1fr", gap: 8 }}>
            <button onClick={onAbrirFicha} style={{
              height: 40, borderRadius: 10, background: "#eef2ff",
              color: "#3730a3", fontWeight: 700, fontSize: 13, border: "1px solid #c7d2fe", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 6
            }}>
              <Users size={15} /> Abrir Ficha
            </button>

            {!emp.pendenciaFerias && (            <button onClick={onRegistrar} style={{
              height: 40, borderRadius: 10, background: "#006C88",
              color: "white", fontWeight: 700, fontSize: 13, border: "none", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 6
            }}>
              <Plus size={15} /> Programar Férias
            </button>)}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function ProgramacaoFerias() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const origem = searchParams.get("origem") || "";
  const goBack = useSmartBack(origem === "gestao-frotas" ? "/gestao-frotas" : "/gestao-pessoas");
  const buscaInicial = searchParams.get("q") || "";
  const focoFuncionarioId = searchParams.get("funcionario_id") || "";
  const filtroParam = searchParams.get("filtro");
  const filtroInicial: "todos" | "pendente" | "vencido" | "coletiva" | "em_ferias" | "a_confirmar" | "sem_periodo" | "dar_ferias" | "programadas" =
    filtroParam === "pendente" || filtroParam === "vencido" || filtroParam === "coletiva" || filtroParam === "em_ferias" || filtroParam === "a_confirmar" || filtroParam === "sem_periodo" || filtroParam === "dar_ferias" || filtroParam === "programadas"
      ? filtroParam
      : "todos";

  const { isAdmin } = useIsAdmin();
  const [employees, setEmployees] = useState<EmployeeWithVacation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useNavState("ProgramacaoFerias.busca", buscaInicial);
  const [expandedId, setExpandedId] = useNavState<string | null>("ProgramacaoFerias.expandedId", null);
  const [modalEmp, setModalEmp] = useState<Employee | null>(null);
  const [editRecord, setEditRecord] = useState<VacationRecord | null>(null);
  const [manualEmp, setManualEmp] = useState<EmployeeWithVacation | null>(null);
  const [manualHistoryError, setManualHistoryError] = useState("");
  const [canManageHistory, setCanManageHistory] = useState(false);
  const [filtro, setFiltro] = useNavState<"todos" | "pendente" | "vencido" | "coletiva" | "em_ferias" | "a_confirmar" | "sem_periodo" | "dar_ferias" | "programadas">("ProgramacaoFerias.filtro", filtroInicial);
  const [focoAplicado, setFocoAplicado] = useNavState("ProgramacaoFerias.focoAplicado", false);
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [naoConfirmarRecordId, setNaoConfirmarRecordId] = useState<string | null>(null);
  const [naoConfirmarMotivo, setNaoConfirmarMotivo] = useState("");
  const [naoConfirmarErro, setNaoConfirmarErro] = useState("");
  const [naoConfirmarSaving, setNaoConfirmarSaving] = useState(false);
  const LIMITE_MOTIVO_NAO_CONFIRMACAO = 300;
  const MIN_MOTIVO_NAO_CONFIRMACAO = 8;
  const MOTIVOS_RAPIDOS_NAO_CONFIRMACAO = [
    "Reagendamento por necessidade operacional",
    "Afastamento médico do colaborador",
    "Solicitação do colaborador para alterar período",
    "Cobertura de equipe insuficiente no período",
  ] as const;

  const load = useCallback(async () => {
    setLoading(true);
    const hoje = new Date().toISOString().split("T")[0];

    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id || "";
    setCurrentUserId(userId);
    if (userId) {
      const { data: rhPerm } = await supabase.from("user_permissions").select("modulo_rh")
        .eq("company_id", currentCompanyId()).eq("user_id", userId).maybeSingle();
      setCanManageHistory(rhPerm?.modulo_rh === true);
    } else setCanManageHistory(false);

    const { data: emps } = await supabase
      .from("employees")
      .select("id,name,matricula,role,data_admissao,centro_custo,status")
      .eq("company_id", currentCompanyId())
      .or("origem.is.null,origem.neq.TERCEIRO")
      .in("status", ["ativo", "ferias"])
      .order("name");

    const { data: periods } = await (supabase as any)
      .from("vacation_periods")
      .select("*")
      .eq("company_id", currentCompanyId())
      .order("periodo_inicio", { ascending: false });

    const { data: records } = await (supabase as any)
      .from("vacation_records")
      .select("*")
      .eq("company_id", currentCompanyId())
      .order("data_inicio", { ascending: false });

    const { data: pendRows } = await (supabase as any).from("rh_pendencias_funcionario")
      .select("id,employee_id,tipo,status,justificativa,data_efetiva,payload,solicitado_por_nome,prioridade,created_at")
      .eq("company_id", currentCompanyId()).eq("tipo", "outros").in("status", ["aberta", "em_analise"]).order("created_at", { ascending: false });
    const pendFerias = new Map<string, PendenciaFeriasRow>();
    for (const r of (pendRows || []) as PendenciaFeriasRow[]) if (isPendenciaFerias(r) && !pendFerias.has(r.employee_id)) pendFerias.set(r.employee_id, r);

    const manualHistory: ManualHistoryRecord[] = [];
    setManualHistoryError("");
    for (let offset = 0; ; offset += 500) {
      const { data: page, error } = await (supabase as any).from("vacation_manual_history")
        .select("id,employee_id,data_inicio,data_fim,dias,tipo,fonte,periodo_inicio,periodo_fim")
        .eq("company_id", currentCompanyId()).order("id").range(offset, offset + 499);
      if (error) { setManualHistoryError(`Histórico manual indisponível: ${error.message}`); break; }
      manualHistory.push(...((page || []) as ManualHistoryRecord[]));
      if (!page || page.length < 500) break;
    }

    if (false && isAdmin && userId) { // lembrete de "confirmação prévia" desativado: programar já vale
      try {
        const limite = new Date(`${hoje}T12:00:00`);
        limite.setDate(limite.getDate() + 3);
        const limiteStr = limite.toISOString().split("T")[0];

        const pendentesLembrete = ((records || []) as VacationRecord[]).filter((r) => {
          const status = r.workflow_status || "programada";
          return (status === "programada" || status === "aguardando_confirmacao")
            && r.data_inicio >= hoje
            && r.data_inicio <= limiteStr
            && !r.reminder_sent_at;
        });

        if (pendentesLembrete.length > 0) {
          const { data: perfisDestinatarios } = await (supabase as any)
            .from("profiles")
            .select("user_id,email,perfil,role")
            .eq("company_id", currentCompanyId())
            .or("perfil.eq.RH,perfil.eq.Gestão de Pessoas,perfil.eq.Administrador,perfil.eq.Gerente,role.eq.admin," + PLATFORM_OWNER_EMAILS.map((e) => `email.eq.${e}`).join(","));

          const destinatarios = Array.from(new Set(
            ((perfisDestinatarios || []) as any[])
              .map((p) => p.user_id)
              .filter((id) => Boolean(id))
          ));

          for (const registro of pendentesLembrete) {
            const funcionario = (emps || []).find((e) => e.id === registro.employee_id);
            const mensagem = `${funcionario?.name || "Funcionário"} — início em ${fmtDate(registro.data_inicio)}. Confirmar período programado.`;

            for (const destino of destinatarios) {
              supabase.functions.invoke("send-push", {
                body: {
                  user_id: destino,
                  title: "📅 Confirmação de férias programadas",
                  body: mensagem,
                  url: `/gestao-pessoas/ferias?filtro=a_confirmar&funcionario_id=${registro.employee_id}`,
                },
              }).catch(() => {});
            }

            await (supabase as any)
              .from("vacation_records")
              .update({
                workflow_status: "aguardando_confirmacao",
                reminder_sent_at: new Date().toISOString(),
              })
              .eq("id", registro.id)
              .eq("company_id", currentCompanyId());
          }
        }
      } catch {
        // notificação é best effort
      }
    }

    const recordsTyped = (records || []) as VacationRecord[];

    const result: EmployeeWithVacation[] = (emps || []).map((e) => {
      return {
        ...e,
        periodos: ((periods || []) as VacationPeriod[]).filter((p) => p.employee_id === e.id),
        records: recordsTyped.filter((r) => r.employee_id === e.id),
        manualHistory: manualHistory.filter((r) => r.employee_id === e.id),
        pendenciaFerias: pendFerias.get(e.id) ?? null,
      };
    });

    setEmployees(result);
    setLoading(false);
  }, [isAdmin]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (loading || focoAplicado || !focoFuncionarioId) return;
    const alvo = employees.find(e => e.id === focoFuncionarioId);
    if (!alvo) {
      setFocoAplicado(true);
      return;
    }

    setExpandedId(alvo.id);
    if (!buscaInicial) {
      setBusca(alvo.matricula?.trim() || alvo.name);
    }
    setFocoAplicado(true);
  }, [loading, focoAplicado, focoFuncionarioId, employees, buscaInicial]);

  const salvarHistoricoManual = async (emp: EmployeeWithVacation, entry: ManualHistoryPayload) => {
    const { data: id, error } = await (supabase as any).rpc("rh_ferias_registrar_gozo_passado", {
      p_company_id: currentCompanyId(), p_employee_id: emp.id,
      p_inicio: entry.start, p_fim: entry.end, p_tipo: entry.kind,
      p_fonte: entry.source, p_observacao: entry.note || null,
      p_periodo_inicio: entry.acquisitionStart, p_periodo_fim: entry.acquisitionEnd,
    });
    if (error) throw error;
    if (!id) throw new Error("O RH não recebeu o identificador do histórico. Confira antes de tentar novamente.");
    const { data: saved, error: readError } = await (supabase as any).from("vacation_manual_history")
      .select("id,employee_id,data_inicio,data_fim").eq("id", id).eq("company_id", currentCompanyId()).single();
    if (readError || saved?.employee_id !== emp.id || saved?.data_inicio !== entry.start || saved?.data_fim !== entry.end) {
      throw new Error("Registro gravado, mas não foi possível confirmar a leitura. Não envie novamente antes de conferir o histórico.");
    }
    await load();
  };

  const abrirFichaFuncionario = (emp: EmployeeWithVacation) => {
    const retParams = new URLSearchParams();
    if (origem) retParams.set("origem", origem);
    if (busca.trim()) retParams.set("q", busca.trim());
    if (filtro !== "todos") retParams.set("filtro", filtro);
    retParams.set("funcionario_id", emp.id);

    const returnTo = `${location.pathname}?${retParams.toString()}`;
    navigate(`/gestao-pessoas/${emp.id}?returnTo=${encodeURIComponent(returnTo)}`);
  };

  const atualizarWorkflowFerias = async (
    recordId: string,
    novoStatus: VacationWorkflowStatus,
    observacao?: string,
  ) => {
    if (!currentUserId) return;

    const payload: Record<string, any> = {
      workflow_status: novoStatus,
      confirmado_em: new Date().toISOString(),
      confirmado_por_user_id: currentUserId,
    };

    if (novoStatus === "nao_confirmada") {
      payload.confirmacao_observacao = (observacao || "").trim();
    }

    if (novoStatus === "confirmada") {
      payload.confirmacao_observacao = "Período confirmado para ocorrer conforme programado.";
    }

    const { data: upd, error } = await (supabase as any)
      .from("vacation_records")
      .update(payload)
      .eq("id", recordId)
      .eq("company_id", currentCompanyId())
      .select("employee_id,data_inicio,data_fim")
      .maybeSingle();
    if (error) throw error;

    if (novoStatus === "nao_confirmada" && upd?.employee_id) {
      // Cancelou férias que já estavam vigentes: se não resta outra programação válida hoje, volta a ATIVO.
      const { data: vig } = await (supabase as any).from("vacation_records").select("id")
        .eq("employee_id", upd.employee_id).eq("company_id", currentCompanyId())
        .in("workflow_status", ["programada", "aguardando_confirmacao", "confirmada"])
        .lte("data_inicio", hoje).gte("data_fim", hoje).limit(1);
      if (!vig || vig.length === 0) {
        await (supabase as any).from("employees").update({ status: "ativo" })
          .eq("id", upd.employee_id).eq("company_id", currentCompanyId()).eq("status", "ferias");
      }
      await (supabase as any).from("employee_historico").insert({
        employee_id: upd.employee_id, company_id: currentCompanyId(), tipo: "ferias",
        descricao: `Programação de férias cancelada (${fmtDate(upd.data_inicio)} → ${fmtDate(upd.data_fim)}): ${payload.confirmacao_observacao}`,
        data: new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10),
      });
    }

    load();
  };

  const cancelarPedidoDarFerias = async (pendenciaId: string) => {
    const motivo = (window.prompt("Motivo do cancelamento do pedido \"Dar férias\" (mín. 8 caracteres):") || "").trim();
    if (!motivo) return;
    if (motivo.length < 8) { alert("Informe um motivo com pelo menos 8 caracteres."); return; }
    const { data: au } = await supabase.auth.getUser();
    const { error } = await (supabase as any).from("rh_pendencias_funcionario").update({
      status: "cancelada", resolved_at: new Date().toISOString(), resolved_by: au?.user?.id || null,
      parecer_gp: `Pedido de férias cancelado: ${motivo}`,
    }).eq("id", pendenciaId).eq("company_id", currentCompanyId());
    if (error) { alert(`Não foi possível cancelar o pedido: ${error.message}`); return; }
    load();
  };

  const abrirModalNaoConfirmada = (recordId: string) => {
    setNaoConfirmarRecordId(recordId);
    setNaoConfirmarMotivo("");
    setNaoConfirmarErro("");
  };

  const fecharModalNaoConfirmada = () => {
    if (naoConfirmarSaving) return;
    setNaoConfirmarRecordId(null);
    setNaoConfirmarMotivo("");
    setNaoConfirmarErro("");
  };

  const aplicarMotivoRapidoNaoConfirmacao = (motivoRapido: string) => {
    const textoAtual = naoConfirmarMotivo.trim();
    const novoTexto = textoAtual
      ? `${textoAtual}. ${motivoRapido}`
      : motivoRapido;

    setNaoConfirmarMotivo(novoTexto.slice(0, LIMITE_MOTIVO_NAO_CONFIRMACAO));
    if (naoConfirmarErro) setNaoConfirmarErro("");
  };

  const confirmarNaoOcorrera = async () => {
    if (!naoConfirmarRecordId || naoConfirmarSaving) return;

    const motivo = naoConfirmarMotivo.trim();
    if (motivo.length < MIN_MOTIVO_NAO_CONFIRMACAO) {
      setNaoConfirmarErro(`Informe um motivo com pelo menos ${MIN_MOTIVO_NAO_CONFIRMACAO} caracteres.`);
      return;
    }

    setNaoConfirmarSaving(true);
    setNaoConfirmarErro("");
    try {
      await atualizarWorkflowFerias(naoConfirmarRecordId, "nao_confirmada", motivo);
      setNaoConfirmarRecordId(null);
      setNaoConfirmarMotivo("");
      setNaoConfirmarErro("");
    } catch (e: any) {
      setNaoConfirmarErro(e?.message || "Erro ao salvar confirmação.");
    } finally {
      setNaoConfirmarSaving(false);
    }
  };

  // Filtros
  const hoje = new Date().toISOString().split("T")[0];
  async function encerrarFeriasAgora(emp: EmployeeWithVacation, r: VacationRecord) {
    if (!window.confirm(`Encerrar as férias de ${emp.name}? O período termina ontem e ele volta a ficar ATIVO (aparece nas listas de operadores).`)) return;
    const ontem = new Date(Date.now() - 86400000 - 3 * 3600000).toISOString().slice(0, 10);
    const hojeIso = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    const dataInicio = r.data_inicio > ontem ? ontem : r.data_inicio;
    const dias = Math.max(1, diffDays(dataInicio, ontem) + 1);
    const { error } = await (supabase as any).from("vacation_records")
      .update({ data_inicio: dataInicio, data_fim: ontem, dias, observacao: `Encerrado antes do previsto (retorno em ${fmtDate(hojeIso)}); previsto até ${fmtDate(r.data_fim)}` })
      .eq("id", r.id).eq("company_id", currentCompanyId());
    if (error) { alert(`Não foi possível encerrar: ${error.message}`); return; }
    // O banco ajusta employees.status (trigger). Confere o resultado antes de avisar sucesso.
    const { data: chk } = await (supabase as any).from("employees").select("status").eq("id", emp.id).eq("company_id", currentCompanyId()).maybeSingle();
    if (chk?.status === "ferias") {
      await (supabase as any).from("employees").update({ status: "ativo" }).eq("id", emp.id).eq("company_id", currentCompanyId()).eq("status", "ferias");
    }
    await (supabase as any).from("employee_historico").insert({
      employee_id: emp.id, company_id: currentCompanyId(), tipo: "retorno",
      descricao: `Retorno antecipado de férias: previsto até ${fmtDate(r.data_fim)}, encerrado em ${fmtDate(hojeIso)}`, data: hojeIso,
    });
    load();
  }

  const programadaDe = (e: EmployeeWithVacation) => e.records.find((r) => (r.workflow_status || "programada") !== "nao_confirmada" && r.data_inicio > hoje);
  const filtrados = employees.filter(e => {
    const nome = (e.name ?? "").toLowerCase();
    const matricula = String(e.matricula ?? "");
    const termo = busca.toLowerCase();

    const matchBusca = !busca ||
      nome.includes(termo) ||
      matricula.includes(busca);

    if (!matchBusca) return false;

    const p = e.periodos.find(p => p.status !== "gozado");
    if (filtro === "dar_ferias") return !!e.pendenciaFerias;
    if (filtro === "programadas") return !!programadaDe(e);
    if (filtro === "sem_periodo") return e.periodos.length === 0;
    if (filtro === "pendente") return p && p.periodo_fim <= hoje && p.status !== "gozado";
    if (filtro === "vencido") return p && p.status === "vencido";
    if (filtro === "coletiva") return e.records.some(r => r.tipo === "coletiva");
    if (filtro === "em_ferias") return employeeOnVacationNow(e.records, hoje, e.status);
    if (filtro === "a_confirmar") return e.records.some((r) => {
      const status = r.workflow_status || "programada";
      return (status === "programada" || status === "aguardando_confirmacao") && r.data_inicio >= hoje;
    });
    return true;
  });

  const totalSemPeriodo = employees.filter(e => e.periodos.length === 0).length;
  const totalPendente = employees.filter(e => {
    const p = e.periodos.find(p => p.status !== "gozado");
    return p && p.periodo_fim <= hoje && p.status !== "gozado";
  }).length;

  const listaProgramadas = employees.map((e) => ({ e, r: programadaDe(e) })).filter((x): x is { e: EmployeeWithVacation; r: VacationRecord } => !!x.r)
    .sort((a, b) => a.r.data_inicio.localeCompare(b.r.data_inicio) || a.e.name.localeCompare(b.e.name));
  const textoProgramadas = () => `FÉRIAS PROGRAMADAS (${listaProgramadas.length})\n` + listaProgramadas.map(({ e, r }) =>
    `• ${e.name} (Mat. ${e.matricula ?? "—"} · ${e.role}) — ${fmtDate(r.data_inicio)} a ${fmtDate(r.data_fim)} · ${r.dias}d`).join("\n");
  const [copiouLista, setCopiouLista] = useState(false);
  const totalDarFerias = employees.filter(e => e.pendenciaFerias).length;
  const totalColetiva = employees.filter(e => e.records.some(r => r.tipo === "coletiva")).length;
  const totalEmFerias = employees.filter(e => employeeOnVacationNow(e.records, hoje, e.status)).length;
  const totalAConfirmar = employees.filter((e) => e.records.some((r) => {
    const status = r.workflow_status || "programada";
    return (status === "programada" || status === "aguardando_confirmacao") && r.data_inicio >= hoje;
  })).length;
  const totalStatusFerias = employees.filter(e => (e.status || "").toLowerCase() === "ferias").length;
  const divergenciaStatusVsPeriodo = Math.abs(totalStatusFerias - totalEmFerias);

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-header-gradient text-primary-foreground px-4 py-3 flex items-center gap-3 shadow-md">
        <button
          onClick={goBack}
          className="p-1.5 rounded-lg hover:bg-white/10 transition"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <LogoHomeButton className="h-7 object-contain" />
        <div className="flex-1">
          <span className="block font-display font-bold text-sm">Programação de Férias</span>
          <span className="block text-[10px] text-primary-foreground/70">{employees.length} funcionários</span>
        </div>
      </header>

      {/* Painel resumo */}
      <div style={{ background: "var(--brand-header)", padding: "16px" }}>
        <div style={{ display: "flex", gap: 10, maxWidth: 760, margin: "0 auto" }}>
          {[
            { label: "Total", value: employees.length, cor: "#00C6FF" },
            { label: "Pendentes", value: totalPendente, cor: "#f97316" },
            { label: "Em férias agora", value: totalEmFerias, cor: "#22c55e" },
            { label: "C. Coletiva", value: totalColetiva, cor: "#a855f7" },
          ].map(s => (
            <div key={s.label} style={{ background: "rgba(255,255,255,0.08)", borderRadius: 12, padding: "10px 14px", flex: 1, textAlign: "center" }}>
              <p style={{ fontSize: 22, fontWeight: 900, color: s.cor, fontFamily: "Inter, system-ui, sans-serif" }}>{s.value}</p>
              <p style={{ fontSize: 10, color: "rgba(255,255,255,0.45)", marginTop: 2 }}>{s.label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Filtros */}
      <div className="flex overflow-x-auto border-b border-border bg-background sticky top-[60px] z-20">
        {([
          { id: "todos", label: "Todos" },
          { id: "dar_ferias", label: `📋 Dar férias (${totalDarFerias})` },
          { id: "programadas", label: `🏖️ Programadas (${listaProgramadas.length})` },
          { id: "sem_periodo", label: `🗂️ Sem período (${totalSemPeriodo})` },
          { id: "pendente", label: `⚠️ Pendentes (${totalPendente})` },
          { id: "coletiva", label: `🏢 C. Coletiva (${totalColetiva})` },
          { id: "em_ferias", label: `🏖️ Em férias (${totalEmFerias})` },
        ] as const).map(f => (
          <button key={f.id} onClick={() => setFiltro(f.id)}
            className={`px-4 py-3 text-xs font-medium whitespace-nowrap border-b-2 shrink-0 transition-colors ${filtro === f.id ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}>
            {f.label}
          </button>
        ))}
      </div>

      <div style={{ maxWidth: 760, margin: "0 auto", padding: "16px" }}>
        {manualHistoryError && <p role="alert" style={{ padding: 10, color: "#b91c1c" }}>{manualHistoryError}</p>}
        <p style={{ padding: "10px 12px", marginBottom: 12, borderRadius: 10, background: "#f0f9ff", color: "#075985", fontSize: 12 }}>
          <strong>Conferência do RH:</strong> {totalSemPeriodo} funcionário(s) sem período aquisitivo cadastrado. Admissão, última saída ou contador antigo não comprovam saldo; use a ficha individual antes de confirmar direitos.
        </p>
        {filtro === "programadas" && listaProgramadas.length > 0 && (
          <div style={{ marginBottom: 12, padding: 12, borderRadius: 10, border: "1px solid #86efac", background: "#f0fdf4" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
              <strong style={{ fontSize: 13, color: "#166534", flex: 1 }}>Férias programadas (ainda não começaram) · ordem de início</strong>
              <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(textoProgramadas()); setCopiouLista(true); setTimeout(() => setCopiouLista(false), 2500); } catch { alert("Não foi possível copiar."); } }}
                style={{ height: 34, padding: "0 12px", borderRadius: 8, border: "none", background: "#16a34a", color: "white", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                {copiouLista ? "Lista copiada ✓" : "Copiar lista para o RH"}
              </button>
              <button type="button" onClick={() => window.print()} style={{ height: 34, padding: "0 12px", borderRadius: 8, border: "1px solid #86efac", background: "white", color: "#166534", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Imprimir</button>
            </div>
            {listaProgramadas.map(({ e, r }) => (
              <p key={r.id} style={{ fontSize: 12, color: "#14532d", padding: "3px 0", borderTop: "1px solid #dcfce7" }}>
                <strong>{fmtDate(r.data_inicio)} → {fmtDate(r.data_fim)}</strong> · {r.dias}d · {e.name} <span style={{ color: "#4b5563" }}>(Mat. {e.matricula ?? "—"} · {e.role})</span>
              </p>
            ))}
          </div>
        )}
        {totalDarFerias > 0 && (
          <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 10, border: "1px solid #fde047", background: "#fefce8", color: "#713f12", fontSize: 12, fontWeight: 700, cursor: "pointer" }} onClick={() => setFiltro("dar_ferias")}>
            📋 {totalDarFerias} pedido(s) “Dar férias” do WF Programador aguardando programação. Toque para ver.
          </div>
        )}

        {divergenciaStatusVsPeriodo > 0 && (
          <div style={{
            marginBottom: 12,
            padding: "10px 12px",
            borderRadius: 10,
            border: "1px solid #fde68a",
            background: "#fffbeb",
            color: "#92400e",
            fontSize: 12,
            fontWeight: 600,
          }}>
            ⚠️ Há {divergenciaStatusVsPeriodo} divergência(s) entre status e período vigente. O filtro “Em férias” usa período vigente.
          </div>
        )}

        {/* Busca */}
        <div style={{ position: "relative", marginBottom: 14 }}>
          <Search style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", width: 15, height: 15, color: "#9ca3af" }} />
          <input
            placeholder="Buscar por nome ou matrícula..."
            value={busca}
            onChange={e => setBusca(e.target.value)}
            style={{ width: "100%", paddingLeft: 36, height: 40, borderRadius: 12, border: "1.5px solid #e5e7eb", fontSize: 13, outline: "none", background: "white", boxSizing: "border-box" }}
          />
        </div>

        {loading ? (
          <p style={{ textAlign: "center", color: "#9ca3af", padding: "64px 0" }}>Carregando...</p>
        ) : filtrados.length === 0 ? (
          <p style={{ textAlign: "center", color: "#9ca3af", padding: "40px 0" }}>Nenhum resultado.</p>
        ) : (
          filtrados.map(emp => (
            <CardFuncionario
              key={emp.id}
              emp={emp}
              expanded={expandedId === emp.id}
              onToggle={() => setExpandedId(expandedId === emp.id ? null : emp.id)}
              onRegistrar={() => { setEditRecord(null); setModalEmp(emp); setExpandedId(null); }}
              onEditarProgramacao={(r) => { setEditRecord(r); setModalEmp(emp); setExpandedId(null); }}
              onRegistrarHistorico={() => setManualEmp(emp)}
              onAbrirFicha={() => abrirFichaFuncionario(emp)}
              onMarcarNaoConfirmada={(recordId) => abrirModalNaoConfirmada(recordId)}
              onEncerrarAgora={(r) => encerrarFeriasAgora(emp, r)}
              onCancelarPedido={cancelarPedidoDarFerias}
              canManageWorkflow={isAdmin}
              canManageHistory={canManageHistory}
            />
          ))
        )}
      </div>

      {manualEmp && (
        <ManualVacationHistory
          employee={manualEmp}
          today={new Date().toISOString().slice(0, 10)}
          existing={[
            ...manualEmp.manualHistory.map((h) => ({ start: h.data_inicio, end: h.data_fim })),
            ...manualEmp.records.filter((r) => r.workflow_status !== "nao_confirmada").map((r) => ({ start: r.data_inicio, end: r.data_fim })),
          ]}
          onClose={() => setManualEmp(null)}
          onSave={(entry) => salvarHistoricoManual(manualEmp, entry)}
        />
      )}
      {/* Modal */}
      {modalEmp && (
        <ProgramarFeriasModal
          emp={modalEmp}
          periodos={employees.find(e => e.id === modalEmp.id)?.periodos || []}
          records={employees.find(e => e.id === modalEmp.id)?.records || []}
          pendencia={employees.find(e => e.id === modalEmp.id)?.pendenciaFerias ?? null}
          registro={editRecord}
          onClose={() => { setModalEmp(null); setEditRecord(null); }}
          onSaved={() => { setModalEmp(null); setEditRecord(null); load(); }}
        />
      )}

      {naoConfirmarRecordId && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 110, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div style={{ background: "white", borderRadius: "20px 20px 0 0", width: "100%", maxWidth: 540, padding: "22px 20px 28px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <p style={{ fontFamily: "Inter, system-ui, sans-serif", fontWeight: 800, fontSize: 16, color: "#092239" }}>Não confirmar férias</p>
              <button onClick={fecharModalNaoConfirmada} disabled={naoConfirmarSaving}><X size={20} color="#9ca3af" /></button>
            </div>

            <p style={{ fontSize: 12, color: "#6b7280", marginBottom: 8 }}>
              Informe o motivo. Esse texto ficará no histórico para auditoria do RH.
            </p>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
              {MOTIVOS_RAPIDOS_NAO_CONFIRMACAO.map((motivoRapido) => (
                <button
                  key={motivoRapido}
                  type="button"
                  onClick={() => aplicarMotivoRapidoNaoConfirmacao(motivoRapido)}
                  disabled={naoConfirmarSaving}
                  style={{
                    borderRadius: 999,
                    border: "1px solid hsl(var(--border))",
                    background: "hsl(var(--accent))",
                    color: "hsl(var(--accent-foreground))",
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "6px 10px",
                    cursor: naoConfirmarSaving ? "not-allowed" : "pointer",
                  }}
                >
                  + {motivoRapido}
                </button>
              ))}
            </div>

            <textarea
              value={naoConfirmarMotivo}
              onChange={(e) => {
                const valor = e.target.value.slice(0, LIMITE_MOTIVO_NAO_CONFIRMACAO);
                setNaoConfirmarMotivo(valor);
                if (naoConfirmarErro) setNaoConfirmarErro("");
              }}
              rows={4}
              maxLength={LIMITE_MOTIVO_NAO_CONFIRMACAO}
              placeholder="Ex.: colaborador reagendou para próxima quinzena por necessidade operacional"
              style={{ width: "100%", borderRadius: 10, border: "1.5px solid #e5e7eb", fontSize: 13, padding: "10px 12px", resize: "none", boxSizing: "border-box", marginBottom: 6 }}
            />

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <p style={{ fontSize: 11, color: "#6b7280" }}>
                Mínimo de {MIN_MOTIVO_NAO_CONFIRMACAO} caracteres para confirmar.
              </p>
              <p style={{ fontSize: 11, color: "#9ca3af", fontWeight: 700 }}>
                {naoConfirmarMotivo.trim().length}/{LIMITE_MOTIVO_NAO_CONFIRMACAO}
              </p>
            </div>

            {naoConfirmarErro && <p style={{ color: "#ef4444", fontSize: 12, marginBottom: 10 }}>{naoConfirmarErro}</p>}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button
                onClick={fecharModalNaoConfirmada}
                disabled={naoConfirmarSaving}
                style={{ height: 42, borderRadius: 10, border: "1px solid #d1d5db", background: "white", color: "#374151", fontWeight: 700, fontSize: 13, cursor: naoConfirmarSaving ? "not-allowed" : "pointer" }}
              >
                Cancelar
              </button>
              <button
                onClick={confirmarNaoOcorrera}
                disabled={naoConfirmarSaving || naoConfirmarMotivo.trim().length < MIN_MOTIVO_NAO_CONFIRMACAO}
                style={{
                  height: 42,
                  borderRadius: 10,
                  border: "none",
                  background: naoConfirmarSaving || naoConfirmarMotivo.trim().length < MIN_MOTIVO_NAO_CONFIRMACAO ? "#e5e7eb" : "#b45309",
                  color: "white",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: naoConfirmarSaving || naoConfirmarMotivo.trim().length < MIN_MOTIVO_NAO_CONFIRMACAO ? "not-allowed" : "pointer",
                }}
              >
                {naoConfirmarSaving ? "Salvando..." : "Confirmar não ocorrência"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
