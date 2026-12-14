import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { currentCompanyId } from "@/config/company";
import { assessVacationPlan } from "@/lib/vacationPlanning";
import { periodoSugeridoFerias, type PendenciaFeriasRow } from "@/lib/feriasPendencia";

const fmt = (d?: string | null) => (d ? d.split("-").reverse().join("/") : "—");
const diffDays = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);
const hojeBr = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

/**
 * Aprovar pedido "Dar férias" a partir de qualquer tela (ficha, Pendências RH...).
 * Mesma regra da Programação de Férias: grava vacation_records (fonte única) como CONFIRMADA,
 * registra histórico e baixa a pendência. Datas editáveis.
 */
export function AprovarFeriasDialog({ pendencia, nomeFuncionario, onClose, onDone }: {
  pendencia: PendenciaFeriasRow;
  nomeFuncionario?: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const sug = periodoSugeridoFerias(pendencia);
  const [inicio, setInicio] = useState(sug.inicio);
  const [fim, setFim] = useState(sug.fim);
  const [emp, setEmp] = useState<{ name: string; data_admissao: string | null } | null>(null);
  const [periodos, setPeriodos] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    (async () => {
      const cid = currentCompanyId();
      const [e, p, r] = await Promise.all([
        (supabase as any).from("employees").select("name,data_admissao").eq("id", pendencia.employee_id).eq("company_id", cid).maybeSingle(),
        (supabase as any).from("vacation_periods").select("*").eq("employee_id", pendencia.employee_id).eq("company_id", cid).order("periodo_inicio", { ascending: false }),
        (supabase as any).from("vacation_records").select("*").eq("employee_id", pendencia.employee_id).eq("company_id", cid),
      ]);
      setEmp(e.data ?? null); setPeriodos(p.data ?? []); setRecords(r.data ?? []);
    })();
  }, [pendencia.employee_id]);

  const dias = inicio && fim ? diffDays(inicio, fim) + 1 : 0;

  async function aprovar() {
    if (!inicio || !fim || dias <= 0) { setErro("Datas inválidas."); return; }
    const periodo = periodos[0] || null;
    const diag = assessVacationPlan({ start: inicio, end: fim, period: periodo, records, today: hojeBr(), admission: emp?.data_admissao ?? null, kind: "individual" });
    if (diag.errors.length) { setErro(diag.errors[0]); return; }
    setSaving(true); setErro("");
    try {
      const cid = currentCompanyId();
      const { data: au } = await supabase.auth.getUser();
      const uid = au?.user?.id || null;
      const { error: errRec } = await (supabase as any).from("vacation_records").insert({
        employee_id: pendencia.employee_id, company_id: cid, vacation_period_id: periodo?.id || null,
        tipo: "individual", data_inicio: inicio, data_fim: fim, dias,
        observacao: `Pedido "Dar férias" aprovado${pendencia.solicitado_por_nome ? ` (solicitado por ${pendencia.solicitado_por_nome})` : ""}`,
        registrado_por: "admin", workflow_status: "confirmada",
        confirmado_em: new Date().toISOString(), confirmado_por_user_id: uid,
        confirmacao_observacao: "Aprovado a partir do pedido \"Dar férias\".",
      });
      if (errRec) throw errRec;
      await (supabase as any).from("employee_historico").insert({
        employee_id: pendencia.employee_id, company_id: cid, tipo: "ferias",
        descricao: `Férias aprovadas (pedido do Programador): ${fmt(inicio)} → ${fmt(fim)} (${dias}d)`, data: inicio,
      });
      // O gatilho do banco baixa a pendência; se ainda estiver aberta, baixa aqui.
      const { data: chk } = await (supabase as any).from("rh_pendencias_funcionario").select("status").eq("id", pendencia.id).maybeSingle();
      if (chk && (chk.status === "aberta" || chk.status === "em_analise")) {
        const { error: errPend } = await (supabase as any).from("rh_pendencias_funcionario").update({
          status: "aprovada", resolved_at: new Date().toISOString(), resolved_by: uid,
          parecer_gp: `Férias aprovadas: ${fmt(inicio)} → ${fmt(fim)} (${dias}d)`,
        }).eq("id", pendencia.id).eq("company_id", cid);
        if (errPend) { setErro(`Férias gravadas, mas a pendência não foi baixada: ${errPend.message}`); setSaving(false); return; }
      }
      onDone();
    } catch (e: any) {
      setErro(e?.message || "Erro ao aprovar.");
    } finally {
      setSaving(false);
    }
  }

  const nome = nomeFuncionario || emp?.name || "funcionário";
  return (
    <div className="fixed inset-0 z-[200] bg-black/60 flex items-center justify-center p-4" onClick={saving ? undefined : onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-background border border-border p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-display font-bold text-base">Aprovar férias</h3>
        <p className="text-xs text-muted-foreground">{nome} · pedido "Dar férias" do Programador. Ajuste as datas se precisar; ao aprovar, as férias ficam <strong>confirmadas</strong> e a pendência é baixada.</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-muted-foreground uppercase">Início</label>
            <input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm" />
          </div>
          <div>
            <label className="text-[10px] text-muted-foreground uppercase">Fim</label>
            <input type="date" value={fim} onChange={(e) => setFim(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm" />
          </div>
        </div>
        <p className="text-xs">{dias > 0 ? `${dias} dias` : "—"}{inicio && inicio <= hojeBr() ? " · o período já começou: passa a constar em férias agora." : ""}</p>
        {erro && <p role="alert" className="text-xs text-red-600">{erro}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} disabled={saving} className="h-9 px-3 rounded-lg border border-border text-xs hover:bg-muted">Voltar</button>
          <button onClick={aprovar} disabled={saving} className="h-9 px-3 rounded-lg bg-green-600 text-white text-xs font-semibold disabled:opacity-60">
            {saving ? "Salvando..." : "Aprovar férias"}
          </button>
        </div>
      </div>
    </div>
  );
}
