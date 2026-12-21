import { useNavState, useRefazerBusca } from "@/hooks/useNavState";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowLeft, Construction, FileSpreadsheet, Printer, Search } from "lucide-react";
import { agruparMaquinasPorRdo, frotasDoServico, maquinaDoServico, maquinaNaoInformada, type MaquinaServico } from "@/lib/maquinaProducao";
import { buscarPorIds, buscarTodasPaginas } from "@/lib/supabaseLotes";
import { escapeHtml } from "@/lib/escapeHtml";

function fmtDate(d: string) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function fmtNum(n: any, decimais = 2) {
  const v = parseFloat(String(n ?? "").replace(",", "."));
  return isNaN(v) ? "-" : v.toLocaleString("pt-BR", { minimumFractionDigits: decimais, maximumFractionDigits: decimais });
}

function fmtNumCsv(n: any, decimais = 2) {
  const v = parseFloat(String(n ?? "").replace(",", "."));
  return isNaN(v) ? "-" : v.toFixed(decimais).replace(".", ",");
}

function toAbsNum(n: any): number | null {
  const v = parseFloat(String(n ?? "").replace(",", "."));
  return isNaN(v) ? null : Math.abs(v);
}

interface InfraRow {
  data: string;
  apontador: string | null;
  obra_nome: string;
  local: string | null;
  tipo_servico: string | null;
  sentido: string | null;
  faixa: string | null;
  sentido_faixa: string | null;
  estaca_inicial: string | null;
  estaca_final: string | null;
  km_inicial: number | null;
  km_final: number | null;
  comprimento_m: number | null;
  largura_m: number | null;
  area_m2: number | null;
  espessura_cm: number | null;
  volume_m3: number | null;
  /** Fresadora (serviço FRESAGEM) ou vibroacabadora (demais serviços) lançada no RDO; vazio = não informada.
   *  null = serviço sem máquina na coluna (BGS e Rachão, regra do Anderson 11/12/2026). */
  maquina_tipo: MaquinaServico | null;
  maquinas: string[];
}

function splitSentidoFaixa(r: InfraRow) {
  const sentido = String(r.sentido || "").trim();
  const faixa = String(r.faixa || "").trim();

  if (sentido || faixa) {
    return {
      sentido: sentido || "-",
      faixa: faixa || "-",
    };
  }

  const combinado = String(r.sentido_faixa || "").trim();
  if (!combinado) return { sentido: "-", faixa: "-" };

  if (combinado.includes(" - ")) {
    const [s, ...resto] = combinado.split(" - ");
    return {
      sentido: (s || "").trim() || "-",
      faixa: resto.join(" - ").trim() || "-",
    };
  }

  return { sentido: combinado, faixa: "-" };
}

function textoMaquina(r: InfraRow): string {
  if (r.maquina_tipo === null) return "—";
  return r.maquinas.length ? r.maquinas.join(" + ") : "Não informada";
}

function getEstacaInicial(r: InfraRow): string {
  if (r.estaca_inicial && String(r.estaca_inicial).trim()) return String(r.estaca_inicial).trim();
  if (r.km_inicial != null && !Number.isNaN(r.km_inicial)) return String(r.km_inicial);
  return "-";
}

function getEstacaFinal(r: InfraRow): string {
  if (r.estaca_final && String(r.estaca_final).trim()) return String(r.estaca_final).trim();
  if (r.km_final != null && !Number.isNaN(r.km_final)) return String(r.km_final);
  return "-";
}

