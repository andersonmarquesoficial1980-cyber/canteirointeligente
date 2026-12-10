import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowLeft, ChevronDown, ChevronRight, FileSpreadsheet, Layers, Printer, Search } from "lucide-react";
import {
  areaDoDiario,
  areaFrente,
  areaTrecho,
  conferirFresagem,
  normFrota,
  resumoConferencia,
  SITUACAO_LABEL,
  type DiarioFresadora,
  type LinhaConferencia,
  type RdoFresagem,
  type SituacaoConferencia,
} from "@/lib/fresagemConferencia";

// ---------- formatação ----------
function fmtDate(d: string) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}
function fmtNum(n: number | null | undefined, dec = 2) {
  return n == null || !Number.isFinite(n) ? "-" : n.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
/** Diário − RDO com sinal: "+781,00" (diário maior) ou "−2.265,18" (diário menor). */
function fmtDif(n: number | null) {
  if (n == null) return "-";
  if (Math.abs(n) < 0.005) return "0,00";
  return `${n > 0 ? "+" : "−"}${fmtNum(Math.abs(n))}`;
}
function fmtCsv(n: number | null | undefined, dec = 2) {
  return n == null || !Number.isFinite(n) ? "" : n.toFixed(dec).replace(".", ",");
}
const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : "-");
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const ogsDaLinha = (l: LinhaConferencia) => [...new Set(l.rdos.map((r) => r.ogs).filter(Boolean))].join(" / ") || "-";
const turnoDaLinha = (l: LinhaConferencia) => [...new Set(l.rdos.map((r) => cap(r.turno)))].join(" / ");
const apontadorDaLinha = (l: LinhaConferencia) => [...new Set(l.rdos.map((r) => r.apontador).filter(Boolean))].join(" / ") || "-";
const statusDaLinha = (l: LinhaConferencia) => [...new Set(l.rdos.map((r) => cap(r.status)))].join(" / ");

const COR_SITUACAO: Record<SituacaoConferencia, string> = {
  igual: "bg-green-100 text-green-800 border-green-200",
  divergente: "bg-red-100 text-red-800 border-red-200",
  sem_diario: "bg-amber-100 text-amber-900 border-amber-200",
  diario_sem_area: "bg-amber-100 text-amber-900 border-amber-200",
  sem_fresadora: "bg-amber-100 text-amber-900 border-amber-200",
};

type FiltroSituacao = "todas" | "problemas" | SituacaoConferencia;
const OPCOES_SITUACAO: { v: FiltroSituacao; label: string }[] = [
  { v: "todas", label: "Todas" },
  { v: "problemas", label: "Só problemas (tudo que não é Igual)" },
  { v: "igual", label: "Igual" },
  { v: "divergente", label: "Divergente" },
  { v: "sem_diario", label: "Sem diário" },
  { v: "diario_sem_area", label: "Diário sem área" },
  { v: "sem_fresadora", label: "RDO sem fresadora" },
];

// ---------- dados ----------
async function buscarTodos<T>(montar: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const saida: T[] = [];
  const pagina = 1000;
  for (let de = 0; ; de += pagina) {
    const { data, error } = await montar(de, de + pagina - 1);
    if (error) throw error;
    saida.push(...(data || []));
    if (!data || data.length < pagina) break;
  }
  return saida;
}

