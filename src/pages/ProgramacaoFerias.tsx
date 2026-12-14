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
  if (status === "confirmada") return "Confirmada";
  if (status === "nao_confirmada") return "Não confirmada";
  if (status === "aguardando_confirmacao") return "Aguardando confirmação";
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

// ─── Modal de Registro de Férias ─────────────────────────────────────────────
function ModalFerias({
  emp,
  periodos,
  records,
  onClose,
  onSaved,
  pendencia,
  confirmarAoSalvar,
}: {
  confirmarAoSalvar?: boolean;
  pendencia?: PendenciaFeriasRow | null;
  emp: Employee;
  periodos: VacationPeriod[];
  records: VacationRecord[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tipo, setTipo] = useState<"individual" | "coletiva">("individual");
  const sugestao = pendencia ? periodoSugeridoFerias(pendencia) : null;
  const [dataInicio, setDataInicio] = useState(sugestao?.inicio || "");
  const [dataFim, setDataFim] = useState(sugestao?.fim || "");
  const [obs, setObs] = useState(pendencia ? `Pendência "Dar férias" do Programador${pendencia.solicitado_por_nome ? ` (solicitada por ${pendencia.solicitado_por_nome})` : ""}` : "");
  const [periodId, setPeriodId] = useState(periodos[0]?.id || "");
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState("");

  const dias = dataInicio && dataFim ? diffDays(dataInicio, dataFim) + 1 : 0;
  const periodoSelecionado = periodos.find((p) => p.id === periodId) || null;
  const diagnostico = dataInicio && dataFim ? assessVacationPlan({
    start: dataInicio, end: dataFim, period: periodoSelecionado,
    records, today: new Date().toISOString().slice(0, 10),
    admission: emp.data_admissao, kind: tipo,
  }) : null;

  async function salvar() {
    if (!dataInicio || !dataFim || dias <= 0) { setErro("Datas inválidas."); return; }
    if (diagnostico?.errors.length) { setErro(diagnostico.errors[0]); return; }
    setSaving(true); setErro("");
    try {
      const hoje = new Date().toISOString().split("T")[0];
      const reminderBase = new Date(`${dataInicio}T12:00:00`);
      reminderBase.setDate(reminderBase.getDate() - 3);
      const reminderDate = reminderBase.toISOString().split("T")[0];

      const record = {
        employee_id: emp.id,
        company_id: currentCompanyId(),
        vacation_period_id: periodId || null,
        tipo,
        data_inicio: dataInicio,
        data_fim: dataFim,
        dias,
        observacao: obs || null,
        registrado_por: "admin",
        workflow_status: confirmarAoSalvar ? "confirmada" : "programada",
        ...(confirmarAoSalvar ? {
          confirmado_em: new Date().toISOString(),
          confirmado_por_user_id: (await supabase.auth.getUser()).data.user?.id || null,
          confirmacao_observacao: "Aprovado a partir do pedido \"Dar férias\" (datas ajustadas).",
        } : {}),
      };
      const { error: errRec } = await supabase.from("vacation_records").insert(record);
      if (errRec) throw errRec;

      // Programação reserva dias na leitura; não contabilizar como férias já gozadas.
      await (supabase as any).from("employee_historico").insert({
        employee_id: emp.id,
        company_id: currentCompanyId(),
        tipo: "ferias",
        descricao: `Férias ${tipo} ${confirmarAoSalvar ? "aprovadas" : "programadas"}: ${fmtDate(dataInicio)} → ${fmtDate(dataFim)} (${dias}d)`,
        data: dataInicio,
      });

      if (pendencia) {
        const { data: au } = await supabase.auth.getUser();
        const { error: errPend } = await (supabase as any).from("rh_pendencias_funcionario").update({
          status: "aprovada", resolved_at: new Date().toISOString(), resolved_by: au?.user?.id || null,
          parecer_gp: `Férias programadas: ${fmtDate(dataInicio)} → ${fmtDate(dataFim)} (${dias}d)`,
        }).eq("id", pendencia.id).eq("company_id", currentCompanyId());
        if (errPend) { setErro(`Férias programadas, mas a pendência não foi baixada: ${errPend.message}`); setSaving(false); return; }
      }
      onSaved();
    } catch (e: any) {
      setErro(e.message || "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 100, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ background: "white", borderRadius: "20px 20px 0 0", width: "100%", maxWidth: 540, padding: "24px 20px 32px", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <p style={{ fontFamily: "Montserrat", fontWeight: 800, fontSize: 16, color: "#0A0F2C" }}>Programar Férias</p>
          <button onClick={onClose}><X size={20} color="#9ca3af" /></button>
        </div>

        <p style={{ fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 16 }}>{emp.name} · Mat. {emp.matricula ?? "—"}</p>

        {/* Tipo */}
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          {(["individual", "coletiva"] as const).map(t => (
            <button key={t} onClick={() => setTipo(t)} style={{
              flex: 1, padding: "10px 0", borderRadius: 10, border: `2px solid ${tipo === t ? "#0055AA" : "#e5e7eb"}`,
              background: tipo === t ? "#e8f0ff" : "white", fontWeight: 700, fontSize: 13,
              color: tipo === t ? "#0055AA" : "#6b7280", cursor: "pointer", textTransform: "capitalize"
            }}>
              {t === "individual" ? "🏖️ Individual" : "🏢 Coletiva"}
            </button>
          ))}
        </div>

        {tipo === "coletiva" && (
          <div style={{ background: "#fef3c7", borderRadius: 10, padding: "10px 14px", marginBottom: 14, fontSize: 12, color: "#92400e" }}>
            Férias coletivas têm regras próprias. O RH deve conferir os dias e o período aquisitivo; este formulário não homologa saldo.
          </div>
        )}

        {/* Período aquisitivo */}
        {periodos.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: "#6b7280", display: "block", marginBottom: 4 }}>PERÍODO AQUISITIVO</label>
            <select value={periodId} onChange={e => setPeriodId(e.target.value)}
              style={{ width: "100%", height: 40, borderRadius: 10, border: "1.5px solid #e5e7eb", fontSize: 13, padding: "0 12px" }}>
              <option value="">— Sem período conferido pelo RH —</option>
              {periodos.map(p => (
                <option key={p.id} value={p.id}>
                  {fmtDate(p.periodo_inicio)} → {fmtDate(p.periodo_fim)} · Saldo contábil: {p.dias_direito - p.dias_gozados - p.dias_coletiva}d (sujeito à revisão)
                </option>
              ))}
            </select>
          </div>
        )}

        {!periodos.length && (
          <p style={{ background: "#fffbeb", padding: 10, borderRadius: 8, fontSize: 12, color: "#92400e", marginBottom: 12 }}>
            RH ainda não cadastrou o período aquisitivo. É possível pré-programar, mas o direito e o saldo não estão validados.
          </p>
        )}
        {/* Datas */}
        <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
          <div style={{ flex: 1 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: "#6b7280", display: "block", marginBottom: 4 }}>INÍCIO</label>
            <input type="date" value={dataInicio} onChange={e => setDataInicio(e.target.value)}
              style={{ width: "100%", height: 40, borderRadius: 10, border: "1.5px solid #e5e7eb", fontSize: 13, padding: "0 12px", boxSizing: "border-box" }} />
          </div>
          <div style={{ flex: 1 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: "#6b7280", display: "block", marginBottom: 4 }}>FIM</label>
            <input type="date" value={dataFim} onChange={e => setDataFim(e.target.value)}
              style={{ width: "100%", height: 40, borderRadius: 10, border: "1.5px solid #e5e7eb", fontSize: 13, padding: "0 12px", boxSizing: "border-box" }} />
          </div>
        </div>

        {dias > 0 && (
          <div style={{ background: "#f0f7ff", borderRadius: 10, padding: "10px 14px", marginBottom: 14, fontSize: 13, fontWeight: 700, color: "#0055AA" }}>
            {dias} dia{dias !== 1 ? "s" : ""} de férias {tipo === "coletiva" ? "coletivas" : "individuais"}
          </div>
        )}

        {diagnostico && (
          <div role="status" style={{ padding: "10px 12px", marginBottom: 12, borderRadius: 10, background: diagnostico.errors.length ? "#fef2f2" : "#eff6ff", fontSize: 12 }}>
            <strong>{diagnostico.errors.length ? "Conferência necessária antes de salvar" : diagnostico.warnings.length ? "Pré-programação: atenção do RH" : "Prévia do período"}</strong>
            <p>Prazo concessivo do período informado: {fmtDate(diagnostico.deadline)} · Contador ainda não homologado: {diagnostico.errors.some((e) => e.includes("inconciliado")) ? "sob revisão" : diagnostico.available === null ? "não cadastrado" : `${diagnostico.available} dias (sujeito a conferência)`}</p>
            {diagnostico.errors.map((message) => <p key={message} style={{ color: "#b91c1c" }}>• {message}</p>)}
            {diagnostico.warnings.map((message) => <p key={message} style={{ color: "#92400e" }}>• {message}</p>)}
          </div>
        )}

        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 11, fontWeight: 600, color: "#6b7280", display: "block", marginBottom: 4 }}>OBSERVAÇÃO (opcional)</label>
          <textarea value={obs} onChange={e => setObs(e.target.value)} rows={2}
            style={{ width: "100%", borderRadius: 10, border: "1.5px solid #e5e7eb", fontSize: 13, padding: "10px 12px", resize: "none", boxSizing: "border-box" }} />
        </div>

        {erro && <p style={{ color: "#ef4444", fontSize: 12, marginBottom: 10 }}>{erro}</p>}

        <button onClick={salvar} disabled={saving || dias <= 0 || Boolean(diagnostico?.errors.length)} style={{
          width: "100%", height: 46, borderRadius: 12, background: saving || dias <= 0 || diagnostico?.errors.length ? "#e5e7eb" : "#0055AA",
          color: "white", fontWeight: 700, fontSize: 14, border: "none", cursor: saving ? "wait" : "pointer"
        }}>
          {saving ? "Salvando..." : confirmarAoSalvar ? "Aprovar férias" : "Programar Férias"}
        </button>
      </div>
    </div>
  );
}