// ---------- EXPORTAR EXCEL (CSV) ----------
function exportarExcel(dataIni: string, dataFim: string, rows: InfraRow[]) {
  const linhas: string[][] = [];
  linhas.push(["Relatório de Produção de Pavimentação"]);
  linhas.push([`Período: ${fmtDate(dataIni)} a ${fmtDate(dataFim)}`]);
  linhas.push([]);
  linhas.push(["Data", "Apontador", "OGS", "Local", "Serviço", "Fresadora / Vibro", "Sentido", "Faixa", "Estaca Inicial", "Estaca Final", "Comp(m)", "Larg(m)", "Área(m²)", "Esp(cm)", "Volume(m³)", "TOTAL Área(m²)"]);

  let totalArea = 0;
  rows.forEach(r => {
    const { sentido, faixa } = splitSentidoFaixa(r);
    const area = getArea(r);
    totalArea += area ?? 0;
    linhas.push([
      fmtDate(r.data),
      r.apontador || "-",
      r.obra_nome || "-",
      r.local || "-",
      r.tipo_servico || "-",
      textoMaquina(r),
      sentido,
      faixa,
      getEstacaInicial(r),
      getEstacaFinal(r),
      getComp(r) != null ? fmtNumCsv(getComp(r)!) : "-",
      r.largura_m != null ? fmtNumCsv(r.largura_m, 3) : "-",
      area != null ? fmtNumCsv(area) : "-",
      r.espessura_cm != null ? fmtNumCsv(r.espessura_cm, 3) : "-",
      getVol(r) != null ? fmtNumCsv(getVol(r)!, 3) : "-",
      "", // coluna TOTAL vazia por linha (total geral abaixo)
    ]);
  });

  // "TOTAL" na coluna Larg(m) e o valor embaixo de Área(m²) e da coluna TOTAL
  linhas.push(["", "", "", "", "", "", "", "", "", "", "", "TOTAL", fmtNumCsv(totalArea), "", "", fmtNumCsv(totalArea)]);

  const csv = "\uFEFF" + linhas.map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `WF_ProducaoPavimentacao_${dataIni}_a_${dataFim}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- EXPORTAR PDF ----------
function exportarPdf(dataIni: string, dataFim: string, rows: InfraRow[], filtros: string) {
  let totalArea = 0;
  rows.forEach(r => { totalArea += getArea(r) ?? 0; });

  let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Produção de Pavimentação</title><style>
    body{font-family:Inter,system-ui,Arial,sans-serif;padding:16px;color:#333;font-size:11px}
    h1{color:#092239;border-bottom:2px solid #006C88;padding-bottom:6px;font-size:15px;margin-bottom:4px}
    .info{font-size:10px;color:#666;margin-bottom:10px}
    table{width:100%;border-collapse:collapse;margin:8px 0;font-size:10px}
    th,td{border:1px solid #C5D5DE;padding:3px 6px;text-align:left}
    th{background:#E9F6F9;font-weight:600;white-space:nowrap}
    td.num{text-align:right}
    .total{font-weight:bold;background:#E9F6F9}
    .total td{font-weight:bold}
    .total td.num{color:#1a56db}
    .nao-informada{color:#b45309;font-weight:bold}
    @media print{body{padding:6px}}
  </style></head><body>
  <h1>🛣️ Relatório de Produção de Pavimentação</h1>
  <p class="info"><strong>Período:</strong> ${escapeHtml(fmtDate(dataIni))} a ${escapeHtml(fmtDate(dataFim))}${filtros ? ` &nbsp;|&nbsp; <strong>Filtros:</strong> ${escapeHtml(filtros)}` : ""}</p>
  <table>
    <tr>
      <th>Data</th><th>Apontador</th><th>OGS</th><th>Local</th>
      <th>Serviço</th><th>Fresadora / Vibro</th><th>Sentido</th><th>Faixa</th><th>Estaca Inicial</th><th>Estaca Final</th>
      <th class="num">Comp(m)</th><th class="num">Larg(m)</th>
      <th class="num">Área(m²)</th><th class="num">Esp(cm)</th>
      <th class="num">Volume(m³)</th><th class="num">TOTAL</th>
    </tr>`;

  rows.forEach(r => {
    const { sentido, faixa } = splitSentidoFaixa(r);
    const area = getArea(r);
    const vol = getVol(r);
    html += `<tr>
      <td>${escapeHtml(fmtDate(r.data))}</td>
      <td>${escapeHtml(r.apontador || "-")}</td>
      <td>${escapeHtml(r.obra_nome || "-")}</td>
      <td>${escapeHtml(r.local || "-")}</td>
      <td>${escapeHtml(r.tipo_servico || "-")}</td>
      <td${maquinaNaoInformada(r.tipo_servico, r.maquinas) ? ' class="nao-informada"' : ""}>${escapeHtml(textoMaquina(r))}</td>
      <td>${escapeHtml(sentido)}</td>
      <td>${escapeHtml(faixa)}</td>
      <td>${escapeHtml(getEstacaInicial(r))}</td>
      <td>${escapeHtml(getEstacaFinal(r))}</td>
      <td class="num">${escapeHtml(getComp(r) != null ? fmtNum(getComp(r)!) : "-")}</td>
      <td class="num">${escapeHtml(r.largura_m != null ? fmtNum(r.largura_m, 3) : "-")}</td>
      <td class="num">${escapeHtml(area != null ? fmtNum(area) : "-")}</td>
      <td class="num">${escapeHtml(r.espessura_cm != null ? fmtNum(r.espessura_cm, 3) : "-")}</td>
      <td class="num">${escapeHtml(vol != null ? fmtNum(vol, 3) : "-")}</td>
      <td class="num">${escapeHtml(area != null ? fmtNum(area) : "-")}</td>
    </tr>`;
  });

  html += `<tr class="total">
    <td colspan="12">TOTAL GERAL</td>
    <td class="num">${escapeHtml(fmtNum(totalArea))}</td>
    <td></td><td></td>
    <td class="num">${escapeHtml(fmtNum(totalArea))}</td>
  </tr>`;
  html += `</table></body></html>`;

  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
}

