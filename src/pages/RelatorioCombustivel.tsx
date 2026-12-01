import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Loader2, Copy } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ExportButton } from "@/components/ui/export-button";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSmartBack } from "@/hooks/useSmartBack";
import { fmtNum } from "@/lib/fmt";
import { parseLitros } from "@/lib/tanqueAbastecimento";
import {
  ORIGENS, ORIGEM_LABEL, origemOf, ogsNum, consumoMedio, entradasPorMes, resumoChecklists, resumoEntradas, resumoTexto,
  saidasPorDia, terceirosPorPlaca, topPor, totaisPorOrigem, variacoesPreco,
  type AfericaoRow, type ChecklistResumo, type EntradaRow, type SaidaRow,
} from "@/lib/combustivelAgg";

type Aba = "dashboard" | "consulta" | "extrato" | "pendentes";
interface ExtratoLinha { id: string; ts: string; data: string; hora: string; tipo: "entrada" | "saida"; litros: number; ref: string; saldoApos: number }
const TIPOS = [
  { v: "saidas", l: "Saídas (todas as origens)" }, { v: "tanque", l: "Saída de Combustível — Tanque" },
  { v: "comboio", l: "Saída de Combustível — Comboio" }, { v: "terceiros", l: "Saída de Combustível — Terceiros" },
  { v: "entradas", l: "Entradas de combustível" }, { v: "chk_area", l: "Checklist — Área de Abastecimento" },
  { v: "chk_comboio", l: "Checklist — Comboio" }, { v: "afericoes", l: "Aferições" },
] as const;
const CORES: Record<string, string> = { tanque: "#d97706", comboio: "#2563eb", terceiros: "#db2777", posto: "#16a34a", shelbox: "#7c3aed", manual: "#6b7280" };

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const addDias = (iso: string, d: number) => { const x = new Date(`${iso}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const fmtData = (d: string) => d.split("-").reverse().join("/");
const brl = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

/** Lê todas as páginas (limite do PostgREST) com ordenação estável. */
async function lerTudo<T>(montar: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await montar(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if ((data?.length || 0) < 1000) break;
  }
  return out;
}

function Kpi({ titulo, valor, sub }: { titulo: string; valor: string; sub?: string }) {
  return (
    <div className="bg-card border rounded-2xl p-3">
      <p className="text-[11px] text-muted-foreground font-semibold uppercase">{titulo}</p>
      <p className="text-lg font-bold">{valor}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Grafico({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <div className="bg-card border rounded-2xl p-3"><p className="text-xs font-bold uppercase text-muted-foreground mb-2">{titulo}</p><div className="h-64">{children}</div></div>;
}

function BarrasHorizontais({ dados }: { dados: { nome: string; litros: number }[] }) {
  if (dados.length === 0) return <p className="text-xs text-muted-foreground">Sem dados no período.</p>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={dados} layout="vertical" margin={{ left: 20 }}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis type="number" /><YAxis type="category" dataKey="nome" width={90} tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v: number) => `${fmtNum(v, 2)} L`} />
        <Bar dataKey="litros" fill="#2563eb" />
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function RelatorioCombustivel() {
  const goBack = useSmartBack("/relatorios");
  const navigate = useNavigate();
  const { profile } = useUserProfile();
  const companyId = (profile as any)?.company_id || null;

  const [aba, setAba] = useState<Aba>("dashboard");
  const hoje = hojeSP();
  const [ini, setIni] = useState(`${hoje.slice(0, 8)}01`);
  const [fim, setFim] = useState(hoje);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [saidas, setSaidas] = useState<SaidaRow[]>([]);
  const [entradas, setEntradas] = useState<EntradaRow[]>([]);
  const [afericoes, setAfericoes] = useState<AfericaoRow[]>([]);
  const [chkArea, setChkArea] = useState<(ChecklistResumo & { turno: string; resp: string })[]>([]);
  const [chkComboio, setChkComboio] = useState<(ChecklistResumo & { turno: string; resp: string })[]>([]);
  const [saldoTanque, setSaldoTanque] = useState<number | null>(null);
  const [pendentes, setPendentes] = useState<EntradaRow[]>([]);
  const [valoresPend, setValoresPend] = useState<Record<string, string>>({});

  const [comboios, setComboios] = useState<{ frota: string; saldo: number }[]>([]);
  const [comboioSel, setComboioSel] = useState("");
  const [extrato, setExtrato] = useState<ExtratoLinha[]>([]);
  const [extratoLoading, setExtratoLoading] = useState(false);

  const [tipo, setTipo] = useState<(typeof TIPOS)[number]["v"]>("saidas");
  const [busca, setBusca] = useState("");

  const carregar = useCallback(async () => {
    if (!companyId || !ini || !fim) return;
    setLoading(true); setErro(null);
    try {
      const sb = supabase as any;
      const [s, e, a, ca, cc, sal, pend] = await Promise.all([
        lerTudo<SaidaRow>((f, t) => sb.from("abastecimentos").select("id,data,hora,litros,fonte,equipment_fleet,equipment_type,horimetro,km_odometro,ogs,fornecedor,lubrificador,autorizado_por,terceiro_placa,terceiro_modelo,comboio_fleet").eq("company_id", companyId).gte("data", ini).lte("data", fim).order("data", { ascending: false }).order("id").range(f, t)),
        lerTudo<EntradaRow>((f, t) => sb.from("abastecimento_tanque_entradas").select("id,data,hora,litros,valor_unitario,valor_total,fornecedor,nfe").eq("company_id", companyId).gte("data", ini).lte("data", fim).order("data", { ascending: false }).order("id").range(f, t)),
        lerTudo<AfericaoRow>((f, t) => sb.from("abastecimento_tanque_afericoes").select("id,data,hora,saldo_sistema,litros_medido,diferenca").eq("company_id", companyId).gte("data", ini).lte("data", fim).order("data", { ascending: false }).order("id").range(f, t)),
        lerTudo<any>((f, t) => sb.from("abastecimento_area_checklists").select("id,date,period,responsavel_name,status_final,abastecimento_area_checklist_entries(status)").eq("company_id", companyId).gte("date", ini).lte("date", fim).order("date", { ascending: false }).order("id").range(f, t)),
        lerTudo<any>((f, t) => sb.from("equipment_preop_checklists").select("id,date,period,equipment_fleet,operator_name,equipment_preop_checklist_entries(status)").eq("company_id", companyId).is("anulado_em", null).eq("truck_type", "Comboio").gte("date", ini).lte("date", fim).order("date", { ascending: false }).order("id").range(f, t)),
        sb.from("abastecimento_tanque_saldos").select("saldo_atual").eq("company_id", companyId).limit(1),
        sb.from("abastecimento_tanque_entradas").select("id,data,hora,litros,valor_unitario,valor_total,fornecedor,nfe").eq("company_id", companyId).is("valor_unitario", null).order("data", { ascending: false }).limit(500),
      ]);
      setSaidas(s.map((r) => ({ ...r, litros: Number(r.litros) })));
      setEntradas(e.map((r) => ({ ...r, litros: Number(r.litros), valor_unitario: r.valor_unitario == null ? null : Number(r.valor_unitario), valor_total: r.valor_total == null ? null : Number(r.valor_total) })));
      setAfericoes(a.map((r) => ({ ...r, saldo_sistema: Number(r.saldo_sistema), litros_medido: Number(r.litros_medido), diferenca: Number(r.diferenca) })));
      const conv = (rows: any[], emb: string, ref: (r: any) => string) => rows.map((r) => {
        const itens: { status: string }[] = r[emb] || [];
        return { id: r.id, data: r.date, ref: ref(r), turno: r.period, resp: r.responsavel_name || r.operator_name || "—", naoConforme: itens.some((i) => i.status === "nao_ok") || r.status_final === "nao_conforme" };
      });
      setChkArea(conv(ca, "abastecimento_area_checklist_entries", () => "Área de Abastecimento"));
      setChkComboio(conv(cc, "equipment_preop_checklist_entries", (r) => r.equipment_fleet));
      setSaldoTanque(sal.data?.[0]?.saldo_atual == null ? null : Number(sal.data[0].saldo_atual));
      setPendentes((pend.data || []).map((r: any) => ({ ...r, litros: Number(r.litros) })));
    } catch (err: any) {
      console.error("[RelatorioCombustivel]", err);
      setErro(err?.message || "Falha ao carregar os dados.");
    } finally {
      setLoading(false);
    }
  }, [companyId, ini, fim]);

  useEffect(() => { void carregar(); }, [carregar]);

  useEffect(() => {
    if (!companyId) return;
    (supabase as any).from("comboio_saldo").select("comboio_fleet,saldo_atual").eq("company_id", companyId).order("comboio_fleet")
      .then(({ data }: any) => {
        const l = (data || []).map((r: any) => ({ frota: r.comboio_fleet, saldo: Number(r.saldo_atual) }));
        setComboios(l);
        setComboioSel((c) => c || l[0]?.frota || "");
      });
  }, [companyId]);

  // Extrato: saldo de cada movimento calculado de trás para frente a partir do saldo atual (histórico completo; período só filtra a exibição).
  useEffect(() => {
    if (aba !== "extrato" || !companyId || !comboioSel) return;
    let cancelado = false;
    setExtratoLoading(true);
    (async () => {
      try {
        const sb = supabase as any;
        const [repo, abast] = await Promise.all([
          lerTudo<any>((f, t) => sb.from("comboio_reposicoes").select("id,data,hora,litros,fornecedor,lubrificador,created_at").eq("company_id", companyId).eq("comboio_fleet", comboioSel).order("data", { ascending: false }).order("id").range(f, t)),
          lerTudo<any>((f, t) => sb.from("abastecimentos").select("id,data,hora,litros,equipment_fleet,ogs,created_at").eq("company_id", companyId).eq("fonte", "comboio").eq("comboio_fleet", comboioSel).order("data", { ascending: false }).order("id").range(f, t)),
        ]);
        const saldo = comboios.find((c) => c.frota === comboioSel)?.saldo ?? 0;
        const ts = (r: any) => `${r.data || ""}T${r.hora || (r.created_at ? new Date(r.created_at).toTimeString().slice(0, 5) : "00:00")}`;
        const ev = [
          ...repo.map((r) => ({ id: `r${r.id}`, ts: ts(r), data: r.data, hora: r.hora || "", tipo: "entrada" as const, litros: Number(r.litros) || 0, ref: `Carga${r.fornecedor ? ` · ${r.fornecedor}` : ""}${r.lubrificador ? ` · ${r.lubrificador}` : ""}` })),
          ...abast.map((r) => ({ id: `a${r.id}`, ts: ts(r), data: r.data, hora: r.hora || "", tipo: "saida" as const, litros: Number(r.litros) || 0, ref: `${r.equipment_fleet || "—"}${r.ogs ? ` · OGS ${ogsNum(r.ogs)}` : ""}` })),
        ].sort((a, b) => b.ts.localeCompare(a.ts));
        let corrente = saldo;
        const linhas = ev.map((e) => { const l = { ...e, saldoApos: Math.round(corrente * 100) / 100 }; corrente -= e.tipo === "entrada" ? e.litros : -e.litros; return l; });
        if (!cancelado) setExtrato(linhas);
      } catch (err: any) { if (!cancelado) setErro(err?.message || "Falha ao carregar o extrato."); }
      finally { if (!cancelado) setExtratoLoading(false); }
    })();
    return () => { cancelado = true; };
  }, [aba, companyId, comboioSel, comboios]);

  const porOrigem = useMemo(() => totaisPorOrigem(saidas), [saidas]);
  const resEnt = useMemo(() => resumoEntradas(entradas), [entradas]);
  const consumo = useMemo(() => consumoMedio(saidas), [saidas]);
  const terceiros = useMemo(() => terceirosPorPlaca(saidas), [saidas]);
  const variacoes = useMemo(() => variacoesPreco(entradas), [entradas]);
  const rArea = useMemo(() => resumoChecklists(chkArea), [chkArea]);
  const rComboio = useMemo(() => resumoChecklists(chkComboio), [chkComboio]);
  const origensComDado = ORIGENS.filter((o) => porOrigem[o]);
  const totalSaidas = Object.values(porOrigem).reduce((a, b) => a + b, 0);
  const chkComboioPorEquip = useMemo(() => {
    const m = new Map<string, { frota: string; total: number; nc: number }>();
    for (const c of chkComboio) { const x = m.get(c.ref) || { frota: c.ref, total: 0, nc: 0 }; x.total += 1; if (c.naoConforme) x.nc += 1; m.set(c.ref, x); }
    return [...m.values()];
  }, [chkComboio]);

  // ── Consulta ──
  const linhasConsulta = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const casa = (...c: (string | null | undefined)[]) => !q || c.some((x) => (x || "").toLowerCase().includes(q));
    if (tipo === "entradas") return { cols: ["Data/Hora", "Fornecedor", "NFe", "Quantidade (L)", "Valor unit.", "Total"], rows: entradas.filter((e) => casa(e.fornecedor, e.nfe)).map((e) => [`${fmtData(e.data)} ${e.hora || ""}`, e.fornecedor || "—", e.nfe || "—", fmtNum(e.litros, 2), brl(e.valor_unitario), brl(e.valor_total)]) };
    if (tipo === "afericoes") return { cols: ["Data/Hora", "Saldo do sistema (L)", "Aferido (L)", "Diferença (L)"], rows: afericoes.map((a) => [`${fmtData(a.data)} ${a.hora || ""}`, fmtNum(a.saldo_sistema, 2), fmtNum(a.litros_medido, 2), fmtNum(a.diferenca, 2)]) };
    if (tipo === "chk_area" || tipo === "chk_comboio") {
      const lista = tipo === "chk_area" ? chkArea : chkComboio;
      return { cols: ["Data", "Turno", "Referência", "Responsável", "Resultado"], rows: lista.filter((c) => casa(c.ref, c.resp)).map((c) => [fmtData(c.data), c.turno, c.ref, c.resp, c.naoConforme ? "NÃO CONFORME" : "CONFORME"]) };
    }
    const base = tipo === "saidas" ? saidas : saidas.filter((r) => origemOf(r) === tipo);
    return {
      cols: ["Data/Hora", "Origem", "Equipamento / Placa", "Medidor", "OGS", "Quantidade (L)", "Lubrificador", "Encarregado"],
      rows: base.filter((r) => casa(r.equipment_fleet, r.terceiro_placa, r.autorizado_por, r.ogs, r.lubrificador)).map((r) => [
        `${fmtData(r.data)} ${r.hora || ""}`, ORIGEM_LABEL[origemOf(r)] || origemOf(r), r.terceiro_placa || r.equipment_fleet || "—",
        r.horimetro ? `${fmtNum(r.horimetro)} h` : r.km_odometro ? `${fmtNum(r.km_odometro)} km` : "—", ogsNum(r.ogs), fmtNum(Number(r.litros), 2), r.lubrificador || "—", r.autorizado_por || "—",
      ]),
    };
  }, [tipo, busca, saidas, entradas, afericoes, chkArea, chkComboio]);

  function exportarCsv() {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = "\uFEFF" + [linhasConsulta.cols, ...linhasConsulta.rows].map((l) => l.map(esc).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `combustivel_${tipo}_${ini}_${fim}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function salvarValor(e: EntradaRow) {
    const v = parseLitros(valoresPend[e.id]);
    if (v == null || Number.isNaN(v) || v <= 0) { toast.error("Informe um valor unitário válido (ex.: 5,89)."); return; }
    const { error } = await (supabase as any).from("abastecimento_tanque_entradas").update({ valor_unitario: v }).eq("id", e.id);
    if (error) { toast.error(`Não foi possível salvar: ${error.message}`); return; }
    toast.success("Valor unitário registrado.");
    setValoresPend((p) => { const n = { ...p }; delete n[e.id]; return n; });
    void carregar();
  }

  const preset = (dias: number | "mes" | "ano") => {
    setFim(hoje);
    setIni(dias === "mes" ? `${hoje.slice(0, 8)}01` : dias === "ano" ? `${hoje.slice(0, 4)}-01-01` : addDias(hoje, -dias));
  };

  return (
    <div className="min-h-screen bg-[hsl(210_20%_98%)]">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">Combustível</p>
          <p className="text-[11px] text-primary-foreground/80">Dashboard, consulta e valores pendentes</p>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-card border rounded-2xl p-3 flex flex-wrap items-end gap-2">
          <div><span className="rdo-label">De</span><Input type="date" value={ini} onChange={(e) => setIni(e.target.value)} className="h-10 rounded-xl" /></div>
          <div><span className="rdo-label">Até</span><Input type="date" value={fim} onChange={(e) => setFim(e.target.value)} className="h-10 rounded-xl" /></div>
          {([["Mês atual", "mes"], ["90 dias", 90], ["Ano", "ano"]] as const).map(([l, v]) => <Button key={l} variant="outline" size="sm" onClick={() => preset(v as any)}>{l}</Button>)}
          {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        </div>
        {erro && <p className="text-sm text-red-600 font-semibold">Erro ao carregar: {erro}</p>}

        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {([["dashboard", "📊 Resumo"], ["consulta", "🔎 Lançamentos"], ["extrato", "📒 Extrato do comboio"], ["pendentes", `💲 Valores pendentes${pendentes.length ? ` (${pendentes.length})` : ""}`]] as const).map(([id, l]) => (
            <button key={id} onClick={() => setAba(id)} className={`min-h-11 rounded-xl border text-xs font-display font-bold ${aba === id ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>{l}</button>
          ))}
        </div>

        {aba === "dashboard" && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <Button variant="outline" size="sm" className="gap-2" onClick={() => { void navigator.clipboard.writeText(resumoTexto({ ini, fim, porOrigem, entradas: resEnt, saldo: saldoTanque })); toast.success("Resumo copiado. Cole no WhatsApp."); }}>
                <Copy className="w-4 h-4" /> Copiar resumo para WhatsApp
              </Button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <Kpi titulo="🛢️ Entradas (L)" valor={fmtNum(resEnt.litros, 2)} />
              <Kpi titulo="💰 Valor total das entradas" valor={brl(resEnt.valorTotal)} sub={resEnt.pendentes ? `${resEnt.pendentes} entrada(s) sem valor` : undefined} />
              <Kpi titulo="⛽ Saídas (L)" valor={fmtNum(totalSaidas, 2)} />
              <Kpi titulo="💧 Saldo do tanque agora (L)" valor={saldoTanque == null ? "—" : fmtNum(saldoTanque, 2)} sub="Saldo atual, não do período" />
              <Kpi titulo="🏷️ Preço médio (R$/L)" valor={brl(resEnt.precoMedio)} />
              <Kpi titulo="✅ Checklist Área (conf. / não conf.)" valor={`${rArea.conformes} / ${rArea.naoConformes}`} />
              <Kpi titulo="📋 Checklist Comboio (conf. / não conf.)" valor={`${rComboio.conformes} / ${rComboio.naoConformes}`} />
              <Kpi titulo="📏 Última aferição · diferença (L)" valor={afericoes[0] ? fmtNum(afericoes[0].diferenca, 2) : "—"} sub={afericoes[0] ? fmtData(afericoes[0].data) : undefined} />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
              {ORIGENS.map((o) => <Kpi key={o} titulo={`Saída — ${ORIGEM_LABEL[o]} (L)`} valor={fmtNum(porOrigem[o] || 0, 2)} />)}
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              <Grafico titulo="Saídas por dia e origem (L)">
                {saidas.length === 0 ? <p className="text-xs text-muted-foreground">Sem dados no período.</p> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={saidasPorDia(saidas).map((d) => ({ ...d, data: fmtData(String(d.data)).slice(0, 5) }))}>
                      <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="data" tick={{ fontSize: 10 }} /><YAxis /><Tooltip /><Legend />
                      {origensComDado.map((o) => <Bar key={o} dataKey={o} name={ORIGEM_LABEL[o]} stackId="a" fill={CORES[o]} />)}
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </Grafico>
              <Grafico titulo="Entradas x saídas do tanque por mês (L)">
                {entradas.length + saidas.length === 0 ? <p className="text-xs text-muted-foreground">Sem dados no período.</p> : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={entradasPorMes(entradas, saidas)}>
                      <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="mes" /><YAxis /><Tooltip /><Legend />
                      <Bar dataKey="entradas" name="Entradas" fill="#16a34a" /><Bar dataKey="saidas" name="Saídas (tanque + terceiros)" fill="#d97706" />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </Grafico>
              <Grafico titulo="Consumo por equipamento (L)"><BarrasHorizontais dados={topPor(saidas.filter((r) => origemOf(r) !== "terceiros"), (r) => r.equipment_fleet || "—", (r) => Number(r.litros) || 0)} /></Grafico>
              <Grafico titulo="Consumo por OGS (L)"><BarrasHorizontais dados={topPor(saidas, (r) => ogsNum(r.ogs), (r) => Number(r.litros) || 0)} /></Grafico>
              <Grafico titulo="Fornecedores de combustível (L comprados)"><BarrasHorizontais dados={topPor(entradas, (e) => e.fornecedor || "Sem fornecedor", (e) => e.litros)} /></Grafico>
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
                <p className="text-xs font-bold uppercase text-muted-foreground mb-2">Consumo médio por equipamento</p>
                <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Equipamento</th><th>Abast.</th><th>Litros</th><th>Δ medidor</th><th>L por h/km</th></tr></thead>
                  <tbody>{consumo.map((c) => <tr key={c.frota} className="border-t"><td>{c.frota}</td><td>{c.abastecimentos}</td><td>{fmtNum(c.litros, 2)}</td><td>{c.delta ? `${fmtNum(c.delta)} ${c.unidade}` : "—"}</td><td>{c.consumo == null ? "—" : fmtNum(c.consumo, 2)}</td></tr>)}</tbody></table>
                <p className="text-[11px] text-muted-foreground mt-2">Litros após o 1º abastecimento ÷ diferença do horímetro/odômetro no período. Exige 2+ abastecimentos com medidor.</p>
              </div>
              <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
                <p className="text-xs font-bold uppercase text-muted-foreground mb-2">Abastecimento de terceiros</p>
                {terceiros.length === 0 ? <p className="text-xs text-muted-foreground">Sem abastecimento de terceiros no período.</p> : (
                  <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Placa</th><th>Modelo</th><th>Abast.</th><th>Litros</th></tr></thead>
                    <tbody>{terceiros.map((t) => <tr key={t.placa} className="border-t"><td>{t.placa}</td><td>{t.modelo}</td><td>{t.abastecimentos}</td><td>{fmtNum(t.litros, 2)}</td></tr>)}</tbody></table>
                )}
              </div>
              <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
                <p className="text-xs font-bold uppercase text-muted-foreground mb-2">Checklist — Comboio por equipamento</p>
                {chkComboioPorEquip.length === 0 ? <p className="text-xs text-muted-foreground">Sem checklists no período.</p> : (
                  <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Equipamento</th><th>Checklists</th><th>Com não conformidade</th></tr></thead>
                    <tbody>{chkComboioPorEquip.map((c) => <tr key={c.frota} className="border-t"><td>{c.frota}</td><td>{c.total}</td><td>{c.nc}</td></tr>)}</tbody></table>
                )}
              </div>
              <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
                <p className="text-xs font-bold uppercase text-muted-foreground mb-2">Variações de preço (R$/L)</p>
                {variacoes.length === 0 ? <p className="text-xs text-muted-foreground">Sem variação de preço no período.</p> : (
                  <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Data</th><th>Anterior</th><th>Novo</th><th>Variação</th></tr></thead>
                    <tbody>{variacoes.map((v) => <tr key={v.data} className="border-t"><td>{fmtData(v.data)}</td><td>{brl(v.anterior)}</td><td>{brl(v.novo)}</td><td>{fmtNum(v.variacaoPct, 2)}%</td></tr>)}</tbody></table>
                )}
              </div>
            </div>
          </div>
        )}

        {aba === "consulta" && (
          <div className="space-y-3">
            <div className="bg-card border rounded-2xl p-3 flex flex-wrap items-end gap-2">
              <div className="min-w-[220px] flex-1"><span className="rdo-label">Tipo</span>
                <select value={tipo} onChange={(e) => setTipo(e.target.value as any)} className="w-full h-10 rounded-xl border bg-background px-2 text-sm">{TIPOS.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</select>
              </div>
              <div className="min-w-[200px] flex-1"><span className="rdo-label">Buscar</span><Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="equipamento, NFe, nome…" className="h-10 rounded-xl" /></div>
              <ExportButton variant="outline" size="sm" className="gap-2" disabled={linhasConsulta.rows.length === 0} onClick={exportarCsv}><Download className="w-4 h-4" /> CSV</ExportButton>
            </div>
            <p className="text-xs text-muted-foreground">{linhasConsulta.rows.length} lançamento(s) · {fmtData(ini)} a {fmtData(fim)}</p>
            <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
              <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground">{linhasConsulta.cols.map((c) => <th key={c} className="pr-3 pb-1">{c}</th>)}</tr></thead>
                <tbody>{linhasConsulta.rows.map((r, i) => <tr key={i} className="border-t">{r.map((c, j) => <td key={j} className="pr-3 py-1 whitespace-nowrap">{c}</td>)}</tr>)}</tbody></table>
              {linhasConsulta.rows.length === 0 && <p className="text-xs text-muted-foreground py-2">Nenhum lançamento encontrado.</p>}
            </div>
          </div>
        )}

        {aba === "extrato" && (
          <div className="space-y-3">
            <div className="bg-card border rounded-2xl p-3 flex flex-wrap items-center gap-3">
              <select value={comboioSel} onChange={(e) => setComboioSel(e.target.value)} className="h-10 rounded-xl border bg-background px-2 text-sm" aria-label="Comboio">
                {comboios.map((c) => <option key={c.frota} value={c.frota}>{c.frota}</option>)}
              </select>
              <span className="text-xs text-muted-foreground">Saldo atual:</span>
              <span className={`font-bold ${(comboios.find((c) => c.frota === comboioSel)?.saldo ?? 0) < 0 ? "text-red-600" : "text-green-700"}`}>{fmtNum(comboios.find((c) => c.frota === comboioSel)?.saldo ?? 0, 2)} L</span>
              {extratoLoading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
              <Button variant="outline" size="sm" className="ml-auto gap-2" onClick={() => navigate("/relatorios/abastecimento/TODAS?ini=" + ini + "&fim=" + fim)}>Consumo por equipamento (PDF/Excel) →</Button>
            </div>
            <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
              <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Data/Hora</th><th>Tipo</th><th>Litros</th><th>Referência</th><th className="text-right">Saldo após</th></tr></thead>
                <tbody>{extrato.filter((e) => e.data >= ini && e.data <= fim).map((e) => (
                  <tr key={e.id} className="border-t"><td className="whitespace-nowrap">{fmtData(e.data)} {e.hora}</td><td className={e.tipo === "entrada" ? "text-green-700" : "text-orange-700"}>{e.tipo === "entrada" ? "Carga" : "Saída"}</td><td>{e.tipo === "entrada" ? "+" : "-"}{fmtNum(e.litros, 2)}</td><td>{e.ref}</td><td className={`text-right font-semibold ${e.saldoApos < 0 ? "text-red-600" : ""}`}>{fmtNum(e.saldoApos, 2)} L</td></tr>
                ))}</tbody></table>
              {extrato.filter((e) => e.data >= ini && e.data <= fim).length === 0 && !extratoLoading && <p className="text-xs text-muted-foreground py-2">Sem movimentos no período.</p>}
            </div>
          </div>
        )}

        {aba === "pendentes" && (
          <div className="bg-card border rounded-2xl p-4 space-y-3">
            <p className="text-sm font-bold">Entradas de combustível lançadas sem valor unitário: {pendentes.length}</p>
            {pendentes.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma entrada pendente.</p>}
            {pendentes.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center gap-2 border rounded-xl px-3 py-2 text-xs">
                <span className="font-semibold">{fmtData(e.data)}</span>
                <span>{fmtNum(e.litros, 2)} L</span>
                <span className="text-muted-foreground">{e.fornecedor || "—"} · NFe {e.nfe || "—"}</span>
                <span className="flex-1" />
                <Input inputMode="decimal" placeholder="R$/L" value={valoresPend[e.id] || ""} onChange={(ev) => setValoresPend((p) => ({ ...p, [e.id]: ev.target.value }))} className="h-9 w-28 rounded-xl" />
                <Button size="sm" onClick={() => salvarValor(e)}>Salvar</Button>
              </div>
            ))}
            <p className="text-[11px] text-muted-foreground">Mostra todas as entradas pendentes, independentemente do período selecionado.</p>
          </div>
        )}
      </div>
    </div>
  );
}