async function carregarDados(companyId: string, ini: string, fim: string): Promise<{ rdos: RdoFresagem[]; diarios: DiarioFresadora[] }> {
  const sb = supabase as any;

  // 1) Trechos de FRESAGEM dos RDOs do período (rascunho fica fora)
  const prods = await buscarTodos<any>((de, ate) =>
    sb.from("rdo_producao")
      .select("id, rdo_id, comprimento_m, largura_m, espessura_cm, area_m2, estaca_inicial, estaca_final, rdo_diarios!inner(id, data, turno, obra_nome, status_validacao, preenchido_por, encarregado, equipe, company_id)")
      .ilike("tipo_servico", "%FRESA%")
      .eq("rdo_diarios.company_id", companyId)
      .gte("rdo_diarios.data", ini)
      .lte("rdo_diarios.data", fim)
      .order("id")
      .range(de, ate));

  const rdoMap = new Map<string, RdoFresagem>();
  for (const p of prods) {
    const rd = p.rdo_diarios;
    if (!rd || String(rd.status_validacao || "").toLowerCase() === "rascunho") continue;
    let r = rdoMap.get(rd.id);
    if (!r) {
      r = {
        rdoId: rd.id, data: rd.data, turno: rd.turno || null, ogs: rd.obra_nome || null, status: rd.status_validacao || null,
        apontador: rd.preenchido_por || rd.encarregado || null, equipe: rd.equipe || null, trechos: [], frotas: [],
      };
      rdoMap.set(rd.id, r);
    }
    r.trechos.push({
      comprimento: num(p.comprimento_m), largura: num(p.largura_m), espessura: num(p.espessura_cm), area: num(p.area_m2),
      estacaInicial: p.estaca_inicial || null, estacaFinal: p.estaca_final || null,
    });
  }

  // 2) Fresadoras listadas nos equipamentos desses RDOs
  const ids = [...rdoMap.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("rdo_equipamentos")
      .select("rdo_id, frota")
      .in("rdo_id", ids.slice(i, i + 100))
      .ilike("categoria", "FRESA%");
    if (error) throw error;
    for (const e of data || []) {
      const r = rdoMap.get(e.rdo_id);
      const f = String(e.frota || "").trim();
      if (r && f && !r.frotas.some((x) => normFrota(x) === normFrota(f))) r.frotas.push(f);
    }
  }

  // 3) Diários de fresadora do período, com as frentes fresadas
  const dias = await buscarTodos<any>((de, ate) =>
    sb.from("equipment_diaries")
      .select("id, date, equipment_fleet, ogs_number, period, work_status, operator_name, operator_solo, equipment_production_areas(length_m, width_m, thickness_cm, m2)")
      .eq("company_id", companyId)
      .ilike("equipment_type", "%fresad%")
      .neq("status", "rascunho")
      .gte("date", ini)
      .lte("date", fim)
      .order("id")
      .range(de, ate));

  const diarios: DiarioFresadora[] = dias.map((d: any) => ({
    diarioId: d.id,
    data: d.date,
    frota: String(d.equipment_fleet || "").trim(),
    ogs: d.ogs_number || null,
    periodo: d.period || null,
    situacao: d.work_status || null,
    operador: d.operator_name || null,
    operadorSolo: d.operator_solo || null,
    frentes: (d.equipment_production_areas || []).map((a: any) => ({
      comprimento: num(a.length_m), largura: num(a.width_m), espessura: num(a.thickness_cm), m2: num(a.m2),
    })),
  }));

  return { rdos: [...rdoMap.values()], diarios };
}

