import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save, Loader2, CheckCircle2, Camera } from "lucide-react";
import { loadRdoTecnicoTeams } from "@/lib/rdoTecnicoTeams";
import { POSICOES_CP, SENTIDOS, STATUS_DIA, ajustaLinhasCp, getEnsaiosCpError, novaLinhaCp, qtd, type CpLinha } from "@/lib/rdoEnsaiosCp";

interface Ogs { id: string; ogs_number: string; client_name: string }

const inputCls = "w-full h-11 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/40";
const cellCls = "w-full h-9 rounded-lg border border-border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-primary/40";
const labelCls = "block text-xs font-semibold text-muted-foreground mb-1";
const sectionCls = "rounded-2xl bg-white border border-border p-4 space-y-4";

export default function EngRdoEnsaiosCP() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const goBack = useSmartBack("/engenharia");
  const { toast } = useToast();
  const hoje = new Date().toISOString().split("T")[0];

  const [ogsList, setOgsList] = useState<Ogs[]>([]);
  const [equipes, setEquipes] = useState<string[]>([]);
  const [laboratorios, setLaboratorios] = useState<string[]>([]);
  const [rodoviasOgs, setRodoviasOgs] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const [carregando, setCarregando] = useState(!!id);

  const [form, setForm] = useState({
    ogs_id: "", data: hoje, status_dia: "Trabalhou", motivo_cancelamento: "", qtd_planejada_cp: "", justificativa_qtd_cp: "", rodovia: "", faixa: "", sentido: "", km_referencia: "", estaca_inicial: "", estaca_final: "", equipe: "",
    laboratorio: "",
    qtd_cps: "", qtd_pendulos: "", qtd_mancha_areia: "", resultado: "pendente", observacoes: "",
  });
  const [fotos, setFotos] = useState<string[]>([]);
  const [cps, setCps] = useState<CpLinha[]>([]);
  const set = (k: keyof typeof form, v: any) => setForm(p => ({ ...p, [k]: v }));

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: profile } = await (supabase as any).from("profiles").select("company_id").eq("user_id", user.id).single();
      const { data: vinculos } = await (supabase as any)
        .from("engenheiro_ogs").select("ogs_reference(id, ogs_number, client_name)")
        .eq("engenheiro_id", user.id).eq("ativo", true);
      let lista: Ogs[] = (vinculos || []).map((v: any) => v.ogs_reference).filter(Boolean);
      if (lista.length === 0) {
        const { data } = await (supabase as any).from("ogs_reference").select("id, ogs_number, client_name")
          .eq("company_id", profile?.company_id).order("ogs_number", { ascending: false });
        lista = data || [];
      } else {
        lista = [...lista].sort((a, b) => parseInt(b.ogs_number) - parseInt(a.ogs_number));
      }
      setOgsList(lista);
      try { setEquipes(await loadRdoTecnicoTeams()); } catch { /* sem lista de equipes */ }
      const { data: labs } = await (supabase as any).from("ci_laboratorios").select("nome")
        .eq("company_id", profile?.company_id).eq("ativo", true).order("nome");
      setLaboratorios((labs || []).map((l: any) => l.nome));

      if (id) {
        const { data, error } = await (supabase as any).from("rdo_ensaios_cp").select("*")
          .eq("id", id).eq("company_id", profile?.company_id).single();
        if (error || !data) {
          toast({ title: "RDO não encontrado", description: error?.message, variant: "destructive" });
        } else {
          setForm({
            ogs_id: data.ogs_id || "", data: data.data, rodovia: data.rodovia || "", faixa: data.faixa || "",
            sentido: data.sentido || "", km_referencia: data.km_referencia || "", estaca_inicial: data.estaca_inicial || "", estaca_final: data.estaca_final || "", equipe: data.equipe || "",
            laboratorio: data.laboratorio || "",
            qtd_cps: data.qtd_cps != null ? String(data.qtd_cps) : "", qtd_pendulos: data.qtd_pendulos != null ? String(data.qtd_pendulos) : "",
            qtd_mancha_areia: data.qtd_mancha_areia != null ? String(data.qtd_mancha_areia) : "",
            status_dia: data.status_dia || "Trabalhou", motivo_cancelamento: data.motivo_cancelamento || "",
            qtd_planejada_cp: data.qtd_planejada_cp != null ? String(data.qtd_planejada_cp) : "", justificativa_qtd_cp: data.justificativa_qtd_cp || "",
            resultado: data.resultado || "pendente", observacoes: data.observacoes || "",
          });
          setFotos(data.fotos || []);
          setCps(ajustaLinhasCp((data.extracoes || []).map((x: any) => novaLinhaCp({ numero_cp: x?.numero_cp ?? "", data_execucao: x?.data_execucao ?? "", contra_prova: x?.contra_prova === "Sim" ? "Sim" : "Não", rodovia: x?.rodovia ?? "", pista: x?.pista ?? "", faixa: x?.faixa ?? "", estaca: x?.estaca ?? "", posicao: x?.posicao ?? "" })), data.qtd_cps ?? 0));
        }
        setCarregando(false);
      }
    })();
  }, [id]);

  // Rodovia vem do endereço cadastrado na OGS (location_address, separado por ";")
  useEffect(() => {
    if (!form.ogs_id) { setRodoviasOgs([]); return; }
    (async () => {
      const { data } = await (supabase as any).from("ogs_reference").select("location_address").eq("id", form.ogs_id).single();
      const lista: string[] = (data?.location_address || "").split(";").map((r: string) => r.trim()).filter(Boolean);
      setRodoviasOgs(lista);
      if (lista.length === 1) setForm(p => (p.rodovia.trim() ? p : { ...p, rodovia: lista[0] }));
    })();
  }, [form.ogs_id]);

  const ogsSel = ogsList.find(o => o.id === form.ogs_id);
  const trabalhou = form.status_dia === "Trabalhou";
  const planejada = qtd(form.qtd_planejada_cp);
  const executadaCp = qtd(form.qtd_cps);
  const setCp = (i: number, patch: Partial<CpLinha>) => setCps(p => p.map((x, j) => j === i ? { ...x, ...patch } : x));
  const abaixoDoPlanejado = trabalhou && planejada > 0 && executadaCp < planejada;
  const enviarFoto = async (file: File) => {
    setEnviandoFoto(true);
    try {
      const ext = file.name.split(".").pop() || "jpg";
      const path = `rdo-ensaios-cp/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await supabase.storage.from("sst-fotos").upload(path, file, { upsert: true });
      if (error) throw error;
      setFotos(p => [...p, supabase.storage.from("sst-fotos").getPublicUrl(path).data.publicUrl]);
    } catch (e: any) {
      toast({ title: "Erro ao enviar foto", description: e?.message, variant: "destructive" });
    } finally { setEnviandoFoto(false); }
  };

  const handleSalvar = async (status: "rascunho" | "enviado") => {
    const erro = getEnsaiosCpError({ ...form, cps }, status);
    if (erro) { toast({ title: erro, variant: "destructive" }); return; }
    setSalvando(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { data: profile } = await (supabase as any).from("profiles").select("company_id").eq("user_id", user?.id).single();

    const payload: Record<string, any> = {
      ogs_id: form.ogs_id, ogs_number: ogsSel?.ogs_number ?? null, data: form.data, status,
      rodovia: form.rodovia.trim() || null, faixa: form.faixa.trim() || null, sentido: form.sentido || null,
      km_referencia: form.km_referencia.trim() || null,
      estaca_inicial: form.estaca_inicial.trim() || null, estaca_final: form.estaca_final.trim() || null, equipe: form.equipe || null,
      laboratorio: form.laboratorio.trim() || null,
      status_dia: form.status_dia,
      motivo_cancelamento: form.status_dia === "Cancelou" ? form.motivo_cancelamento.trim() || null : null,
      qtd_planejada_cp: trabalhou && planejada > 0 ? planejada : null,
      justificativa_qtd_cp: abaixoDoPlanejado ? form.justificativa_qtd_cp.trim() || null : null,
      qtd_cps: trabalhou ? executadaCp : 0, qtd_pendulos: trabalhou ? qtd(form.qtd_pendulos) : 0, qtd_mancha_areia: trabalhou ? qtd(form.qtd_mancha_areia) : 0,
      extracoes: trabalhou ? cps.map(l => ({ ...l, rodovia: l.rodovia.trim() || form.rodovia.trim(), pista: l.pista.trim() || form.sentido, faixa: l.faixa.trim() || form.faixa.trim() })) : [],
      resultado: trabalhou ? form.resultado : "pendente",
      fotos, observacoes: form.observacoes.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const q = (supabase as any).from("rdo_ensaios_cp");
    const { error } = id
      ? await q.update(payload).eq("id", id).eq("company_id", profile?.company_id)
      : await q.insert({ ...payload, company_id: profile?.company_id, engenheiro_id: user?.id });
    setSalvando(false);
    if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
    setSalvo(true);
    toast({ title: status === "enviado" ? "RDO de Ensaios enviado!" : "Rascunho salvo" });
    setTimeout(() => navigate(id ? "/engenharia/ensaios-cp/historico" : "/engenharia"), 1000);
  };

  if (carregando) return <div className="p-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin" /></div>;

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5 pb-32">
      <div className="flex items-center gap-3">
        <button onClick={goBack} className="p-2 rounded-lg hover:bg-muted" aria-label="Voltar"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1">
          <h1 className="text-lg font-bold">{id ? "Editar RDO de Ensaios de CP" : "RDO de Ensaios de CP"}</h1>
          <p className="text-xs text-muted-foreground">Qualidade — extrações, mancha de areia e pêndulo britânico</p>
        </div>
        <button type="button" onClick={() => navigate("/engenharia/ensaios-cp/historico")} className="text-xs font-semibold text-primary">Lançados</button>
      </div>

      {/* Identificação */}
      <div className={sectionCls}>
        <h2 className="text-sm font-bold">Identificação</h2>
        <div>
          <label className={labelCls}>OGS / Obra *</label>
          <select value={form.ogs_id} onChange={e => set("ogs_id", e.target.value)} className={inputCls}>
            <option value="">Selecione a obra...</option>
            {ogsList.map(o => <option key={o.id} value={o.id}>{o.ogs_number} — {o.client_name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={labelCls}>Data *</label><input type="date" value={form.data} onChange={e => set("data", e.target.value)} className={inputCls} /></div>
          <div>
            <label className={labelCls}>Status *</label>
            <select value={form.status_dia} onChange={e => set("status_dia", e.target.value)} className={inputCls}>
              {STATUS_DIA.map(st => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          {form.status_dia === "Cancelou" && (
            <div className="col-span-2">
              <label className={labelCls}>Motivo do cancelamento *</label>
              <textarea value={form.motivo_cancelamento} onChange={e => set("motivo_cancelamento", e.target.value)} rows={2}
                placeholder="Por que os ensaios foram cancelados?"
                className="w-full rounded-xl border border-border bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-primary/40" />
            </div>
          )}
          <div>
            <label className={labelCls}>Equipe</label>
            <select value={form.equipe} onChange={e => set("equipe", e.target.value)} className={inputCls}>
              <option value="">Selecione a equipe...</option>
              {[...new Set([...equipes, ...(form.equipe ? [form.equipe] : [])])].sort((a, b) => a.localeCompare(b, "pt-BR")).map(eq => <option key={eq} value={eq}>{eq}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Rodovia {form.status_dia === "Trabalhou" && "*"} <span className="font-normal">(endereço da OGS)</span></label>
            <input list="rodovias-ogs" value={form.rodovia} onChange={e => set("rodovia", e.target.value)} className={inputCls} placeholder={form.ogs_id ? "Endereço cadastrado na OGS" : "Selecione a obra primeiro"} />
            <datalist id="rodovias-ogs">{rodoviasOgs.map(r => <option key={r} value={r} />)}</datalist>
          </div>
          <div><label className={labelCls}>Faixa {form.status_dia === "Trabalhou" && "*"}</label><input value={form.faixa} onChange={e => set("faixa", e.target.value)} className={inputCls} placeholder="Ex.: 03" /></div>
          <div>
            <label className={labelCls}>Sentido {form.status_dia === "Trabalhou" && "*"}</label>
            <select value={form.sentido} onChange={e => set("sentido", e.target.value)} className={inputCls}>
              <option value="">Selecione...</option>
              {SENTIDOS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div><label className={labelCls}>Km de referência</label><input value={form.km_referencia} onChange={e => set("km_referencia", e.target.value)} className={inputCls} placeholder="Ex.: 69 e 70" /></div>
          <div><label className={labelCls}>Estaca inicial (de)</label><input value={form.estaca_inicial} onChange={e => set("estaca_inicial", e.target.value)} className={inputCls} placeholder="Ex.: 67+100" /></div>
          <div><label className={labelCls}>Estaca final (para)</label><input value={form.estaca_final} onChange={e => set("estaca_final", e.target.value)} className={inputCls} placeholder="Ex.: 68+000" /></div>
          <div>
            <label className={labelCls}>Laboratório</label>
            <select value={form.laboratorio} onChange={e => set("laboratorio", e.target.value)} className={inputCls}>
              <option value="">Selecione o laboratório...</option>
              {[...new Set([...laboratorios, ...(form.laboratorio ? [form.laboratorio] : [])])].sort((a, b) => a.localeCompare(b, "pt-BR")).map(l => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
        </div>
      </div>

      {/* Programação do dia (CP) */}
      {trabalhou && (
        <div className={sectionCls}>
          <h2 className="text-sm font-bold">Programação do dia</h2>
          <div className="w-48">
            <label className={labelCls}>Quantidade Planejada (CP)</label>
            <input inputMode="numeric" value={form.qtd_planejada_cp} onChange={e => set("qtd_planejada_cp", e.target.value.replace(/\D/g, ""))} className={inputCls} placeholder="Ex.: 10" />
          </div>
          {abaixoDoPlanejado && (
            <div>
              <label className={labelCls}>Por que não atingiu a quantidade planejada? * <span className="font-normal">(executado {executadaCp} de {planejada} CPs)</span></label>
              <textarea value={form.justificativa_qtd_cp} onChange={e => set("justificativa_qtd_cp", e.target.value)} rows={2}
                placeholder="Justifique a diferença entre o planejado e o executado"
                className="w-full rounded-xl border border-border bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-primary/40" />
            </div>
          )}
        </div>
      )}

      {/* Ensaios realizados (somente quantidades) */}
      {trabalhou && (
      <div className={sectionCls}>
        <h2 className="text-sm font-bold">Ensaios realizados</h2>
        <div className="grid grid-cols-3 gap-3">
          <div><label className={labelCls}>Qtd. de CPs</label><input inputMode="numeric" value={form.qtd_cps} onChange={e => { const v = e.target.value.replace(/\D/g, ""); set("qtd_cps", v); setCps(prev => ajustaLinhasCp(prev, qtd(v))); }} className={inputCls} placeholder="0" /></div>
          <div><label className={labelCls}>Qtd. de Pêndulos</label><input inputMode="numeric" value={form.qtd_pendulos} onChange={e => set("qtd_pendulos", e.target.value.replace(/\D/g, ""))} className={inputCls} placeholder="0" /></div>
          <div><label className={labelCls}>Qtd. de Mancha de Areia</label><input inputMode="numeric" value={form.qtd_mancha_areia} onChange={e => set("qtd_mancha_areia", e.target.value.replace(/\D/g, ""))} className={inputCls} placeholder="0" /></div>
        </div>
        {cps.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs font-bold">Corpos de prova — dados de cada CP</p>
            <p className="text-xs text-muted-foreground">Rodovia, pista e faixa seguem a Identificação; o CP seguinte soma 1 e repete a data. Só altere se o CP for diferente.</p>
            {cps.map((l, i) => (
              <div key={i} className="rounded-xl border border-border p-3 bg-muted/20 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div><label className={labelCls}>CP nº *</label><input inputMode="numeric" value={l.numero_cp} onChange={e => setCp(i, { numero_cp: e.target.value })} className={cellCls} /></div>
                <div><label className={labelCls}>Data ex. serviço *</label><input type="date" value={l.data_execucao} onChange={e => setCp(i, { data_execucao: e.target.value })} className={cellCls} /></div>
                <div>
                  <label className={labelCls}>Contra prova?</label>
                  <select value={l.contra_prova} onChange={e => setCp(i, { contra_prova: e.target.value as "Sim" | "Não" })} className={cellCls}>
                    <option value="Não">Não</option><option value="Sim">Sim</option>
                  </select>
                </div>
                <div><label className={labelCls}>Rodovia</label><input value={l.rodovia} onChange={e => setCp(i, { rodovia: e.target.value })} placeholder={form.rodovia} className={cellCls} /></div>
                <div><label className={labelCls}>Pista</label><input value={l.pista} onChange={e => setCp(i, { pista: e.target.value })} placeholder={form.sentido} className={cellCls} /></div>
                <div><label className={labelCls}>Faixa</label><input value={l.faixa} onChange={e => setCp(i, { faixa: e.target.value })} placeholder={form.faixa} className={cellCls} /></div>
                <div><label className={labelCls}>Estaca *</label><input value={l.estaca} onChange={e => setCp(i, { estaca: e.target.value })} placeholder="59+225" className={cellCls} /></div>
                <div>
                  <label className={labelCls}>Posição *</label>
                  <select value={l.posicao} onChange={e => setCp(i, { posicao: e.target.value })} className={cellCls}>
                    <option value="">—</option>{POSICOES_CP.map(pp => <option key={pp} value={pp}>{pp}</option>)}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
        <div>
          <label className={labelCls}>Resultado dos ensaios</label>
          <div className="flex gap-2">
            {[["pendente", "Pendente"], ["aprovado", "Aprovado"], ["reprovado", "Reprovado"]].map(([v, l]) => (
              <button key={v} type="button" onClick={() => set("resultado", v)}
                className={`flex-1 h-11 rounded-xl border text-sm font-semibold ${form.resultado === v
                  ? (v === "aprovado" ? "bg-green-600 text-white border-green-600" : v === "reprovado" ? "bg-red-600 text-white border-red-600" : "bg-primary text-white border-primary")
                  : "bg-background border-border"}`}>{l}</button>
            ))}
          </div>
        </div>
      </div>
      )}

      {/* Fotos + observações */}
      <div className={sectionCls}>
        <h2 className="text-sm font-bold">Fotos dos laudos e observações</h2>
        <div className="flex flex-wrap gap-2">
          {fotos.map((u, i) => (
            <div key={u} className="relative">
              <a href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Laudo ${i + 1}`} className="w-20 h-20 object-cover rounded-lg border" /></a>
              <button type="button" onClick={() => setFotos(p => p.filter(x => x !== u))} className="absolute -top-2 -right-2 bg-red-600 text-white rounded-full w-5 h-5 text-xs" aria-label="Remover foto">×</button>
            </div>
          ))}
          <label className="w-20 h-20 rounded-lg border border-dashed flex flex-col items-center justify-center text-xs text-muted-foreground cursor-pointer">
            {enviandoFoto ? <Loader2 className="w-5 h-5 animate-spin" /> : <><Camera className="w-5 h-5" />Foto</>}
            <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) enviarFoto(f); e.target.value = ""; }} />
          </label>
        </div>
        <textarea value={form.observacoes} onChange={e => set("observacoes", e.target.value)} rows={3} placeholder="Observações (opcional)"
          className="w-full rounded-xl border border-border bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-primary/40" />
      </div>

      <div className="fixed bottom-0 inset-x-0 bg-white border-t border-border p-3 flex gap-3 justify-center">
        <button type="button" disabled={salvando || salvo} onClick={() => handleSalvar("rascunho")}
          className="flex-1 max-w-48 h-12 rounded-xl border border-border font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
          <Save className="w-4 h-4" /> Salvar rascunho
        </button>
        <button type="button" disabled={salvando || salvo} onClick={() => handleSalvar("enviado")}
          className="flex-1 max-w-48 h-12 rounded-xl bg-primary text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : salvo ? <CheckCircle2 className="w-4 h-4" /> : null} Enviar RDO
        </button>
      </div>
    </div>
  );
}
