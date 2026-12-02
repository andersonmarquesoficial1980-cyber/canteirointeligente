import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save, Loader2, CheckCircle2, Plus, Trash2, Camera, Copy } from "lucide-react";
import { loadEngineeringPlants } from "@/lib/engineeringPlants";
import { loadRdoTecnicoTeams } from "@/lib/rdoTecnicoTeams";
import {
  POSICOES, SENTIDOS, calcEnsaio, getEnsaiosCpError, novaExtracao, novoEnsaio, num,
  type EnsaioManchaPendulo, type ExtracaoCp,
} from "@/lib/rdoEnsaiosCp";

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
  const [usinas, setUsinas] = useState<string[]>([]);
  const [equipes, setEquipes] = useState<string[]>([]);
  const [laboratorios, setLaboratorios] = useState<string[]>([]);
  const [rodoviasOgs, setRodoviasOgs] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const [carregando, setCarregando] = useState(!!id);

  const [form, setForm] = useState({
    ogs_id: "", data: hoje, rodovia: "", faixa: "", sentido: "", km_referencia: "", estaca_inicial: "", estaca_final: "", equipe: "",
    laboratorio: "", volume_areia_cm3: "25",
    extracoes_finalizadas: false, ensaios_finalizados: false, resultado: "pendente", observacoes: "",
  });
  const [extracoes, setExtracoes] = useState<ExtracaoCp[]>([]);
  const [ensaios, setEnsaios] = useState<EnsaioManchaPendulo[]>([]);
  const [fotos, setFotos] = useState<string[]>([]);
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
      try { setUsinas(await loadEngineeringPlants()); } catch { /* usina fica texto livre */ }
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
            volume_areia_cm3: data.volume_areia_cm3 != null ? String(data.volume_areia_cm3) : "25",
            extracoes_finalizadas: !!data.extracoes_finalizadas, ensaios_finalizados: !!data.ensaios_finalizados,
            resultado: data.resultado || "pendente", observacoes: data.observacoes || "",
          });
          setExtracoes((data.extracoes || []).map((x: any) => novaExtracao(x)));
          setEnsaios((data.ensaios || []).map((x: any) => novoEnsaio(x)));
          setFotos(data.fotos || []);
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
  const volume = num(form.volume_areia_cm3) ?? 25;
  const calc = useMemo(() => ensaios.map(e => calcEnsaio(e, volume)), [ensaios, volume]);

  // --- Extrações ---
  const addExtracao = () => setExtracoes(prev => {
    const ult = prev[prev.length - 1];
    if (!ult) return [novaExtracao({ rodovia: form.rodovia, pista_faixa: [form.faixa, form.sentido].filter(Boolean).join(" ") })];
    const prox = /^\d+$/.test(ult.numero_cp.trim()) ? String(Number(ult.numero_cp) + 1) : "";
    // repete o que o laboratório marca com aspas (ditto): datas, rodovia, faixa, espessura, massa, usina
    return [...prev, novaExtracao({ ...ult, numero_cp: prox, km_extracao: "", eixo_bordo: "" })];
  });
  const setExt = (i: number, k: keyof ExtracaoCp, v: string) => setExtracoes(p => p.map((x, j) => j === i ? { ...x, [k]: v } : x));

  // --- Ensaios ---
  const addEnsaio = () => setEnsaios(prev => {
    const ult = prev[prev.length - 1];
    const pos = POSICOES[prev.length % 3];
    return [...prev, novoEnsaio({
      km: ult?.km ?? "", posicao: pos, data_ensaio: ult?.data_ensaio ?? "", data_aplicacao: ult?.data_aplicacao ?? "",
      temp_ar: ult?.temp_ar ?? "", temp_agua: ult?.temp_agua ?? "", temp_pav: ult?.temp_pav ?? "",
    })];
  });
  const setEns = (i: number, patch: Partial<EnsaioManchaPendulo>) => setEnsaios(p => p.map((x, j) => j === i ? { ...x, ...patch } : x));
  const setDiam = (i: number, d: number, v: string) => setEnsaios(p => p.map((x, j) => {
    if (j !== i) return x; const diam = [...x.diam] as EnsaioManchaPendulo["diam"]; diam[d] = v; return { ...x, diam };
  }));
  const setPend = (i: number, d: number, v: string) => setEnsaios(p => p.map((x, j) => {
    if (j !== i) return x; const pend = [...x.pend] as EnsaioManchaPendulo["pend"]; pend[d] = v; return { ...x, pend };
  }));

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
    const erro = getEnsaiosCpError({ ...form, extracoes, ensaios }, status);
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
      volume_areia_cm3: volume,
      extracoes_finalizadas: form.extracoes_finalizadas, ensaios_finalizados: form.ensaios_finalizados,
      resultado: form.ensaios_finalizados || ensaios.length > 0 ? form.resultado : "pendente",
      extracoes, ensaios, fotos, observacoes: form.observacoes.trim() || null,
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
            <label className={labelCls}>Equipe</label>
            <select value={form.equipe} onChange={e => set("equipe", e.target.value)} className={inputCls}>
              <option value="">Selecione a equipe...</option>
              {[...new Set([...equipes, ...(form.equipe ? [form.equipe] : [])])].sort((a, b) => a.localeCompare(b, "pt-BR")).map(eq => <option key={eq} value={eq}>{eq}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Rodovia * <span className="font-normal">(endereço da OGS)</span></label>
            <input list="rodovias-ogs" value={form.rodovia} onChange={e => set("rodovia", e.target.value)} className={inputCls} placeholder={form.ogs_id ? "Endereço cadastrado na OGS" : "Selecione a obra primeiro"} />
            <datalist id="rodovias-ogs">{rodoviasOgs.map(r => <option key={r} value={r} />)}</datalist>
          </div>
          <div><label className={labelCls}>Faixa *</label><input value={form.faixa} onChange={e => set("faixa", e.target.value)} className={inputCls} placeholder="Ex.: 03" /></div>
          <div>
            <label className={labelCls}>Sentido *</label>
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

      {/* Extrações */}
      <div className={sectionCls}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">Protocolo de entrega de corpos de prova (CBUQ) — {extracoes.length} CP(s)</h2>
          <button type="button" onClick={addExtracao} className="flex items-center gap-1 text-xs font-semibold text-primary"><Plus className="w-4 h-4" /> Adicionar CP</button>
        </div>
        <p className="text-xs text-muted-foreground">Ao adicionar, o CP repete datas, rodovia, segmento, espessura, massa e usina do anterior e soma 1 no número.</p>
        <datalist id="usinas-cp">{usinas.map(u => <option key={u} value={u} />)}</datalist>
        {extracoes.map((x, i) => (
          <div key={i} className="rounded-xl border border-border p-3 space-y-2 bg-muted/20">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">CP {x.numero_cp || i + 1}</span>
              <button type="button" onClick={() => setExtracoes(p => p.filter((_, j) => j !== i))} className="text-red-600 p-1" aria-label={`Remover CP ${i + 1}`}><Trash2 className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div><label className={labelCls}>Nº do CP *</label><input value={x.numero_cp} onChange={e => setExt(i, "numero_cp", e.target.value)} className={cellCls} /></div>
              <div><label className={labelCls}>Data extração</label><input type="date" value={x.data_extracao} onChange={e => setExt(i, "data_extracao", e.target.value)} className={cellCls} /></div>
              <div><label className={labelCls}>Data execução serviço</label><input type="date" value={x.data_execucao} onChange={e => setExt(i, "data_execucao", e.target.value)} className={cellCls} /></div>
              <div><label className={labelCls}>Rodovia</label><input value={x.rodovia} onChange={e => setExt(i, "rodovia", e.target.value)} className={cellCls} /></div>
              <div><label className={labelCls}>Segmento do pano</label><input value={x.segmento_pano} onChange={e => setExt(i, "segmento_pano", e.target.value)} className={cellCls} placeholder="69+075 a 69+159" /></div>
              <div><label className={labelCls}>Km de extração *</label><input value={x.km_extracao} onChange={e => setExt(i, "km_extracao", e.target.value)} className={cellCls} placeholder="69+144" /></div>
              <div><label className={labelCls}>Pista / Faixa</label><input value={x.pista_faixa} onChange={e => setExt(i, "pista_faixa", e.target.value)} className={cellCls} placeholder="Oeste 03" /></div>
              <div>
                <label className={labelCls}>Eixo / Bordo</label>
                <select value={x.eixo_bordo} onChange={e => setExt(i, "eixo_bordo", e.target.value)} className={cellCls}>
                  <option value="">—</option>{POSICOES.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div><label className={labelCls}>Espessura projeto (m)</label><input inputMode="decimal" value={x.espessura_projeto} onChange={e => setExt(i, "espessura_projeto", e.target.value)} className={cellCls} placeholder="0,05" /></div>
              <div className="col-span-2"><label className={labelCls}>Tipo de massa asfáltica</label><input value={x.tipo_massa} onChange={e => setExt(i, "tipo_massa", e.target.value)} className={cellCls} placeholder="CBUQ EGL 16-19" /></div>
              <div><label className={labelCls}>Usina fornecedora</label><input list="usinas-cp" value={x.usina} onChange={e => setExt(i, "usina", e.target.value)} className={cellCls} /></div>
            </div>
          </div>
        ))}
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={form.extracoes_finalizadas} onChange={e => set("extracoes_finalizadas", e.target.checked)} className="w-4 h-4" />
          Extrações finalizadas
        </label>
      </div>

      {/* Mancha de areia / pêndulo */}
      <div className={sectionCls}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">Mancha de areia e pêndulo britânico — {ensaios.length} ponto(s)</h2>
          <button type="button" onClick={addEnsaio} className="flex items-center gap-1 text-xs font-semibold text-primary"><Plus className="w-4 h-4" /> Adicionar ponto</button>
        </div>
        <div className="w-40">
          <label className={labelCls}>Volume de areia (cm³)</label>
          <input inputMode="decimal" value={form.volume_areia_cm3} onChange={e => set("volume_areia_cm3", e.target.value)} className={cellCls} />
        </div>
        <p className="text-xs text-muted-foreground">Média, área, HS, VRD e classificações são calculados automaticamente, como na planilha do laboratório.</p>
        {ensaios.map((e, i) => {
          const c = calc[i];
          return (
            <div key={i} className="rounded-xl border border-border p-3 space-y-3 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">Ponto {i + 1}{e.km ? ` — km ${e.km}` : ""}</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setEnsaios(p => [...p.slice(0, i + 1), { ...p[i], diam: ["", "", "", ""], pend: ["", "", "", "", ""], correcao: "" }, ...p.slice(i + 1)])} className="text-primary p-1" aria-label={`Duplicar ponto ${i + 1}`} title="Duplicar (mesmo km/datas/temperaturas)"><Copy className="w-4 h-4" /></button>
                  <button type="button" onClick={() => setEnsaios(p => p.filter((_, j) => j !== i))} className="text-red-600 p-1" aria-label={`Remover ponto ${i + 1}`}><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div><label className={labelCls}>Km</label><input value={e.km} onChange={ev => setEns(i, { km: ev.target.value })} className={cellCls} placeholder="67+935" /></div>
                <div>
                  <label className={labelCls}>Posição *</label>
                  <select value={e.posicao} onChange={ev => setEns(i, { posicao: ev.target.value })} className={cellCls}>
                    <option value="">—</option>{POSICOES.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <p className="text-xs font-bold mb-1">Mancha de areia — diâmetros (cm)</p>
                <div className="grid grid-cols-4 gap-2">
                  {e.diam.map((d, k) => (
                    <div key={k}><label className={labelCls}>Diâm {k + 1}</label>
                      <input inputMode="decimal" value={d} onChange={ev => setDiam(i, k, ev.target.value)} className={cellCls} /></div>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-2 mt-2 text-xs">
                  <div className="rounded-lg bg-white border p-2"><span className="text-muted-foreground">Média (cm)</span><p className="font-bold">{c.media ?? "—"}</p></div>
                  <div className="rounded-lg bg-white border p-2"><span className="text-muted-foreground">Área (cm²)</span><p className="font-bold">{c.area?.toFixed(1).replace(".", ",") ?? "—"}</p></div>
                  <div className="rounded-lg bg-white border p-2"><span className="text-muted-foreground">HS (mm)</span><p className="font-bold">{c.hs?.toFixed(2).replace(".", ",") ?? "—"}</p></div>
                  <div className="rounded-lg bg-white border p-2"><span className="text-muted-foreground">Classif.</span><p className="font-bold">{c.classHS || "—"}</p></div>
                </div>
              </div>

              <div>
                <p className="text-xs font-bold mb-1">Pêndulo britânico (VRD) — 5 leituras</p>
                <div className="grid grid-cols-5 gap-2">
                  {e.pend.map((p, k) => (
                    <div key={k}><label className={labelCls}>{k + 1}</label>
                      <input inputMode="numeric" value={p} onChange={ev => setPend(i, k, ev.target.value)} className={cellCls} /></div>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-2 mt-2 text-xs">
                  <div className="rounded-lg bg-white border p-2"><span className="text-muted-foreground">Média</span><p className="font-bold">{c.mediaPend ?? "—"}</p></div>
                  <div><label className={labelCls}>Correção</label><input inputMode="decimal" value={e.correcao} onChange={ev => setEns(i, { correcao: ev.target.value })} className={cellCls} /></div>
                  <div className="rounded-lg bg-white border p-2"><span className="text-muted-foreground">VRD</span><p className="font-bold">{c.vrd ?? "—"}</p></div>
                  <div className="rounded-lg bg-white border p-2"><span className="text-muted-foreground">Classif.</span><p className="font-bold">{c.classVRD || "—"}</p></div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div><label className={labelCls}>Data do ensaio</label><input type="date" value={e.data_ensaio} onChange={ev => setEns(i, { data_ensaio: ev.target.value })} className={cellCls} /></div>
                <div><label className={labelCls}>Data aplicação</label><input type="date" value={e.data_aplicacao} onChange={ev => setEns(i, { data_aplicacao: ev.target.value })} className={cellCls} /></div>
                <div><label className={labelCls}>Temp. ar (°C)</label><input inputMode="decimal" value={e.temp_ar} onChange={ev => setEns(i, { temp_ar: ev.target.value })} className={cellCls} /></div>
                <div><label className={labelCls}>Temp. água (°C)</label><input inputMode="decimal" value={e.temp_agua} onChange={ev => setEns(i, { temp_agua: ev.target.value })} className={cellCls} /></div>
                <div><label className={labelCls}>Temp. pavim. (°C)</label><input inputMode="decimal" value={e.temp_pav} onChange={ev => setEns(i, { temp_pav: ev.target.value })} className={cellCls} /></div>
              </div>
            </div>
          );
        })}
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={form.ensaios_finalizados} onChange={e => set("ensaios_finalizados", e.target.checked)} className="w-4 h-4" />
          Ensaios finalizados
        </label>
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