// ---------- exportação ----------
function baixarCsv(nome: string, linhas: string[][]) {
  const csv = "\uFEFF" + linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

function exportarExcel(ini: string, fim: string, filtros: string, linhas: LinhaConferencia[], semRdo: DiarioFresadora[]) {
  const out: string[][] = [];
  out.push(["Relatório de Produção de Fresagem (RDO × Diário da fresadora)"]);
  out.push([`Período: ${fmtDate(ini)} a ${fmtDate(fim)}${filtros ? ` | Filtros: ${filtros}` : ""}`]);
  out.push([]);
  out.push(["Data", "Turno", "OGS", "Apontador", "Status RDO", "Fresadora(s)", "m² RDO", "m² Diário", "Diferença (Diário − RDO)", "Situação", "Avisos"]);
  for (const l of linhas) {
    out.push([
      fmtDate(l.data), turnoDaLinha(l), ogsDaLinha(l), apontadorDaLinha(l), statusDaLinha(l), l.frotas.join(" + ") || "-",
      fmtCsv(l.areaRdo), fmtCsv(l.areaDiario), fmtCsv(l.diferenca), SITUACAO_LABEL[l.situacao], l.alertas.join(" | "),
    ]);
  }
  const r = resumoConferencia(linhas);
  out.push(["", "", "", "", "", "TOTAL", fmtCsv(r.areaRdo), fmtCsv(r.areaDiario), fmtCsv(r.areaDiario - r.areaRdo), "", ""]);
  out.push([]);
  out.push(["Diários de fresadora sem RDO de fresagem no mesmo dia"]);
  out.push(["Data", "Fresadora", "OGS do diário", "Período", "Operador", "Operador solo", "Situação do diário", "m² Diário"]);
  for (const d of semRdo) {
    out.push([fmtDate(d.data), d.frota, d.ogs || "-", cap(d.periodo), d.operador || "-", d.operadorSolo || "-", d.situacao || "-", fmtCsv(areaDoDiario(d))]);
  }
  baixarCsv(`WF_ProducaoFresagem_${ini}_a_${fim}.csv`, out);
}

function exportarPdf(ini: string, fim: string, filtros: string, linhas: LinhaConferencia[], semRdo: DiarioFresadora[]) {
  const r = resumoConferencia(linhas);
  let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Produção de Fresagem</title><style>
    body{font-family:Arial,sans-serif;padding:16px;color:#333;font-size:11px}
    h1{color:#1a56db;border-bottom:2px solid #1a56db;padding-bottom:6px;font-size:15px;margin-bottom:4px}
    h2{font-size:13px;margin:16px 0 4px}
    .info{font-size:10px;color:#666;margin-bottom:10px}
    table{width:100%;border-collapse:collapse;margin:8px 0;font-size:10px}
    th,td{border:1px solid #d1d5db;padding:3px 6px;text-align:left;vertical-align:top}
    th{background:#f3f4f6;font-weight:600;white-space:nowrap}
    td.num{text-align:right;white-space:nowrap}
    .igual{color:#166534;font-weight:bold}.divergente{color:#b91c1c;font-weight:bold}.alerta{color:#92400e;font-weight:bold}
    .total td{font-weight:bold;background:#f3f4f6}
    @media print{body{padding:6px}}
  </style></head><body>
  <h1>Relatório de Produção de Fresagem (RDO × Diário da fresadora)</h1>
  <p class="info"><strong>Período:</strong> ${fmtDate(ini)} a ${fmtDate(fim)}${filtros ? ` &nbsp;|&nbsp; <strong>Filtros:</strong> ${esc(filtros)}` : ""}<br/>
  ${r.total} conferência(s): ${r.igual} igual · ${r.divergente} divergente · ${r.semDiario} sem diário · ${r.diarioSemArea} diário sem área · ${r.semFresadora} RDO sem fresadora</p>
  <table><tr><th>Data</th><th>Turno</th><th>OGS</th><th>Apontador</th><th>Status RDO</th><th>Fresadora(s)</th>
  <th class="num">m² RDO</th><th class="num">m² Diário</th><th class="num">Diferença</th><th>Situação</th><th>Avisos</th></tr>`;
  for (const l of linhas) {
    const cls = l.situacao === "igual" ? "igual" : l.situacao === "divergente" ? "divergente" : "alerta";
    html += `<tr><td>${fmtDate(l.data)}</td><td>${esc(turnoDaLinha(l))}</td><td>${esc(ogsDaLinha(l))}</td><td>${esc(apontadorDaLinha(l))}</td>
      <td>${esc(statusDaLinha(l))}</td><td>${esc(l.frotas.join(" + ") || "-")}</td>
      <td class="num">${fmtNum(l.areaRdo)}</td><td class="num">${fmtNum(l.areaDiario)}</td><td class="num">${fmtDif(l.diferenca)}</td>
      <td class="${cls}">${SITUACAO_LABEL[l.situacao]}</td><td>${esc(l.alertas.join("; "))}</td></tr>`;
  }
  html += `<tr class="total"><td colspan="6">TOTAL</td><td class="num">${fmtNum(r.areaRdo)}</td><td class="num">${fmtNum(r.areaDiario)}</td>
    <td class="num">${fmtDif(r.areaDiario - r.areaRdo)}</td><td colspan="2"></td></tr></table>`;
  if (semRdo.length) {
    html += `<h2>Diários de fresadora sem RDO de fresagem no mesmo dia (${semRdo.length})</h2>
    <table><tr><th>Data</th><th>Fresadora</th><th>OGS do diário</th><th>Período</th><th>Operador</th><th>Operador solo</th><th>Situação do diário</th><th class="num">m² Diário</th></tr>`;
    for (const d of semRdo) {
      html += `<tr><td>${fmtDate(d.data)}</td><td>${esc(d.frota)}</td><td>${esc(d.ogs || "-")}</td><td>${esc(cap(d.periodo))}</td>
        <td>${esc(d.operador || "-")}</td><td>${esc(d.operadorSolo || "-")}</td><td>${esc(d.situacao || "-")}</td><td class="num">${fmtNum(areaDoDiario(d))}</td></tr>`;
    }
    html += `</table>`;
  }
  html += `</body></html>`;
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
}

// ---------- tela ----------
export default function RelatorioProducaoFresagem() {
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = useSmartBack("/relatorios");
  const { profile } = useUserProfile();
  const [params, setParams] = useSearchParams();

  // Filtros ficam na URL: o Voltar de um RDO/diário aberto daqui volta com período, filtros e lista.
  const [dataIni, setDataIni] = useState(params.get("ini") || "");
  const [dataFim, setDataFim] = useState(params.get("fim") || "");
  const [filtroOgs, setFiltroOgs] = useState(params.get("ogs") || "");
  const [filtroFrota, setFiltroFrota] = useState(params.get("frota") || "");
  const situacao = (params.get("sit") as FiltroSituacao) || "todas";
  const ogsAplicada = params.get("ogs") || "";
  const frotaAplicada = params.get("frota") || "";

  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [dados, setDados] = useState<{ linhas: LinhaConferencia[]; diariosSemRdo: DiarioFresadora[] } | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const reqId = useRef(0);

  const executar = useCallback(async (ini: string, fim: string) => {
    if (!ini || !fim || !profile?.company_id) return;
    const meu = ++reqId.current;
    setLoading(true);
    setErro(null);
    try {
      const { rdos, diarios } = await carregarDados(profile.company_id, ini, fim);
      if (meu !== reqId.current) return;
      setDados(conferirFresagem(rdos, diarios));
    } catch (e: any) {
      if (meu !== reqId.current) return;
      console.error("[Fresagem] erro ao carregar", e);
      setErro(e?.message || "Erro ao carregar o relatório");
      setDados(null);
    } finally {
      if (meu === reqId.current) setLoading(false);
    }
  }, [profile?.company_id]);

  // Ao voltar de um RDO/diário (run=1 na URL), refaz a busca sozinho.
  useEffect(() => {
    const ini = params.get("ini");
    const fim = params.get("fim");
    if (params.get("run") === "1" && ini && fim) executar(ini, fim);
    return () => { reqId.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [executar]);

  const atualizarUrl = (mudancas: Record<string, string | null>) => {
    const sp = new URLSearchParams(params);
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    setParams(sp, { replace: true });
  };

  const gerar = () => {
    if (!dataIni || !dataFim) return;
    setAberta(null);
    atualizarUrl({ ini: dataIni, fim: dataFim, ogs: filtroOgs.trim() || null, frota: filtroFrota.trim() || null, run: "1" });
    executar(dataIni, dataFim);
  };

  const abrir = (path: string) => {
    navigate(`${path}?returnTo=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
  };

  const visiveis = useMemo(() => {
    if (!dados) return { linhas: [] as LinhaConferencia[], diariosSemRdo: [] as DiarioFresadora[] };
    const o = ogsAplicada.trim().toUpperCase();
    const f = normFrota(frotaAplicada);
    const okOgs = (s: string | null) => !o || (s || "").toUpperCase().includes(o);
    return {
      linhas: dados.linhas.filter((l) =>
        (!o || l.rdos.some((r) => okOgs(r.ogs)) || l.diarios.some((d) => okOgs(d.ogs))) &&
        (!f || l.frotas.some((x) => x.includes(f)))),
      diariosSemRdo: dados.diariosSemRdo.filter((d) => okOgs(d.ogs) && (!f || normFrota(d.frota).includes(f))),
    };
  }, [dados, ogsAplicada, frotaAplicada]);

  const resumo = useMemo(() => resumoConferencia(visiveis.linhas), [visiveis.linhas]);
  const linhasTabela = useMemo(
    () => visiveis.linhas.filter((l) =>
      situacao === "todas" ? true : situacao === "problemas" ? l.situacao !== "igual" : l.situacao === situacao),
    [visiveis.linhas, situacao],
  );

  const filtrosTexto = [
    ogsAplicada && `OGS: ${ogsAplicada}`,
    frotaAplicada && `Fresadora: ${frotaAplicada}`,
    situacao !== "todas" && `Situação: ${OPCOES_SITUACAO.find((o) => o.v === situacao)?.label}`,
  ].filter(Boolean).join(", ");

  const chip = (v: FiltroSituacao, label: string, qtd: number, cor: string) => (
    <button
      key={v}
      type="button"
      onClick={() => atualizarUrl({ sit: situacao === v ? null : v })}
      aria-pressed={situacao === v}
      className={`rounded-lg border px-3 py-2 text-left ${cor} ${situacao === v ? "ring-2 ring-primary" : ""}`}
    >
      <p className="text-lg font-bold leading-none">{qtd}</p>
      <p className="text-[11px] font-medium">{label}</p>
    </button>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur border-b">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={goBack} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <Layers className="h-5 w-5 text-primary" />
          <div>
            <h1 className="text-lg font-bold text-foreground leading-tight">Produção de Fresagem</h1>
            <p className="text-xs text-muted-foreground">Área do RDO (apontador) × área do diário da fresadora (operador)</p>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-4 space-y-4">
        {/* Filtros */}
        <div className="bg-card rounded-xl border border-border p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Data Início *</label>
              <Input type="date" value={dataIni} onChange={(e) => setDataIni(e.target.value)} className="h-11 bg-secondary border-border" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Data Fim *</label>
              <Input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} className="h-11 bg-secondary border-border" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">OGS (opcional)</label>
              <Input value={filtroOgs} onChange={(e) => setFiltroOgs(e.target.value)} placeholder="Ex: 2539" className="h-11 bg-secondary border-border" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Fresadora (opcional)</label>
              <Input value={filtroFrota} onChange={(e) => setFiltroFrota(e.target.value)} placeholder="Ex: FA20" className="h-11 bg-secondary border-border" />
            </div>
          </div>
          <Button onClick={gerar} disabled={!dataIni || !dataFim || loading} className="w-full h-11 rounded-xl font-display font-bold gap-2">
            <Search className="w-4 h-4" />
            {loading ? "Buscando..." : "Gerar Relatório"}
          </Button>
          <p className="text-[11px] text-muted-foreground">
            Cruza pela data e pela fresadora. Qualquer diferença de área é divergência. Entram RDOs enviados e validados.
            RDO noturno cujo diário foi lançado em outra data aparece como "Sem diário" (não ligamos datas diferentes).
          </p>
        </div>

        {erro && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Não foi possível carregar: {erro}</div>
        )}

        {dados && !loading && !erro && (
          <div className="space-y-3">
            {/* Resumo + exportação */}
            <div className="bg-primary/5 border border-primary/20 rounded-xl px-4 py-3 space-y-3">
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div className="text-sm">
                  <p className="font-bold text-primary">{resumo.total} conferência{resumo.total !== 1 ? "s" : ""} de fresagem</p>
                  <p className="text-xs text-muted-foreground">
                    RDO: <strong>{fmtNum(resumo.areaRdo)} m²</strong> · Diário: <strong>{fmtNum(resumo.areaDiario)} m²</strong> ·
                    Diferença: <strong>{fmtDif(resumo.areaDiario - resumo.areaRdo)} m²</strong>
                    {filtrosTexto && <> · Filtros: {filtrosTexto}</>}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="gap-1.5 text-xs" disabled={!linhasTabela.length && !visiveis.diariosSemRdo.length}
                    onClick={() => exportarExcel(params.get("ini") || dataIni, params.get("fim") || dataFim, filtrosTexto, linhasTabela, visiveis.diariosSemRdo)}>
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                  </Button>
                  <Button variant="outline" size="sm" className="gap-1.5 text-xs" disabled={!linhasTabela.length && !visiveis.diariosSemRdo.length}
                    onClick={() => exportarPdf(params.get("ini") || dataIni, params.get("fim") || dataFim, filtrosTexto, linhasTabela, visiveis.diariosSemRdo)}>
                    <Printer className="w-3.5 h-3.5" /> PDF
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {chip("igual", "Igual", resumo.igual, COR_SITUACAO.igual)}
                {chip("divergente", "Divergente", resumo.divergente, COR_SITUACAO.divergente)}
                {chip("sem_diario", "Sem diário", resumo.semDiario, COR_SITUACAO.sem_diario)}
                {chip("diario_sem_area", "Diário sem área", resumo.diarioSemArea, COR_SITUACAO.diario_sem_area)}
                {chip("sem_fresadora", "RDO sem fresadora", resumo.semFresadora, COR_SITUACAO.sem_fresadora)}
                <div className="flex items-center gap-2 ml-auto">
                  <label className="text-xs text-muted-foreground" htmlFor="fresagem-situacao">Mostrar</label>
                  <select id="fresagem-situacao" value={situacao} onChange={(e) => atualizarUrl({ sit: e.target.value === "todas" ? null : e.target.value })}
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs">
                    {OPCOES_SITUACAO.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                  </select>
                </div>
              </div>
            </div>

            {/* Conferência RDO × Diário */}
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              {linhasTabela.length === 0 ? (
                <p className="p-8 text-center text-sm text-muted-foreground">Nenhuma conferência para os filtros selecionados.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/50 text-muted-foreground">
                        {["", "Data", "Turno", "OGS", "Apontador", "Status RDO", "Fresadora(s)"].map((h, i) => (
                          <th key={i} className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">{h}</th>
                        ))}
                        <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">m² RDO</th>
                        <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">m² Diário</th>
                        <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap" title="Diário − RDO">Diferença</th>
                        <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {linhasTabela.map((l) => {
                        const exp = aberta === l.chave;
                        return (
                          <Fragment key={l.chave}>
                            <tr className={`cursor-pointer hover:bg-muted/30 ${exp ? "bg-muted/20" : ""}`} onClick={() => setAberta(exp ? null : l.chave)}>
                              <td className="px-2 py-2 border-b border-border/50 text-muted-foreground">{exp ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</td>
                              <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap font-medium">{fmtDate(l.data)}</td>
                              <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap">{turnoDaLinha(l)}</td>
                              <td className="px-3 py-2 border-b border-border/50 font-medium">{ogsDaLinha(l)}</td>
                              <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap">{apontadorDaLinha(l)}</td>
                              <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap">{statusDaLinha(l)}</td>
                              <td className="px-3 py-2 border-b border-border/50 font-medium whitespace-nowrap">{l.frotas.join(" + ") || "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right whitespace-nowrap">{fmtNum(l.areaRdo)}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right whitespace-nowrap">{fmtNum(l.areaDiario)}</td>
                              <td className={`px-3 py-2 border-b border-border/50 text-right whitespace-nowrap font-semibold ${l.situacao === "divergente" ? "text-red-700" : ""}`}>{fmtDif(l.diferenca)}</td>
                              <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap">
                                <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${COR_SITUACAO[l.situacao]}`}>{SITUACAO_LABEL[l.situacao]}</span>
                                {l.alertas.length > 0 && <span className="ml-1 text-amber-700" title={l.alertas.join("\n")}>⚠ {l.alertas.length}</span>}
                              </td>
                            </tr>
                            {exp && (
                              <tr>
                                <td colSpan={11} className="border-b border-border bg-muted/10 px-4 py-3">
                                  <DetalheLinha linha={l} onAbrir={abrir} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Diários sem RDO */}
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <div className="px-4 py-3 border-b border-border">
                <p className="text-sm font-bold">Diários de fresadora sem RDO de fresagem no mesmo dia ({visiveis.diariosSemRdo.length})</p>
                <p className="text-xs text-muted-foreground">Diário "Trabalhando" ou com área lançada, sem RDO de fresagem com essa fresadora na mesma data.</p>
              </div>
              {visiveis.diariosSemRdo.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">Nenhum.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/50 text-muted-foreground">
                        {["Data", "Fresadora", "OGS do diário", "Período", "Operador", "Operador solo", "Situação do diário"].map((h) => (
                          <th key={h} className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">{h}</th>
                        ))}
                        <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">m² Diário</th>
                        <th className="px-3 py-2.5 border-b border-border" />
                      </tr>
                    </thead>
                    <tbody>
                      {visiveis.diariosSemRdo.map((d) => (
                        <tr key={d.diarioId} className="hover:bg-muted/30">
                          <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap font-medium">{fmtDate(d.data)}</td>
                          <td className="px-3 py-2 border-b border-border/50 font-medium">{d.frota}</td>
                          <td className="px-3 py-2 border-b border-border/50">{d.ogs || "-"}</td>
                          <td className="px-3 py-2 border-b border-border/50">{cap(d.periodo)}</td>
                          <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap">{d.operador || "-"}</td>
                          <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap">{d.operadorSolo || "-"}</td>
                          <td className="px-3 py-2 border-b border-border/50">{d.situacao || "-"}</td>
                          <td className="px-3 py-2 border-b border-border/50 text-right">{fmtNum(areaDoDiario(d))}</td>
                          <td className="px-3 py-2 border-b border-border/50 text-right">
                            <button type="button" className="text-primary underline font-semibold" onClick={() => abrir(`/visualizar-lancamento/${d.diarioId}`)}>Abrir diário</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DetalheLinha({ linha, onAbrir }: { linha: LinhaConferencia; onAbrir: (path: string) => void }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">RDO (apontador)</p>
        {linha.rdos.map((r) => (
          <div key={r.rdoId} className="rounded-lg border border-border bg-card p-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">OGS {r.ogs || "-"} · {cap(r.turno)} · {r.apontador || "-"}{r.equipe ? ` · ${r.equipe}` : ""}</p>
              <button type="button" className="text-xs text-primary underline font-semibold" onClick={() => onAbrir(`/visualizar-rdo/${r.rdoId}`)}>Abrir RDO</button>
            </div>
            <table className="mt-1 w-full text-[11px]">
              <thead><tr className="text-muted-foreground"><th className="text-left">Estacas</th><th className="text-right">Comp (m)</th><th className="text-right">Larg (m)</th><th className="text-right">Esp (cm)</th><th className="text-right">Área (m²)</th></tr></thead>
              <tbody>
                {r.trechos.map((t, i) => (
                  <tr key={i}>
                    <td>{t.estacaInicial || t.estacaFinal ? `${t.estacaInicial || "-"} → ${t.estacaFinal || "-"}` : "-"}</td>
                    <td className="text-right">{fmtNum(t.comprimento)}</td>
                    <td className="text-right">{fmtNum(t.largura)}</td>
                    <td className="text-right">{fmtNum(t.espessura, 1)}</td>
                    <td className="text-right font-semibold">{fmtNum(areaTrecho(t))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Diário da fresadora (operador)</p>
        {linha.diarios.length === 0 && <p className="text-xs text-muted-foreground">Nenhum diário dessa(s) fresadora(s) na data.</p>}
        {linha.diarios.map((d) => (
          <div key={d.diarioId} className="rounded-lg border border-border bg-card p-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">
                {d.frota} · {d.situacao || "-"} · OGS {d.ogs || "-"} · Op: {d.operador || "-"}{d.operadorSolo ? ` · Solo: ${d.operadorSolo}` : ""}
              </p>
              <button type="button" className="text-xs text-primary underline font-semibold" onClick={() => onAbrir(`/visualizar-lancamento/${d.diarioId}`)}>Abrir diário</button>
            </div>
            {d.frentes.length === 0 ? (
              <p className="mt-1 text-[11px] text-amber-800">Sem frentes de fresagem lançadas.</p>
            ) : (
              <table className="mt-1 w-full text-[11px]">
                <thead><tr className="text-muted-foreground"><th className="text-left">Frente</th><th className="text-right">Comp (m)</th><th className="text-right">Larg (m)</th><th className="text-right">Esp (cm)</th><th className="text-right">Área (m²)</th></tr></thead>
                <tbody>
                  {d.frentes.map((f, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td className="text-right">{fmtNum(f.comprimento)}</td>
                      <td className="text-right">{fmtNum(f.largura)}</td>
                      <td className="text-right">{fmtNum(f.espessura, 1)}</td>
                      <td className="text-right font-semibold">{fmtNum(areaFrente(f))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
        {linha.alertas.length > 0 && (
          <ul className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900 list-disc pl-5">
            {linha.alertas.map((a) => <li key={a}>{a}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