// ─── Card de funcionário ──────────────────────────────────────────────────────
function CardFuncionario({
  emp,
  onRegistrar,
  onRegistrarHistorico,
  onToggle,
  onAbrirFicha,
  onConfirmarProgramacao,
  onMarcarNaoConfirmada,
  onEncerrarAgora,
  onDesfazerConfirmacao,
  onReativar,
  onCancelarPedido,
  onAprovarPedido,
  onEditarPedido,
  expanded,
  canManageWorkflow,
  canManageHistory,
}: {
  emp: EmployeeWithVacation;
  onRegistrar: () => void;
  onRegistrarHistorico: () => void;
  onToggle: () => void;
  onAbrirFicha: () => void;
  onConfirmarProgramacao: (recordId: string) => void;
  onMarcarNaoConfirmada: (recordId: string) => void;
  onEncerrarAgora: (record: VacationRecord) => void;
  onDesfazerConfirmacao: (recordId: string) => void;
  onReativar: (recordId: string) => void;
  onCancelarPedido: (pendenciaId: string) => void;
  onAprovarPedido: (emp: EmployeeWithVacation) => void;
  onEditarPedido: () => void;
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
  const registroPendenteConfirmacao = emp.records.find((r) => {
    const status = r.workflow_status || "programada";
    return (status === "programada" || status === "aguardando_confirmacao") && r.data_inicio >= hoje;
  });

  const registroConfirmado = emp.records.find((r) => r.workflow_status === "confirmada" && r.data_fim >= hoje);
  const registroNaoOcorrera = !registroPendenteConfirmacao && !registroConfirmado
    ? emp.records.find((r) => r.workflow_status === "nao_confirmada" && r.data_fim >= hoje)
    : undefined;
  const btnSec = { height: 34, borderRadius: 8, background: "white", fontSize: 12, fontWeight: 700, cursor: "pointer" } as const;

  return (
    <div style={{ background: "white", borderRadius: 14, marginBottom: 8, overflow: "hidden", boxShadow: "0 1px 8px rgba(0,0,0,0.06)" }}>
      {/* Linha principal */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", cursor: "pointer" }} onClick={onToggle}>
        <div style={{ width: 40, height: 40, borderRadius: "50%", background: "linear-gradient(135deg,#0055AA,#00C6FF)", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontWeight: 900, fontSize: 14, flexShrink: 0 }}>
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

          {registroPendenteConfirmacao && (
            <div style={{
              background: "#fff7ed",
              border: "1px solid #fdba74",
              borderRadius: 10,
              padding: "10px 12px",
              marginBottom: 12,
            }}>
              <p style={{ fontSize: 11, fontWeight: 800, color: "#9a3412", marginBottom: 4 }}>
                ⚠️ Confirmação de programação pendente
              </p>
              <p style={{ fontSize: 12, color: "#7c2d12", marginBottom: 8 }}>
                Período {fmtDate(registroPendenteConfirmacao.data_inicio)} → {fmtDate(registroPendenteConfirmacao.data_fim)}
              </p>
              {canManageWorkflow && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button
                    onClick={() => onConfirmarProgramacao(registroPendenteConfirmacao.id)}
                    style={{
                      height: 34,
                      borderRadius: 8,
                      border: "none",
                      background: "#16a34a",
                      color: "white",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    ✅ Confirmar programação
                  </button>
                  <button
                    onClick={() => onMarcarNaoConfirmada(registroPendenteConfirmacao.id)}
                    style={{
                      height: 34,
                      borderRadius: 8,
                      border: "1px solid #fdba74",
                      background: "white",
                      color: "#9a3412",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    ❌ Não deu certo / cancelar
                  </button>
                </div>
              )}
            </div>
          )}

          {registroConfirmado && (
            <div style={{ background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
              <p style={{ fontSize: 11, fontWeight: 800, color: "#166534", marginBottom: 4 }}>✅ Programação confirmada</p>
              <p style={{ fontSize: 12, color: "#14532d", marginBottom: canManageWorkflow ? 8 : 0 }}>
                Período {fmtDate(registroConfirmado.data_inicio)} → {fmtDate(registroConfirmado.data_fim)} · {registroConfirmado.dias}d
              </p>
              {canManageWorkflow && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button onClick={() => onDesfazerConfirmacao(registroConfirmado.id)} style={{ ...btnSec, border: "1px solid #86efac", color: "#166534" }}>
                    ↩ Desfazer confirmação
                  </button>
                  <button onClick={() => onMarcarNaoConfirmada(registroConfirmado.id)} style={{ ...btnSec, border: "1px solid #fdba74", color: "#9a3412" }}>
                    ❌ Cancelar programação
                  </button>
                </div>
              )}
            </div>
          )}

          {registroNaoOcorrera && (
            <div style={{ background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
              <p style={{ fontSize: 11, fontWeight: 800, color: "#991b1b", marginBottom: 4 }}>Programação cancelada (não ocorrerá)</p>
              <p style={{ fontSize: 12, color: "#7f1d1d", marginBottom: canManageWorkflow ? 8 : 0 }}>
                Período {fmtDate(registroNaoOcorrera.data_inicio)} → {fmtDate(registroNaoOcorrera.data_fim)}
              </p>
              {canManageWorkflow && (
                <button onClick={() => onReativar(registroNaoOcorrera.id)} style={{ ...btnSec, width: "100%", border: "1px solid #fca5a5", color: "#991b1b" }}>
                  ↺ Reativar programação
                </button>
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

          {/* Histórico de registros */}
          {emp.records.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: "#64748b", marginBottom: 6 }}>PROGRAMAÇÕES / CONFIRMAÇÕES (não são comprovantes de gozo)</p>
              {emp.records.map(r => (
                <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 6, padding: "8px 0", borderBottom: "1px solid #f1f5f9" }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 20, background: r.tipo === "coletiva" ? "#fef3c7" : "#e8f0ff", color: r.tipo === "coletiva" ? "#92400e" : "#0055AA", fontWeight: 700, flexShrink: 0 }}>
                      {r.tipo === "coletiva" ? "Coletiva" : "Individual"}
                    </span>
                    <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 20, background: workflowColor(r.workflow_status) + "20", color: workflowColor(r.workflow_status), fontWeight: 700, flexShrink: 0 }}>
                      {workflowLabel(r.workflow_status)}
                    </span>
                    <p style={{ flex: 1, fontSize: 12, color: "#374151" }}>{fmtDate(r.data_inicio)} → {fmtDate(r.data_fim)}</p>
                    <p style={{ fontSize: 12, fontWeight: 700, color: "#374151" }}>{r.dias}d</p>
                  </div>
                  <button type="button" onClick={async () => {
                    const periodo = emp.periodos.find((p) => p.id === r.vacation_period_id) || null;
                    try {
                      await navigator.clipboard.writeText(summarizeVacation({ name: emp.name, matricula: emp.matricula, start: r.data_inicio, end: r.data_fim, period: periodo, replacement: null }));
                      setCopiedId(r.id);
                    } catch { setCopiedId(null); }
                  }} style={{ alignSelf: "flex-start", color: "#0055AA", fontSize: 11, fontWeight: 700 }}>
                    {copiedId === r.id ? "Resumo copiado" : "Copiar resumo para RH (WhatsApp)"}
                  </button>
                  {r.workflow_status !== "nao_confirmada" && r.data_inicio <= hoje && r.data_fim >= hoje && (
                    <button type="button" onClick={() => onEncerrarAgora(r)} style={{ alignSelf: "flex-start", height: 32, padding: "0 12px", borderRadius: 8, border: "1px solid #dc2626", background: "#fef2f2", color: "#b91c1c", fontSize: 12, fontWeight: 700 }}>
                      ↩ Encerrar férias agora (retornou antes)
                    </button>
                  )}
                  {r.confirmacao_observacao && (
                    <p style={{ fontSize: 11, color: "#6b7280" }}>
                      {r.workflow_status === "nao_confirmada" ? "Motivo:" : "Confirmação:"} {r.confirmacao_observacao}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {emp.pendenciaFerias && (
            <div style={{ background: "#fef9c3", border: "1px solid #fde047", borderRadius: 10, padding: "10px 12px", marginBottom: 12, fontSize: 12, color: "#713f12" }}>
              <strong>📋 Pendência “Dar férias” (WF Programador)</strong>
              <div>Previsto: {fmtDate(emp.pendenciaFerias.data_efetiva)} · {periodoSugeridoFerias(emp.pendenciaFerias).dias} dias{emp.pendenciaFerias.solicitado_por_nome ? ` · por ${emp.pendenciaFerias.solicitado_por_nome}` : ""}</div>
              {emp.pendenciaFerias.justificativa && <div style={{ opacity: 0.8 }}>{emp.pendenciaFerias.justificativa}</div>}
              {canManageWorkflow && (() => {
                const sug = periodoSugeridoFerias(emp.pendenciaFerias!);
                return (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                    {sug.inicio && (
                      <button type="button" onClick={() => onAprovarPedido(emp)} style={{ ...btnSec, padding: "0 12px", border: "none", background: "#16a34a", color: "white" }}>
                        ✅ Aprovar e programar ({fmtDate(sug.inicio)} → {fmtDate(sug.fim)})
                      </button>
                    )}
                    <button type="button" onClick={onEditarPedido} style={{ ...btnSec, padding: "0 12px", border: "1px solid #16a34a", color: "#166534" }}>
                      ✏️ Editar datas e aprovar
                    </button>
                    <button type="button" onClick={() => onCancelarPedido(emp.pendenciaFerias!.id)} style={{ ...btnSec, padding: "0 12px", border: "1px solid #fca5a5", color: "#991b1b" }}>
                      Cancelar pedido (não vai dar férias)
                    </button>
                  </div>
                );
              })()}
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
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button onClick={onAbrirFicha} style={{
              height: 40, borderRadius: 10, background: "#eef2ff",
              color: "#3730a3", fontWeight: 700, fontSize: 13, border: "1px solid #c7d2fe", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 6
            }}>
              <Users size={15} /> Abrir Ficha
            </button>

            <button onClick={onRegistrar} style={{
              height: 40, borderRadius: 10, background: "#0055AA",
              color: "white", fontWeight: 700, fontSize: 13, border: "none", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 6
            }}>
              <Plus size={15} /> Programar Férias
            </button>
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
  const filtroInicial: "todos" | "pendente" | "vencido" | "coletiva" | "em_ferias" | "a_confirmar" | "sem_periodo" | "dar_ferias" =
    filtroParam === "pendente" || filtroParam === "vencido" || filtroParam === "coletiva" || filtroParam === "em_ferias" || filtroParam === "a_confirmar" || filtroParam === "sem_periodo" || filtroParam === "dar_ferias"
      ? filtroParam
      : "todos";

  const { isAdmin } = useIsAdmin();
  const [employees, setEmployees] = useState<EmployeeWithVacation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState(buscaInicial);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [modalEmp, setModalEmp] = useState<Employee | null>(null);
  const [modalConfirmar, setModalConfirmar] = useState(false);
  const [manualEmp, setManualEmp] = useState<EmployeeWithVacation | null>(null);
  const [manualHistoryError, setManualHistoryError] = useState("");
  const [canManageHistory, setCanManageHistory] = useState(false);
  const [filtro, setFiltro] = useState<"todos" | "pendente" | "vencido" | "coletiva" | "em_ferias" | "a_confirmar" | "sem_periodo" | "dar_ferias">(filtroInicial);
  const [focoAplicado, setFocoAplicado] = useState(false);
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

  const desfazerConfirmacao = async (recordId: string) => {
    if (!window.confirm("Desfazer a confirmação? A programação volta para \"Programada\" (aguardando confirmação).")) return;
    const { error } = await (supabase as any).from("vacation_records")
      .update({ workflow_status: "programada", confirmado_em: null, confirmado_por_user_id: null, confirmacao_observacao: null })
      .eq("id", recordId).eq("company_id", currentCompanyId());
    if (error) { alert(`Não foi possível desfazer: ${error.message}`); return; }
    load();
  };

  const reativarProgramacao = async (recordId: string) => {
    if (!window.confirm("Reativar esta programação? Ela volta para \"Programada\".")) return;
    const { error } = await (supabase as any).from("vacation_records")
      .update({ workflow_status: "programada", confirmado_em: null, confirmado_por_user_id: null, confirmacao_observacao: null })
      .eq("id", recordId).eq("company_id", currentCompanyId());
    if (error) { alert(`Não foi possível reativar: ${error.message}`); return; }
    load();
  };

  const aprovarPedidoDarFerias = async (emp: EmployeeWithVacation) => {
    const pend = emp.pendenciaFerias;
    if (!pend) return;
    const { inicio, fim, dias } = periodoSugeridoFerias(pend);
    if (!inicio) { alert("O pedido não tem data prevista. Use \"Programar Férias\" para informar o período."); return; }
    const periodo = emp.periodos[0] || null;
    const diag = assessVacationPlan({ start: inicio, end: fim, period: periodo, records: emp.records, today: new Date().toISOString().slice(0, 10), admission: emp.data_admissao, kind: "individual" });
    if (diag.errors.length) { alert(`Não dá para aprovar direto: ${diag.errors[0]}\nUse "Programar Férias" para ajustar o período.`); return; }
    if (!window.confirm(`Aprovar férias de ${emp.name} de ${fmtDate(inicio)} a ${fmtDate(fim)} (${dias} dias)?${inicio <= hoje ? "\nO período já começou: o funcionário passa a constar em férias agora." : ""}`)) return;
    const { error: errRec } = await (supabase as any).from("vacation_records").insert({
      employee_id: emp.id, company_id: currentCompanyId(), vacation_period_id: periodo?.id || null,
      tipo: "individual", data_inicio: inicio, data_fim: fim, dias,
      observacao: `Pedido "Dar férias" do Programador aprovado${pend.solicitado_por_nome ? ` (solicitado por ${pend.solicitado_por_nome})` : ""}`,
      registrado_por: "admin", workflow_status: "confirmada",
      confirmado_em: new Date().toISOString(), confirmado_por_user_id: currentUserId || null,
      confirmacao_observacao: "Aprovado a partir do pedido \"Dar férias\".",
    });
    if (errRec) { alert(`Não foi possível aprovar: ${errRec.message}`); return; }
    await (supabase as any).from("employee_historico").insert({
      employee_id: emp.id, company_id: currentCompanyId(), tipo: "ferias",
      descricao: `Férias aprovadas (pedido do Programador): ${fmtDate(inicio)} → ${fmtDate(fim)} (${dias}d)`, data: inicio,
    });
    // O banco baixa a pendência por gatilho; confere e baixa manualmente se ainda estiver aberta.
    const { data: chk } = await (supabase as any).from("rh_pendencias_funcionario").select("status").eq("id", pend.id).maybeSingle();
    if (chk && (chk.status === "aberta" || chk.status === "em_analise")) {
      const { error: errPend } = await (supabase as any).from("rh_pendencias_funcionario").update({
        status: "aprovada", resolved_at: new Date().toISOString(), resolved_by: currentUserId || null,
        parecer_gp: `Férias aprovadas: ${fmtDate(inicio)} → ${fmtDate(fim)} (${dias}d)`,
      }).eq("id", pend.id).eq("company_id", currentCompanyId());
      if (errPend) alert(`Férias gravadas, mas a pendência não foi baixada: ${errPend.message}`);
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
      <div style={{ background: "linear-gradient(135deg, #0A0F2C, #0D1B4B)", padding: "16px" }}>
        <div style={{ display: "flex", gap: 10, maxWidth: 760, margin: "0 auto" }}>
          {[
            { label: "Total", value: employees.length, cor: "#00C6FF" },
            { label: "Pendentes", value: totalPendente, cor: "#f97316" },
            { label: "Em férias agora", value: totalEmFerias, cor: "#22c55e" },
            { label: "C. Coletiva", value: totalColetiva, cor: "#a855f7" },
          ].map(s => (
            <div key={s.label} style={{ background: "rgba(255,255,255,0.08)", borderRadius: 12, padding: "10px 14px", flex: 1, textAlign: "center" }}>
              <p style={{ fontSize: 22, fontWeight: 900, color: s.cor, fontFamily: "Montserrat" }}>{s.value}</p>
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
          { id: "a_confirmar", label: `✅ A confirmar (${totalAConfirmar})` },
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
              onRegistrar={() => { setModalConfirmar(false); setModalEmp(emp); setExpandedId(null); }}
              onEditarPedido={() => { setModalConfirmar(true); setModalEmp(emp); setExpandedId(null); }}
              onRegistrarHistorico={() => setManualEmp(emp)}
              onAbrirFicha={() => abrirFichaFuncionario(emp)}
              onConfirmarProgramacao={(recordId) => atualizarWorkflowFerias(recordId, "confirmada")}
              onMarcarNaoConfirmada={(recordId) => abrirModalNaoConfirmada(recordId)}
              onEncerrarAgora={(r) => encerrarFeriasAgora(emp, r)}
              onDesfazerConfirmacao={desfazerConfirmacao}
              onReativar={reativarProgramacao}
              onCancelarPedido={cancelarPedidoDarFerias}
              onAprovarPedido={aprovarPedidoDarFerias}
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
        <ModalFerias
          emp={modalEmp}
          periodos={employees.find(e => e.id === modalEmp.id)?.periodos || []}
          records={employees.find(e => e.id === modalEmp.id)?.records || []}
          pendencia={employees.find(e => e.id === modalEmp.id)?.pendenciaFerias ?? null}
          confirmarAoSalvar={modalConfirmar}
          onClose={() => setModalEmp(null)}
          onSaved={() => { setModalEmp(null); load(); }}
        />
      )}

      {naoConfirmarRecordId && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 110, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div style={{ background: "white", borderRadius: "20px 20px 0 0", width: "100%", maxWidth: 540, padding: "22px 20px 28px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <p style={{ fontFamily: "Montserrat", fontWeight: 800, fontSize: 16, color: "#0A0F2C" }}>Não confirmar férias</p>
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
                    border: "1px solid #dbeafe",
                    background: "#eff6ff",
                    color: "#1d4ed8",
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
