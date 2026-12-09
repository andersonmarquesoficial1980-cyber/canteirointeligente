import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSmartBack } from "@/hooks/useSmartBack";
import { fmtNum } from "@/lib/fmt";
import { erroBomba, TOLERANCIA_AFERICAO_PCT } from "@/lib/afericaoBomba";
import { loadFuelEquipment } from "@/lib/abastecimentoCatalog";
import { parseLitros } from "@/lib/tanqueAbastecimento";

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const horaSP = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const fmtData = (d: string) => d.split("-").reverse().join("/");

/** Aferição do reservatório do Comboio: compara a medição física com o saldo do sistema (só registra a diferença). */
export default function AfericaoComboio() {
  const goBack = useSmartBack("/abastecimento");
  const { profile } = useUserProfile();
  const companyId = (profile as any)?.company_id || null;
  const [userId, setUserId] = useState<string | null>(null);
  const [comboios, setComboios] = useState<any[]>([]);
  const [frota, setFrota] = useState("");
  const [saldo, setSaldo] = useState<number | null>(null);
  const [data, setData] = useState(hojeSP());
  const [hora, setHora] = useState(horaSP());
  const [medido, setMedido] = useState("");
  const [leitura, setLeitura] = useState("");
  const [obs, setObs] = useState("");
  const [recentes, setRecentes] = useState<any[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => { supabase.auth.getUser().then(({ data: d }) => setUserId(d.user?.id || null)); }, []);
  useEffect(() => {
    if (!companyId) return;
    loadFuelEquipment(supabase as any, companyId).then((eq: any[]) => {
      const c = eq.filter((e) => String(e.tipo || "").toLowerCase().includes("comboio"));
      setComboios(c);
      if (c.length === 1) setFrota(c[0].frota);
    }).catch(() => toast.error("Não foi possível carregar os comboios."));
  }, [companyId]);

  const carregar = useCallback(async () => {
    const sb = supabase as any;
    // Sem comboio escolhido: mostra as últimas aferições de todos os comboios (visão de quem acompanha)
    if (companyId && !frota) {
      const { data: todas } = await sb.from("abastecimento_comboio_afericoes").select("*").eq("company_id", companyId)
        .order("data", { ascending: false }).order("created_at", { ascending: false }).limit(30);
      setSaldo(null); setRecentes(todas || []); return;
    }
    if (!companyId || !frota) { setSaldo(null); setRecentes([]); return; }
    const [s, r] = await Promise.all([
      sb.from("comboio_saldo").select("saldo_atual").eq("company_id", companyId).eq("comboio_fleet", frota).maybeSingle(),
      sb.from("abastecimento_comboio_afericoes").select("*").eq("company_id", companyId).eq("comboio_fleet", frota)
        .order("data", { ascending: false }).order("created_at", { ascending: false }).limit(15),
    ]);
    setSaldo(Number(s.data?.saldo_atual || 0));
    setRecentes(r.data || []);
  }, [companyId, frota]);
  useEffect(() => { void carregar(); }, [carregar, reload]);

  const m = parseLitros(medido);
  const lb = parseLitros(leitura);
  const erro = lb != null && m != null && !Number.isNaN(lb) && !Number.isNaN(m) ? erroBomba(lb, m) : null;

  async function salvar() {
    if (!companyId || !userId || !frota) { toast.error("Selecione o comboio."); return; }
    if (!data) { toast.error("Informe a data."); return; }
    if (lb == null || Number.isNaN(lb) || lb <= 0) { toast.error("Informe quanto a bomba marcou (litros)."); return; }
    if (m == null || Number.isNaN(m) || m <= 0) { toast.error("Informe a quantidade real medida no balde (litros)."); return; }
    setSalvando(true);
    const { error } = await (supabase as any).from("abastecimento_comboio_afericoes").insert({
      company_id: companyId, comboio_fleet: frota, data, hora: hora || null, litros_medido: m, leitura_bomba: lb, litros_balde: m, observacao: obs || null, created_by: userId,
    });
    setSalvando(false);
    if (error) { toast.error(`Não foi possível salvar: ${error.message}`); return; }
    toast.success("Aferição registrada.");
    setMedido(""); setLeitura(""); setObs(""); setData(hojeSP()); setHora(horaSP());
    setReload((n) => n + 1);
  }

  async function excluir(row: any) {
    if (!window.confirm("Excluir esta aferição?")) return;
    const { error } = await (supabase as any).from("abastecimento_comboio_afericoes").delete().eq("id", row.id);
    if (error) { toast.error(`Não foi possível excluir: ${error.message}`); return; }
    toast.success("Aferição excluída.");
    setReload((n) => n + 1);
  }

  return (
    <div className="min-h-screen bg-[hsl(210_20%_98%)]">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">WF Abastecimento — Aferição do Comboio</p>
          <p className="text-[11px] text-primary-foreground/80">Bomba x balde medidor — não altera o saldo</p>
        </div>
      </header>
      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-card border rounded-2xl p-4 space-y-3">
          <div className="space-y-1.5">
            <span className="rdo-label">Frota do Comboio *</span>
            <Select value={frota} onValueChange={setFrota}>
              <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione o comboio..." /></SelectTrigger>
              <SelectContent>{comboios.map((e) => <SelectItem key={e.id} value={e.frota}>{e.frota} — {e.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5"><span className="rdo-label">Data *</span><Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="h-11 rounded-xl" /></div>
            <div className="space-y-1.5"><span className="rdo-label">Hora</span><Input type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-11 rounded-xl" /></div>
          </div>
          <p className="text-[11px] rounded-lg bg-blue-50 text-blue-800 px-3 py-2">O diesel do balde volta ao comboio: a aferição só confere a bomba e <b>não altera o saldo</b>.</p>
          <div className="space-y-1.5"><span className="rdo-label">Bomba marcou (L) *</span>
            <Input inputMode="decimal" value={leitura} onChange={(e) => setLeitura(e.target.value)} placeholder="Ex.: 20,5" className="h-11 rounded-xl" /></div>
          <div className="space-y-1.5"><span className="rdo-label">Balde medidor — quantidade real (L) *</span>
            <Input inputMode="decimal" value={medido} onChange={(e) => setMedido(e.target.value)} placeholder="Ex.: 20,2" className="h-11 rounded-xl" />
            <p className="text-[11px] text-muted-foreground">Use vírgula para decimais.</p></div>
          <div className="space-y-1.5"><span className="rdo-label">Diferença (bomba − balde)</span>
            <Input readOnly value={erro ? `${fmtNum(erro.dif, 2)} L (${fmtNum(erro.pct, 2)}%) — ${erro.ok ? "dentro da tolerância" : `FORA da tolerância de ${TOLERANCIA_AFERICAO_PCT}%`}` : ""}
              className={`h-11 rounded-xl ${erro ? (erro.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700 font-semibold") : "bg-muted"}`} /></div>
          <div className="space-y-1.5"><span className="rdo-label">Observação</span><Input value={obs} onChange={(e) => setObs(e.target.value)} className="h-11 rounded-xl" /></div>
          <Button onClick={salvar} disabled={salvando || !frota} className="w-full h-11">{salvando ? "Salvando…" : "Registrar aferição"}</Button>
        </div>
        <div className="bg-card border rounded-2xl p-4 space-y-2">
          <p className="text-xs font-bold uppercase text-muted-foreground">Últimas aferições {frota ? `— ${frota}` : "— todos os comboios"}</p>
          {!frota && recentes.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma aferição ainda.</p>}
          {frota && recentes.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma aferição ainda.</p>}
          {recentes.map((r) => (
            <div key={r.id} className="flex items-center gap-2 border rounded-xl px-3 py-2 text-xs">
              <div className="flex-1 min-w-0">
                {(() => { const e = erroBomba(r.leitura_bomba, r.litros_balde); return (<>
                  <p className="font-semibold">{!frota && <span className="mr-1 rounded bg-muted px-1.5 py-0.5">{r.comboio_fleet}</span>}{fmtData(r.data)}{r.hora ? ` · ${r.hora}` : ""}</p>
                  {e ? <p className={e.ok ? "text-emerald-700" : "text-red-600 font-semibold"}>bomba {fmtNum(Number(r.leitura_bomba), 2)} L · balde {fmtNum(Number(r.litros_balde), 2)} L — dif. {fmtNum(e.dif, 2)} L ({fmtNum(e.pct, 2)}%){e.ok ? "" : " · FORA da tolerância"}{r.observacao ? ` · ${r.observacao}` : ""}</p>
                    : <p className="text-muted-foreground">formato antigo (sem leitura da bomba) — não vale como aferição{r.observacao ? ` · ${r.observacao}` : ""}</p>}
                </>); })()}
              </div>
              {r.created_by === userId && <button onClick={() => excluir(r)} aria-label="Excluir aferição" className="p-2 rounded-lg hover:bg-red-50 text-red-500"><Trash2 className="w-4 h-4" /></button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