// Helpers — calcula área/vol se nulo no banco (compatibilidade com RDOs antigos)
function getArea(r: InfraRow): number | null {
  if (r.area_m2 != null) return toAbsNum(r.area_m2);
  const comp = toAbsNum(r.comprimento_m);
  const larg = toAbsNum(r.largura_m);
  if (comp != null && larg != null) {
    return Math.round(comp * larg * 100) / 100;
  }
  return null;
}
function getVol(r: InfraRow): number | null {
  if (r.volume_m3 != null) return toAbsNum(r.volume_m3);
  const area = getArea(r);
  const esp = toAbsNum(r.espessura_cm);
  if (area && esp && esp > 0) {
    return Math.round(area * (esp / 100) * 1000) / 1000;
  }
  return null;
}

function getComp(r: InfraRow): number | null {
  return toAbsNum(r.comprimento_m);
}

// ---------- COMPONENTE PRINCIPAL ----------
export default function RelatorioProducaoPavimentacao() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/relatorios");
  const { profile } = useUserProfile();

  // Filtros
  const [dataIni, setDataIni] = useNavState("RelatorioProducaoPavimentacao.dataIni", "");
  const [dataFim, setDataFim] = useNavState("RelatorioProducaoPavimentacao.dataFim", "");
  const [filtroOgs, setFiltroOgs] = useNavState("RelatorioProducaoPavimentacao.filtroOgs", "");
  const [filtroApontador, setFiltroApontador] = useNavState("RelatorioProducaoPavimentacao.filtroApontador", "");
  const [filtroServico, setFiltroServico] = useNavState("RelatorioProducaoPavimentacao.filtroServico", "");

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<InfraRow[]>([]);
  const [searched, setSearched] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const totalArea = rows.reduce((s, r) => s + (getArea(r) ?? 0), 0);
  const semMaquina = useMemo(() => rows.filter((r) => maquinaNaoInformada(r.tipo_servico, r.maquinas)).length, [rows]);

  const buscar = async () => {
    if (!dataIni || !dataFim || !profile?.company_id) return;
    setLoading(true);
    setSearched(true);
    setErro(null);
    try {
      // 1. RDOs de PAVIMENTAÇÃO (CAUQ) no período — paginado (a API devolve no máximo 1.000 por vez)
      const rdos = await buscarTodasPaginas<any>((de, ate) => {
        let rdoQ = (supabase as any)
          .from("rdo_diarios")
          .select("id, obra_nome, ogs_id, local, data, encarregado, preenchido_por", { count: "exact" })
          .eq("company_id", profile.company_id)
          .or("status_validacao.is.null,status_validacao.neq.rascunho")
          .eq("tipo_rdo", "CAUQ")
          .gte("data", dataIni)
          .lte("data", dataFim);
        if (filtroOgs.trim()) rdoQ = rdoQ.ilike("obra_nome", `%${filtroOgs.trim()}%`);
        if (filtroApontador.trim()) rdoQ = rdoQ.ilike("preenchido_por", `%${filtroApontador.trim()}%`);
        return rdoQ.order("data", { ascending: false }).order("id").range(de, ate);
      });
      if (rdos.length === 0) { setRows([]); setLoading(false); return; }

      const rdoIds = rdos.map((r: any) => r.id);
      const ogsIds = Array.from(new Set(rdos.map((r: any) => r.ogs_id).filter(Boolean)));
      const ogsNumbers = Array.from(new Set(rdos.map((r: any) => r.obra_nome).filter(Boolean)));
      const rdoMap: Record<string, any> = {};
      rdos.forEach((r: any) => { rdoMap[r.id] = r; });

      // 2. OGS Reference para Local (prioriza ogs_id; fallback por ogs_number)
      let ogsById: Record<string, any> = {};
      let ogsByNumber: Record<string, any> = {};
      if (ogsIds.length > 0) {
        const { data: ogsRefsById } = await (supabase as any)
          .from("ogs_reference")
          .select("id, ogs_number, location_address")
          .eq("company_id", profile.company_id)
          .in("id", ogsIds);
        (ogsRefsById || []).forEach((o: any) => { ogsById[o.id] = o; });
      }
      if (ogsNumbers.length > 0) {
        const { data: ogsRefsByNumber } = await (supabase as any)
          .from("ogs_reference")
          .select("id, ogs_number, location_address")
          .eq("company_id", profile.company_id)
          .in("ogs_number", ogsNumbers);
        (ogsRefsByNumber || []).forEach((o: any) => { ogsByNumber[o.ogs_number] = o; });
      }

      // 3. Produção desses RDOs — em lotes de RDOs (URL curta), sem cortar no limite de 1.000 linhas
      const prods = await buscarPorIds<any>(rdoIds, (lote) => (supabase as any)
        .from("rdo_producao")
        .select("id, rdo_id, tipo_servico, sentido, faixa, sentido_faixa, estaca_inicial, estaca_final, km_inicial, km_final, comprimento_m, largura_m, espessura_cm, area_m2, volume_m3", { count: "exact" })
        .in("rdo_id", lote));

      // 3b. Máquina de cada RDO: fresadora (serviço FRESAGEM) e vibroacabadora (demais serviços)
      const equips = await buscarPorIds<any>(rdoIds, (lote) => (supabase as any)
        .from("rdo_equipamentos")
        .select("rdo_id, frota, categoria, tipo", { count: "exact" })
        .in("rdo_id", lote)
        .or("categoria.ilike.FRESA*,categoria.ilike.VIBRO*,tipo.ilike.FRESA*,tipo.ilike.VIBRO*"));
      const maquinasPorRdo = agruparMaquinasPorRdo(equips);

      // 4. Montar resultado
      let result: InfraRow[] = (prods || []).map((p: any) => {
        const rdo = rdoMap[p.rdo_id];
        const ogsRefById = rdo?.ogs_id ? ogsById[rdo.ogs_id] : null;
        const ogsRefByNumber = ogsByNumber[rdo?.obra_nome];
        const ogsRef = ogsRefById || ogsRefByNumber;
        return {
          data: rdo?.data || "",
          apontador: rdo?.preenchido_por || rdo?.encarregado || null,
          obra_nome: rdo?.obra_nome || "",
          local: rdo?.local || ogsRefById?.location_address || null,
          tipo_servico: p.tipo_servico || null,
          sentido: p.sentido || null,
          faixa: p.faixa || null,
          sentido_faixa: p.sentido_faixa || p.sentido || null,
          estaca_inicial: p.estaca_inicial || null,
          estaca_final: p.estaca_final || null,
          km_inicial: p.km_inicial != null ? parseFloat(String(p.km_inicial)) : null,
          km_final: p.km_final != null ? parseFloat(String(p.km_final)) : null,
          comprimento_m: p.comprimento_m != null ? parseFloat(String(p.comprimento_m)) : null,
          largura_m: p.largura_m != null ? parseFloat(String(p.largura_m)) : null,
          area_m2: p.area_m2 != null ? parseFloat(String(p.area_m2)) : null,
          espessura_cm: p.espessura_cm != null ? parseFloat(String(p.espessura_cm)) : null,
          volume_m3: p.volume_m3 != null ? parseFloat(String(p.volume_m3)) : null,
          maquina_tipo: maquinaDoServico(p.tipo_servico),
          maquinas: frotasDoServico(p.tipo_servico, maquinasPorRdo.get(p.rdo_id)),
        };
      });

      // Filtro por Tipo de Serviço (client-side pois não há coluna de RDO para filtrar)
      if (filtroServico.trim()) {
        const s = filtroServico.trim().toUpperCase();
        result = result.filter(r => (r.tipo_servico || "").toUpperCase().includes(s));
      }

      // Ordenar: data DESC, apontador, ogs
      result.sort((a, b) => b.data.localeCompare(a.data) || (a.apontador || "").localeCompare(b.apontador || "") || a.obra_nome.localeCompare(b.obra_nome));

      setRows(result);
    } catch (err: any) {
      console.error(err);
      setRows([]);
      setErro(err?.message || "Erro ao carregar o relatório");
    } finally {
      setLoading(false);
    }
  };

  useRefazerBusca(searched, !!profile?.company_id, buscar);

  const filtrosTexto = [
    filtroOgs.trim() && `OGS: ${filtroOgs.trim()}`,
    filtroApontador.trim() && `Apontador: ${filtroApontador.trim()}`,
    filtroServico.trim() && `Serviço: ${filtroServico.trim()}`,
  ].filter(Boolean).join(", ");

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur border-b">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={goBack}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <Construction className="h-5 w-5 text-primary" />
          <h1 className="text-lg font-bold text-foreground">Produção de Pavimentação</h1>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-4 space-y-4">
        {/* Card de filtros */}
        <div className="bg-card rounded-xl border border-border p-4 space-y-3">
          {/* Período */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Data Início *</label>
              <Input type="date" value={dataIni} onChange={e => setDataIni(e.target.value)} className="h-11 bg-secondary border-border" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Data Fim *</label>
              <Input type="date" value={dataFim} onChange={e => setDataFim(e.target.value)} className="h-11 bg-secondary border-border" />
            </div>
          </div>

          {/* Filtros opcionais */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">OGS (opcional)</label>
              <Input
                value={filtroOgs}
                onChange={e => setFiltroOgs(e.target.value)}
                placeholder="Ex: 2544"
                className="h-11 bg-secondary border-border"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Apontador (opcional)</label>
              <Input
                value={filtroApontador}
                onChange={e => setFiltroApontador(e.target.value)}
                placeholder="Ex: José Amaro"
                className="h-11 bg-secondary border-border"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Tipo de Serviço (opcional)</label>
              <Input
                value={filtroServico}
                onChange={e => setFiltroServico(e.target.value)}
                placeholder="Ex: SARJETA"
                className="h-11 bg-secondary border-border"
              />
            </div>
          </div>

          <Button
            onClick={buscar}
            disabled={!dataIni || !dataFim || loading}
            className="w-full h-11 rounded-xl font-display font-bold gap-2"
          >
            <Search className="w-4 h-4" />
            {loading ? "Buscando..." : "Gerar Relatório"}
          </Button>
        </div>

        {/* Resultado */}
        {searched && !loading && erro && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Não foi possível carregar: {erro}</div>
        )}

        {searched && !loading && !erro && (
          <>
            {rows.length === 0 ? (
              <div className="bg-card rounded-xl border border-border p-8 text-center text-muted-foreground text-sm">
                Nenhuma produção encontrada para os filtros selecionados.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Barra de resumo + botões */}
                <div className="bg-operational/5 border border-operational/20 rounded-xl px-4 py-3 flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <p className="text-sm font-bold text-operational">
                      {rows.length} linha{rows.length !== 1 ? "s" : ""} encontrada{rows.length !== 1 ? "s" : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Área total: <strong className="text-operational-neutral">{fmtNum(totalArea)} m²</strong>
                      {semMaquina > 0 && <> &nbsp;·&nbsp; <span className="font-semibold text-amber-700">⚠ {semMaquina} linha{semMaquina !== 1 ? "s" : ""} sem fresadora/vibro no RDO</span></>}
                      {filtrosTexto && <> &nbsp;·&nbsp; Filtros: {filtrosTexto}</>}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 text-xs"
                      onClick={() => exportarExcel(dataIni, dataFim, rows)}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 text-xs"
                      onClick={() => exportarPdf(dataIni, dataFim, rows, filtrosTexto)}
                    >
                      <Printer className="w-3.5 h-3.5" /> PDF
                    </Button>
                  </div>
                </div>

                {/* Tabela */}
                <div className="bg-card rounded-xl border border-border overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-muted/50 text-muted-foreground">
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Data</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Apontador</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">OGS</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Local</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Serviço</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Fresadora / Vibro</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Sentido</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Faixa</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Estaca Inicial</th>
                          <th className="text-left px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Estaca Final</th>
                          <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Comp(m)</th>
                          <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Larg(m)</th>
                          <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Área(m²)</th>
                          <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Esp(cm)</th>
                          <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap">Volume(m³)</th>
                          <th className="text-right px-3 py-2.5 border-b border-border font-semibold whitespace-nowrap bg-operational/10 text-operational">TOTAL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => {
                          const { sentido, faixa } = splitSentidoFaixa(r);
                          const area = getArea(r);
                          const vol = getVol(r);
                          return (
                            <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-muted/20"}>
                              <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap font-medium">{fmtDate(r.data)}</td>
                              <td className="px-3 py-2 border-b border-border/50 whitespace-nowrap">{r.apontador || "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 font-medium">{r.obra_nome || "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-muted-foreground max-w-[160px] truncate" title={r.local || ""}>{r.local || "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 font-medium">{r.tipo_servico || "-"}</td>
                              <td
                                className={`px-3 py-2 border-b border-border/50 whitespace-nowrap font-semibold ${maquinaNaoInformada(r.tipo_servico, r.maquinas) ? "bg-amber-50 text-amber-800" : r.maquina_tipo === null ? "text-operational-neutral" : ""}`}
                                title={r.maquina_tipo === null
                                  ? "BGS e Rachão: sem máquina nesta coluna"
                                  : r.maquinas.length
                                    ? (r.maquina_tipo === "FRESADORA" ? "Fresadora lançada no RDO" : "Vibroacabadora lançada no RDO")
                                    : (r.maquina_tipo === "FRESADORA" ? "Nenhuma fresadora lançada nos equipamentos do RDO" : "Nenhuma vibroacabadora lançada nos equipamentos do RDO")}
                              >
                                {maquinaNaoInformada(r.tipo_servico, r.maquinas) ? "⚠ Não informada" : textoMaquina(r)}
                              </td>
                              <td className="px-3 py-2 border-b border-border/50 text-muted-foreground">{sentido}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-muted-foreground">{faixa}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-muted-foreground">{getEstacaInicial(r)}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-muted-foreground">{getEstacaFinal(r)}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right">{getComp(r) != null ? fmtNum(getComp(r)!) : "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right">{r.largura_m != null ? fmtNum(r.largura_m, 3) : "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right font-medium">{area != null ? fmtNum(area) : "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right">{r.espessura_cm != null ? fmtNum(r.espessura_cm, 3) : "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right">{vol != null ? fmtNum(vol, 3) : "-"}</td>
                              <td className="px-3 py-2 border-b border-border/50 text-right font-bold text-operational bg-operational/5">{area != null ? fmtNum(area) : "-"}</td>
                            </tr>
                          );
                        })}
                        {/* Linha de total */}
                        <tr className="bg-muted/50 font-bold">
                          <td colSpan={12} className="px-3 py-2.5 text-right font-bold">TOTAL GERAL</td>
                          <td className="px-3 py-2.5 text-right text-operational">{fmtNum(totalArea)}</td>
                          <td className="px-3 py-2.5"></td>
                          <td className="px-3 py-2.5"></td>
                          <td className="px-3 py-2.5 text-right text-operational bg-operational/10">{fmtNum(totalArea)} m²</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
