import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { currentCompanyId } from "@/config/company";
import { assessVacationPlan } from "@/lib/vacationPlanning";
import { isPendenciaFerias, periodoSugeridoFerias, type PendenciaFeriasRow } from "@/lib/feriasPendencia";

/**
 * ÚNICO formulário de férias do Workflux (Programação de Férias, ficha, Pendências RH, pedido "Dar férias").
 * Fonte: vacation_records. Novo = grava "programada" (já vale); `registro` = edita datas de uma programação existente.
 * Se houver pedido "Dar férias" aberto, vem pré-preenchido e é baixado ao gravar.
 */
export interface FeriasEmp { id: string; name: string; matricula: string | null; role?: string; data_admissao: string | null }
export interface FeriasPeriodo { id: string; periodo_inicio: string; periodo_fim: string; dias_direito: number; dias_gozados: number; dias_coletiva: number; status?: string }
export interface FeriasRegistro { id: string; vacation_period_id: string | null; tipo: "individual" | "coletiva"; data_inicio: string; data_fim: string; dias: number; observacao?: string | null; workflow_status?: string | null }

const fmtDate = (d?: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const diffDays = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);

export function ProgramarFeriasModal({ emp, periodos, records, pendencia, registro, onClose, onSaved }: {
  emp: FeriasEmp; periodos: FeriasPeriodo[]; records: FeriasRegistro[];
  pendencia?: PendenciaFeriasRow | null; registro?: FeriasRegistro | null;
  onClose: () => void; onSaved: () => void;
}) {
  const [tipo, setTipo] = useState<"individual" | "coletiva">(registro?.tipo ?? "individual");
  const sugestao = pendencia && !registro ? periodoSugeridoFerias(pendencia) : null;
  const [dataInicio, setDataInicio] = useState(registro?.data_inicio ?? sugestao?.inicio ?? "");
  const [dataFim, setDataFim] = useState(registro?.data_fim ?? sugestao?.fim ?? "");
  const [obs, setObs] = useState(registro?.observacao ?? (pendencia ? `Pedido "Dar férias" do Programador${pendencia.solicitado_por_nome ? ` (solicitado por ${pendencia.solicitado_por_nome})` : ""}` : ""));
  const [periodId, setPeriodId] = useState(registro ? (registro.vacation_period_id || "") : (periodos[0]?.id || ""));
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState("");

  const dias = dataInicio && dataFim ? diffDays(dataInicio, dataFim) + 1 : 0;
  const periodoSelecionado = periodos.find((p) => p.id === periodId) || null;
  const outros = registro ? records.filter((r) => r.id !== registro.id) : records;
  const diagnostico = dataInicio && dataFim ? assessVacationPlan({
    start: dataInicio, end: dataFim, period: periodoSelecionado as any,
    records: outros as any, today: new Date().toISOString().slice(0, 10),
    admission: emp.data_admissao, kind: tipo,
  }) : null;

  async function salvar() {
    if (!dataInicio || !dataFim || dias <= 0) { setErro("Datas inválidas."); return; }
    if (diagnostico?.errors.length) { setErro(diagnostico.errors[0]); return; }
    setSaving(true); setErro("");
    try {
      const cid = currentCompanyId();
      if (registro) {
        const { error } = await (supabase as any).from("vacation_records").update({
          vacation_period_id: periodId || null, tipo, data_inicio: dataInicio, data_fim: dataFim, dias, observacao: obs || null,
        }).eq("id", registro.id).eq("company_id", cid);
        if (error) throw error;
        await (supabase as any).from("employee_historico").insert({
          employee_id: emp.id, company_id: cid, tipo: "ferias",
          descricao: `Férias alteradas: ${fmtDate(registro.data_inicio)} → ${fmtDate(registro.data_fim)} para ${fmtDate(dataInicio)} → ${fmtDate(dataFim)} (${dias}d)`,
          data: dataInicio,
        });
        onSaved();
        return;
      }
      const { error: errRec } = await (supabase as any).from("vacation_records").insert({
        employee_id: emp.id, company_id: cid, vacation_period_id: periodId || null, tipo,
        data_inicio: dataInicio, data_fim: dataFim, dias, observacao: obs || null,
        registrado_por: "admin", workflow_status: "programada",
      });
      if (errRec) throw errRec;
      // Programação reserva dias na leitura; não contabilizar como férias já gozadas.
      await (supabase as any).from("employee_historico").insert({
        employee_id: emp.id, company_id: cid, tipo: "ferias",
        descricao: `Férias ${tipo} programadas: ${fmtDate(dataInicio)} → ${fmtDate(dataFim)} (${dias}d)`, data: dataInicio,
      });
      if (pendencia) {
        // O gatilho do banco já baixa o pedido; confere e baixa manualmente se continuar aberto.
        const { data: chk } = await (supabase as any).from("rh_pendencias_funcionario").select("status").eq("id", pendencia.id).maybeSingle();
        if (chk && (chk.status === "aberta" || chk.status === "em_analise")) {
          const { data: au } = await supabase.auth.getUser();
          const { error: errPend } = await (supabase as any).from("rh_pendencias_funcionario").update({
            status: "aprovada", resolved_at: new Date().toISOString(), resolved_by: au?.user?.id || null,
            parecer_gp: `Férias programadas: ${fmtDate(dataInicio)} → ${fmtDate(dataFim)} (${dias}d)`,
          }).eq("id", pendencia.id).eq("company_id", cid);
          if (errPend) { setErro(`Férias programadas, mas o pedido não foi baixado: ${errPend.message}`); setSaving(false); return; }
        }
      }
      onSaved();
    } catch (e: any) {
      setErro(e?.message || "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 100, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ background: "white", borderRadius: "20px 20px 0 0", width: "100%", maxWidth: 540, padding: "24px 20px 32px", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <p style={{ fontFamily: "Inter, system-ui, sans-serif", fontWeight: 800, fontSize: 16, color: "#092239" }}>{registro ? "Editar férias" : "Programar Férias"}</p>
          <button onClick={onClose}><X size={20} color="#9ca3af" /></button>
        </div>

        <p style={{ fontSize: 13, fontWeight: 600, color: "#374151", marginBottom: 16 }}>{emp.name} · Mat. {emp.matricula ?? "—"}</p>
        {pendencia && !registro && (
          <p style={{ background: "#fef9c3", border: "1px solid #fde047", borderRadius: 8, padding: "8px 10px", fontSize: 12, color: "#713f12", marginBottom: 12 }}>
            📋 Pedido "Dar férias" do Programador{pendencia.solicitado_por_nome ? ` (${pendencia.solicitado_por_nome})` : ""}: datas sugeridas já preenchidas. Ajuste se precisar; ao gravar, o pedido é baixado.
          </p>
        )}

        {/* Tipo */}
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          {(["individual", "coletiva"] as const).map(t => (
            <button key={t} onClick={() => setTipo(t)} style={{
              flex: 1, padding: "10px 0", borderRadius: 10, border: `2px solid ${tipo === t ? "#006C88" : "#e5e7eb"}`,
              background: tipo === t ? "#E9F6F9" : "white", fontWeight: 700, fontSize: 13,
              color: tipo === t ? "#006C88" : "#6b7280", cursor: "pointer", textTransform: "capitalize"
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
          width: "100%", height: 46, borderRadius: 12, background: saving || dias <= 0 || diagnostico?.errors.length ? "#e5e7eb" : "#006C88",
          color: "white", fontWeight: 700, fontSize: 14, border: "none", cursor: saving ? "wait" : "pointer"
        }}>
          {saving ? "Salvando..." : registro ? "Salvar alterações" : "Programar Férias"}
        </button>
      </div>
    </div>
  );
}

/** Abre o formulário único a partir de qualquer tela, só com o id do funcionário (carrega período, registros e pedido aberto). */
export function ProgramarFeriasPorFuncionario({ employeeId, registroId, onClose, onSaved }: {
  employeeId: string; registroId?: string | null; onClose: () => void; onSaved: () => void;
}) {
  const [dados, setDados] = useState<{ emp: FeriasEmp; periodos: FeriasPeriodo[]; records: FeriasRegistro[]; pendencia: PendenciaFeriasRow | null } | null>(null);
  const [falha, setFalha] = useState("");
  useEffect(() => {
    (async () => {
      const cid = currentCompanyId();
      const [e, p, r, pend] = await Promise.all([
        (supabase as any).from("employees").select("id,name,matricula,role,data_admissao").eq("id", employeeId).eq("company_id", cid).maybeSingle(),
        (supabase as any).from("vacation_periods").select("*").eq("employee_id", employeeId).eq("company_id", cid).order("periodo_inicio", { ascending: false }),
        (supabase as any).from("vacation_records").select("*").eq("employee_id", employeeId).eq("company_id", cid),
        (supabase as any).from("rh_pendencias_funcionario").select("id,employee_id,tipo,status,justificativa,data_efetiva,payload,solicitado_por_nome,prioridade")
          .eq("employee_id", employeeId).eq("company_id", cid).eq("tipo", "outros").in("status", ["aberta", "em_analise"]).order("created_at", { ascending: false }),
      ]);
      if (!e.data) { setFalha("Funcionário não encontrado."); return; }
      const pendencia = ((pend.data || []) as PendenciaFeriasRow[]).find((x) => isPendenciaFerias(x)) ?? null;
      setDados({ emp: e.data, periodos: p.data ?? [], records: r.data ?? [], pendencia });
    })();
  }, [employeeId]);
  if (falha) return <div className="fixed inset-0 z-[200] bg-black/60 flex items-center justify-center p-4" onClick={onClose}><p className="bg-background rounded-xl p-4 text-sm">{falha}</p></div>;
  if (!dados) return null;
  const registro = registroId ? dados.records.find((x) => x.id === registroId) ?? null : null;
  return <ProgramarFeriasModal emp={dados.emp} periodos={dados.periodos} records={dados.records} pendencia={dados.pendencia} registro={registro} onClose={onClose} onSaved={onSaved} />;
}
