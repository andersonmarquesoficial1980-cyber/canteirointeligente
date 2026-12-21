import { useNavState } from "@/hooks/useNavState";
import { erroBomba } from "@/lib/afericaoBomba";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ExportButton } from "@/components/ui/export-button";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSmartBack } from "@/hooks/useSmartBack";
import { fmtNum } from "@/lib/fmt";
import { parseLitros } from "@/lib/tanqueAbastecimento";
import { fmtData, brl, lerTudo, useCombustivelPeriodo } from "@/lib/combustivelDados";
import { ORIGEM_LABEL, origemOf, ogsNum, type EntradaRow } from "@/lib/combustivelAgg";

type Aba = "consulta" | "extrato" | "pendentes";
interface ExtratoLinha { id: string; ts: string; data: string; hora: string; tipo: "entrada" | "saida"; litros: number; ref: string; saldoApos: number }
const TIPOS = [
  { v: "saidas", l: "Saídas (todas as origens)" }, { v: "tanque", l: "Saída de Combustível — Tanque" },
  { v: "comboio", l: "Saída de Combustível — Comboio" }, { v: "terceiros", l: "Saída de Combustível — Terceiros" },
  { v: "entradas", l: "Entradas de combustível" }, { v: "chk_area", l: "Checklist — Área de Abastecimento" },
  { v: "chk_comboio", l: "Checklist — Comboio" }, { v: "afericoes", l: "Aferições" },
] as const;
const CORES: Record<string, string> = { tanque: "#d97706", comboio: "#2563eb", terceiros: "#db2777", posto: "#16a34a", shelbox: "#7c3aed", manual: "#6b7280" };

export default function RelatorioCombustivel() {
  const goBack = useSmartBack("/relatorios");
  const navigate = useNavigate();
  const { profile } = useUserProfile();
  const companyId = (profile as any)?.company_id || null;

  const [aba, setAba] = useNavState<Aba>("RelatorioCombustivel.aba", "consulta");
  const { ini, setIni, fim, setFim, loading, erro, setErro, saidas, entradas, afericoes, chkArea, chkComboio, pendentes, carregar, preset } = useCombustivelPeriodo(companyId);
  const [valoresPend, setValoresPend] = useState<Record<string, string>>({});

  const [comboios, setComboios] = useState<{ frota: string; saldo: number }[]>([]);
  const [comboioSel, setComboioSel] = useNavState("RelatorioCombustivel.comboioSel", "");
  const [extrato, setExtrato] = useState<ExtratoLinha[]>([]);
  const [extratoLoading, setExtratoLoading] = useState(false);

  const [tipo, setTipo] = useNavState<(typeof TIPOS)[number]["v"]>("RelatorioCombustivel.tipo", "saidas");
  const [busca, setBusca] = useNavState("RelatorioCombustivel.busca", "");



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

  // ── Consulta ──
  const linhasConsulta = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const casa = (...c: (string | null | undefined)[]) => !q || c.some((x) => (x || "").toLowerCase().includes(q));
    if (tipo === "entradas") return { cols: ["Data/Hora", "Fornecedor", "NFe", "Quantidade (L)", "Valor unit.", "Total"], rows: entradas.filter((e) => casa(e.fornecedor, e.nfe)).map((e) => [`${fmtData(e.data)} ${e.hora || ""}`, e.fornecedor || "—", e.nfe || "—", fmtNum(e.litros, 2), brl(e.valor_unitario), brl(e.valor_total)]) };
    if (tipo === "afericoes") return { cols: ["Data/Hora", "Bomba marcou (L)", "Balde (L)", "Diferença (L)", "Erro (%)", "Situação"], rows: afericoes.map((a) => { const e = a.leitura_bomba != null ? erroBomba(a.leitura_bomba, a.litros_balde) : null; return [`${fmtData(a.data)} ${a.hora || ""}`, e ? fmtNum(Number(a.leitura_bomba), 2) : "—", e ? fmtNum(Number(a.litros_balde), 2) : "—", e ? fmtNum(e.dif, 2) : "—", e ? fmtNum(e.pct, 2) : "—", e ? (e.ok ? "Dentro da tolerância" : "FORA da tolerância") : "Formato antigo (ignorar)"]; }) };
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

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">Combustível</p>
          <p className="text-[11px] text-primary-foreground/80">Lançamentos, extrato do comboio e valores pendentes</p>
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

        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {([["consulta", "🔎 Lançamentos"], ["extrato", "📒 Extrato do comboio"], ["pendentes", `💲 Valores pendentes${pendentes.length ? ` (${pendentes.length})` : ""}`]] as const).map(([id, l]) => (
            <button key={id} onClick={() => setAba(id)} className={`min-h-11 rounded-xl border text-xs font-display font-bold ${aba === id ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>{l}</button>
          ))}
        </div>

        {aba === "consulta" && (
          <div className="space-y-3">
            <div className="bg-card border rounded-2xl p-3 flex flex-wrap items-end gap-2">
              <div className="min-w-[220px] flex-1"><span className="rdo-label">Tipo</span>
                <select value={tipo} onChange={(e) => setTipo(e.target.value as any)} className="w-full h-10 rounded-xl border bg-background px-2 text-sm">{TIPOS.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</select>
              </div>
              <div className="min-w-[200px] flex-1"><span className="rdo-label">Buscar</span><Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="equipamento, NFe, nome…" className="h-10 rounded-xl" /></div>
              <ExportButton variant="outline" size="sm" className="gap-2" disabled={linhasConsulta.rows.length === 0} onClick={exportarCsv}><Download className="w-4 h-4" /> CSV</ExportButton>
            </div>
            <p className="text-xs text-operational-neutral">{linhasConsulta.rows.length} lançamento(s) · {fmtData(ini)} a {fmtData(fim)}</p>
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
