import { useNavState, useRefazerBusca } from "@/hooks/useNavState";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { ArrowLeft, Loader2, FileSpreadsheet, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ExportButton } from "@/components/ui/export-button";
import { Input } from "@/components/ui/input";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { useEquipamentoTipos } from "@/hooks/useEquipamentoTipos";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import { supabase } from "@/integrations/supabase/client";
import { fmtNum as fmtNumLib, fmtNumCsv as fmtNumCsvLib } from "@/lib/fmt";
import { escapeHtml } from "@/lib/escapeHtml";

interface AbastecimentoRow {
  id: string;
  equipment_fleet: string | null;
  equipment_type: string | null;
  data: string | null;
  hora: string | null;
  litros: number | null;
  horimetro: number | null;
  km_odometro: number | null;
  ogs: string | null;
  fornecedor: string | null;
  observacao: string | null;
  fonte: string | null;
}

type ConsumoSortBy = "frota" | "tipo" | "litros" | "lancamentos" | "ultimaData";
type ConsumoSortDir = "asc" | "desc";

interface EquipamentoCadastro {
  frota: string;
  tipo: string;
  categoria_rdo?: string | null;
}

function splitOgs(ogs: string | null): { num: string; local: string } {
  if (!ogs) return { num: "-", local: "-" };
  const parts = ogs.split("|").map(s => s.trim());
  return { num: parts[0] || "-", local: parts[1] || "-" };
}

function fmtDate(value: string | null) {
  if (!value) return "-";
  const [y, m, d] = value.split("-");
  if (!y || !m || !d) return value;
  return `${d}/${m}/${y}`;
}

function normTxt(v: string | null | undefined) {
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

function formatLitros(v: number) {
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function labelFonte(fonte: string | null | undefined) {
  const key = (fonte || "manual").toLowerCase();
  if (key === "comboio") return "Comboio";
  if (key === "posto") return "Posto";
  if (key === "shelbox") return "Shelbox";
  if (key === "tanque") return "Tanque";
  if (key === "terceiros") return "Terceiros";
  return "Manual";
}

function exportarExcel(fleet: string, rows: AbastecimentoRow[], ini: string, fim: string) {
  const linhas: string[][] = [];
  linhas.push([`Relatório de Abastecimento — ${fleet === "TODAS" ? "Todas as Frotas" : `Frota ${fleet}`}`]);
  linhas.push([`Período: ${fmtDate(ini)} a ${fmtDate(fim)}`]);
  linhas.push([]);
  linhas.push(["Data", "Frota", "Tipo", "Litros", "Horímetro", "Odômetro", "OGS", "Local", "Fornecedor", "Observação"]);
  rows.forEach(r => {
    const { num, local } = splitOgs(r.ogs);
    linhas.push([
      fmtDate(r.data),
      r.equipment_fleet || "-",
      r.equipment_type || "-",
      r.litros != null ? fmtNumCsvLib(r.litros) : "-",
      r.horimetro != null ? String(r.horimetro) : "-",
      r.km_odometro != null ? String(r.km_odometro) : "-",
      num,
      local,
      r.fornecedor || "-",
      r.observacao || "-",
    ]);
  });
  const total = rows.reduce((s, r) => s + (r.litros || 0), 0);
  linhas.push(["TOTAL", "", "", fmtNumCsvLib(total), "", "", "", "", "", ""]);

  const csv = "\uFEFF" + linhas.map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const frotaSuf = fleet && fleet !== "TODAS" ? `_${fleet.replace(/\s/g,"_")}` : "";
  a.download = `WF_Abastecimento${frotaSuf}_${ini}_a_${fim}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportarPdf(fleet: string, rows: AbastecimentoRow[], ini: string, fim: string) {
  const total = rows.reduce((s, r) => s + (r.litros || 0), 0);
  let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Abastecimento</title><style>
    body{font-family:Inter,system-ui,Arial,sans-serif;padding:20px;color:#333;font-size:12px}
    h1{color:#092239;border-bottom:2px solid #006C88;padding-bottom:6px;font-size:16px}
    table{width:100%;border-collapse:collapse;margin:10px 0;font-size:11px}
    th,td{border:1px solid #C5D5DE;padding:4px 7px;text-align:left}
    th{background:#E9F6F9;font-weight:600}
    .total{font-weight:bold;background:#E9F6F9}
    @media print{body{padding:8px}}
  </style></head><body>
  <h1>⛽ Relatório de Abastecimento</h1>
  <p><strong>${fleet === "TODAS" ? "Todas as Frotas" : `Frota: ${escapeHtml(fleet)}`}</strong> &nbsp;|&nbsp; Período: ${escapeHtml(fmtDate(ini))} a ${escapeHtml(fmtDate(fim))}</p>
  <table>
    <tr><th>Data</th><th>Frota</th><th>Tipo</th><th>Litros</th><th>Horímetro</th><th>Odômetro</th><th>OGS</th><th>Local</th><th>Fornecedor</th></tr>`;
  rows.forEach(r => {
    const { num, local } = splitOgs(r.ogs);
    html += `<tr>
      <td>${escapeHtml(fmtDate(r.data))}</td>
      <td>${escapeHtml(r.equipment_fleet || "-")}</td>
      <td>${escapeHtml(r.equipment_type || "-")}</td>
      <td>${escapeHtml(r.litros != null ? fmtNumLib(r.litros) : "-")}</td>
      <td>${escapeHtml(r.horimetro != null ? r.horimetro : "-")}</td>
      <td>${escapeHtml(r.km_odometro != null ? r.km_odometro : "-")}</td>
      <td>${escapeHtml(num)}</td>
      <td>${escapeHtml(local)}</td>
      <td>${escapeHtml(r.fornecedor || "-")}</td>
    </tr>`;
  });
  html += `<tr class="total"><td colspan="3">TOTAL</td><td>${escapeHtml(fmtNumLib(total))} L</td><td colspan="5"></td></tr>`;
  html += `</table></body></html>`;

  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
}

export default function RelatorioAbastecimento() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/relatorios");
  const [searchParams] = useSearchParams();
  const { categorias } = useEquipamentoTipos();

  const iniParam = searchParams.get("ini") || "";
  const fimParam = searchParams.get("fim") || "";
  const today = new Date().toISOString().split("T")[0];
  const primeiroDiaMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split("T")[0];

  // Filtros
  const [tipoPeriodo, setTipoPeriodo] = useNavState<"dia" | "periodo">("RelatorioAbastecimento.tipoPeriodo", iniParam && iniParam !== fimParam ? "periodo" : "periodo");
  const [dataDia, setDataDia] = useNavState("RelatorioAbastecimento.dataDia", iniParam || today);
  const [dataIni, setDataIni] = useNavState("RelatorioAbastecimento.dataIni", iniParam || primeiroDiaMes);
  const [dataFim, setDataFim] = useNavState("RelatorioAbastecimento.dataFim", fimParam || today);

  // Seleção tipo → subtipo → frota (padrão do sistema)
  const [tipoEquip, setTipoEquip] = useNavState("RelatorioAbastecimento.tipoEquip", "__todos__");
  const [subtipoEquip, setSubtipoEquip] = useNavState("RelatorioAbastecimento.subtipoEquip", "__todos__");
  const [frotaSel, setFrotaSel] = useNavState("RelatorioAbastecimento.frotaSel", "__todas__");
  const [ogsFiltro, setOgsFiltro] = useNavState("RelatorioAbastecimento.ogsFiltro", "");
  const [consumoBusca, setConsumoBusca] = useNavState("RelatorioAbastecimento.consumoBusca", "");
  const [consumoSortBy, setConsumoSortBy] = useNavState<ConsumoSortBy>("RelatorioAbastecimento.consumoSortBy", "litros");
  const [consumoSortDir, setConsumoSortDir] = useNavState<ConsumoSortDir>("RelatorioAbastecimento.consumoSortDir", "desc");

  // Dados auxiliares
  const [equipamentos, setEquipamentos] = useState<EquipamentoCadastro[]>([]);

  // Resultados
  const [loading, setLoading] = useState(false);
  const [buscado, setBuscado] = useState(false);
  const [rows, setRows] = useState<AbastecimentoRow[]>([]);

  const ini = tipoPeriodo === "dia" ? dataDia : dataIni;
  const fim = tipoPeriodo === "dia" ? dataDia : dataFim;

  // Carregar equipamentos ativos do banco
  useEffect(() => {
    (supabase as any)
      .from("equipamentos")
      .select("frota,tipo,categoria_rdo")
      .in("status", ["ativo", "Operando"])
      .order("tipo")
      .order("frota")
      .then(({ data }: { data: EquipamentoCadastro[] | null }) => {
        setEquipamentos(data || []);
      });
  }, []);

  const categoriasDisponiveis = useMemo(() => {
    return categorias.filter((cat) =>
      cat.tipos.some((t) => equipamentos.some((e) => normTxt(e.tipo) === normTxt(t.tipoValor)))
    );
  }, [categorias, equipamentos]);

  const subtiposDisponiveis = useMemo(() => {
    if (tipoEquip === "__todos__") return [] as Array<{ value: string; label: string }>;
    const cat = categorias.find((c) => c.key === tipoEquip);
    if (!cat) return [] as Array<{ value: string; label: string }>;

    return cat.tipos
      .filter((t) => equipamentos.some((e) => normTxt(e.tipo) === normTxt(t.tipoValor)))
      .map((t) => ({ value: t.tipoValor, label: t.label }));
  }, [categorias, equipamentos, tipoEquip]);

  const frotasDisponiveis = useMemo(() => {
    if (subtipoEquip === "__todos__") return [] as string[];
    return equipamentos
      .filter((e) => normTxt(e.tipo) === normTxt(subtipoEquip))
      .map((e) => e.frota)
      .filter(Boolean)
      .sort((a, b) => String(a).localeCompare(String(b), "pt-BR"));
  }, [equipamentos, subtipoEquip]);

  // Reset em cascata
  const handleTipoChange = (tipo: string) => {
    setTipoEquip(tipo);
    setSubtipoEquip("__todos__");
    setFrotaSel("__todas__");
  };

  const handleSubtipoChange = (subtipo: string) => {
    setSubtipoEquip(subtipo);
    setFrotaSel("__todas__");
  };

  const carregar = async () => {
    setLoading(true);
    setBuscado(true);
    let query = (supabase as any)
      .from("abastecimentos")
      .select("id,equipment_fleet,equipment_type,data,hora,litros,horimetro,km_odometro,ogs,fornecedor,observacao,fonte")
      .gte("data", ini)
      .lte("data", fim)
      .order("data", { ascending: false })
      .order("equipment_fleet", { ascending: true });

    if (frotaSel !== "__todas__") {
      query = query.eq("equipment_fleet", frotaSel);
    } else if (subtipoEquip !== "__todos__") {
      if (frotasDisponiveis.length === 0) {
        setRows([]);
        setLoading(false);
        return;
      }
      query = query.in("equipment_fleet", frotasDisponiveis);
    } else if (tipoEquip !== "__todos__") {
      const cat = categorias.find((c) => c.key === tipoEquip);
      const frotasDaCategoria = (cat?.tipos || [])
        .flatMap((t) => equipamentos.filter((e) => normTxt(e.tipo) === normTxt(t.tipoValor)).map((e) => e.frota))
        .filter(Boolean) as string[];

      const frotasUnicas = Array.from(new Set(frotasDaCategoria));
      if (frotasUnicas.length === 0) {
        setRows([]);
        setLoading(false);
        return;
      }
      query = query.in("equipment_fleet", frotasUnicas);
    }

    if (ogsFiltro.trim()) {
      query = query.ilike("ogs", `%${ogsFiltro.trim()}%`);
    }

    const { data } = await query;
    setRows((data || []) as AbastecimentoRow[]);
    setLoading(false);
  };

  useRefazerBusca(buscado, equipamentos.length > 0 && categorias.length > 0, carregar);

  const totalLitros = useMemo(() => rows.reduce((s, r) => s + (r.litros || 0), 0), [rows]);

  const consumoFiltrado = useMemo(() => {
    const q = consumoBusca.trim().toLowerCase();
    if (!q) return rows;

    return rows.filter((row) => {
      const alvo = `${row.equipment_fleet || ""} ${row.equipment_type || ""} ${row.ogs || ""}`.toLowerCase();
      return alvo.includes(q);
    });
  }, [rows, consumoBusca]);

  const consumoPorFonte = useMemo(() => {
    const map = new Map<string, { fonte: string; litros: number; lancamentos: number }>();

    consumoFiltrado.forEach((row) => {
      const fonte = (row.fonte || "manual").toLowerCase();
      const atual = map.get(fonte) || { fonte, litros: 0, lancamentos: 0 };
      atual.litros += Number(row.litros) || 0;
      atual.lancamentos += 1;
      map.set(fonte, atual);
    });

    return Array.from(map.values()).sort((a, b) => b.litros - a.litros);
  }, [consumoFiltrado]);

  const consumoPorFrota = useMemo(() => {
    const map = new Map<string, { frota: string; tipo: string; litros: number; lancamentos: number; ultimaData: string }>();

    consumoFiltrado.forEach((row) => {
      const frota = (row.equipment_fleet || "Sem Frota").trim() || "Sem Frota";
      const atual = map.get(frota) || {
        frota,
        tipo: row.equipment_type || "-",
        litros: 0,
        lancamentos: 0,
        ultimaData: row.data || "",
      };

      atual.litros += Number(row.litros) || 0;
      atual.lancamentos += 1;
      if ((row.data || "") > atual.ultimaData) atual.ultimaData = row.data || "";
      if (!atual.tipo || atual.tipo === "-") atual.tipo = row.equipment_type || "-";

      map.set(frota, atual);
    });

    return Array.from(map.values());
  }, [consumoFiltrado]);

  const consumoPorFrotaOrdenado = useMemo(() => {
    const list = [...consumoPorFrota];
    const dir = consumoSortDir === "asc" ? 1 : -1;

    list.sort((a, b) => {
      if (consumoSortBy === "frota") return a.frota.localeCompare(b.frota, "pt-BR", { sensitivity: "base", numeric: true }) * dir;
      if (consumoSortBy === "tipo") return (a.tipo || "").localeCompare((b.tipo || ""), "pt-BR", { sensitivity: "base", numeric: true }) * dir;
      if (consumoSortBy === "litros") return (a.litros - b.litros) * dir;
      if (consumoSortBy === "lancamentos") return (a.lancamentos - b.lancamentos) * dir;
      return (a.ultimaData || "").localeCompare(b.ultimaData || "") * dir;
    });

    return list;
  }, [consumoPorFrota, consumoSortBy, consumoSortDir]);

  function alternarOrdenacaoConsumo(coluna: ConsumoSortBy) {
    if (consumoSortBy === coluna) {
      setConsumoSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }

    setConsumoSortBy(coluna);
    setConsumoSortDir(coluna === "frota" || coluna === "tipo" || coluna === "ultimaData" ? "asc" : "desc");
  }

  function marcadorOrdenacao(coluna: ConsumoSortBy) {
    if (consumoSortBy !== coluna) return "";
    return consumoSortDir === "asc" ? "↑" : "↓";
  }

  function exportarPainelConsumoCsv() {
    if (consumoPorFrotaOrdenado.length === 0) return;

    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Frota", "Tipo", "Litros", "Lancamentos", "UltimaData"].join(";");
    const linhas = consumoPorFrotaOrdenado.map((item) => [
      esc(item.frota),
      esc(item.tipo || "-"),
      esc(formatLitros(item.litros)),
      esc(item.lancamentos),
      esc(fmtDate(item.ultimaData) || "-"),
    ].join(";"));

    const csv = [header, ...linhas].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `painel-consumo-abastecimento-${ini}-a-${fim}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const labelFrota = frotaSel !== "__todas__"
    ? frotaSel
    : subtipoEquip !== "__todos__"
      ? subtipoEquip
      : tipoEquip !== "__todos__"
        ? (categorias.find((c) => c.key === tipoEquip)?.label || tipoEquip)
        : "Todas as Frotas";
  const { trail, goTo } = useNavigationTrail({ label: `Relatório Abastecimento · ${labelFrota}` });

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <LogoHomeButton className="h-10 object-contain" />
        <div className="flex-1">
          <span className="block font-display font-extrabold text-sm text-primary-foreground">Relatório Abastecimento</span>
          <span className="block text-[11px] text-primary-foreground/80">{labelFrota}</span>
        </div>
      </header>

      <div className="px-4 pb-2 bg-header-gradient">
        <NavigationTrail trail={trail} onSelect={goTo} />
      </div>

      <main className="max-w-3xl mx-auto p-4 space-y-3">
        {/* Filtros */}
        <div className="rdo-card space-y-3">

          {/* Período */}
          <div className="flex gap-2">
            <button onClick={() => setTipoPeriodo("dia")}
              className={`flex-1 py-2 rounded-xl text-sm font-semibold border transition-colors ${tipoPeriodo === "dia" ? "bg-primary text-white border-primary" : "bg-white text-muted-foreground border-border"}`}>
              📅 Dia
            </button>
            <button onClick={() => setTipoPeriodo("periodo")}
              className={`flex-1 py-2 rounded-xl text-sm font-semibold border transition-colors ${tipoPeriodo === "periodo" ? "bg-primary text-white border-primary" : "bg-white text-muted-foreground border-border"}`}>
              📆 Período
            </button>
          </div>

          {tipoPeriodo === "dia" ? (
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground font-medium">Data</span>
              <Input type="date" value={dataDia} onChange={e => setDataDia(e.target.value)} className="h-11 rounded-xl" />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground font-medium">De</span>
                <Input type="date" value={dataIni} onChange={e => setDataIni(e.target.value)} className="h-11 rounded-xl" />
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground font-medium">Até</span>
                <Input type="date" value={dataFim} onChange={e => setDataFim(e.target.value)} className="h-11 rounded-xl" />
              </div>
            </div>
          )}

          {/* Tipo de equipamento */}
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground font-medium">Tipo de equipamento</span>
            <select
              value={tipoEquip}
              onChange={e => handleTipoChange(e.target.value)}
              className="w-full h-11 rounded-xl border border-border bg-secondary px-3 text-sm"
            >
              <option value="__todos__">Todos os tipos</option>
              {categoriasDisponiveis.map(cat => <option key={cat.key} value={cat.key}>{cat.label}</option>)}
            </select>
          </div>

          {/* Subtipo */}
          {tipoEquip !== "__todos__" && (
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground font-medium">Subtipo</span>
              <select
                value={subtipoEquip}
                onChange={e => handleSubtipoChange(e.target.value)}
                className="w-full h-11 rounded-xl border border-border bg-secondary px-3 text-sm"
              >
                <option value="__todos__">Todos os subtipos</option>
                {subtiposDisponiveis.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
          )}

          {/* Frota */}
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground font-medium">
              Frota {subtipoEquip !== "__todos__" ? `— ${subtipoEquip}` : tipoEquip !== "__todos__" ? "(selecione subtipo para refinar)" : ""}
            </span>
            <select
              value={frotaSel}
              onChange={e => setFrotaSel(e.target.value)}
              className="w-full h-11 rounded-xl border border-border bg-secondary px-3 text-sm"
              disabled={subtipoEquip === "__todos__" || frotasDisponiveis.length === 0}
            >
              <option value="__todas__">
                {subtipoEquip !== "__todos__" ? `Todas as ${subtipoEquip}` : "Selecione subtipo primeiro"}
              </option>
              {frotasDisponiveis.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>

          {/* Busca por OGS */}
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground font-medium">Busca por OGS (opcional)</span>
            <Input
              placeholder="Ex: 2509"
              value={ogsFiltro}
              onChange={e => setOgsFiltro(e.target.value)}
              className="h-11 rounded-xl"
            />
          </div>

          <Button onClick={carregar} className="w-full h-11 rounded-xl font-bold gap-2">
            🔍 Buscar
          </Button>
        </div>

        {/* Exportar */}
        {!loading && rows.length > 0 && (
          <div className="flex gap-2">
            <ExportButton variant="outline" size="sm" className="gap-2 text-xs"
              onClick={() => exportarPdf(labelFrota, rows, ini, fim)}>
              <Printer className="w-3.5 h-3.5" /> PDF
            </ExportButton>
            <ExportButton variant="outline" size="sm" className="gap-2 text-xs"
              onClick={() => exportarExcel(labelFrota, rows, ini, fim)}>
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </ExportButton>
          </div>
        )}

        {/* Resultados */}
        {loading ? (
          <div className="rdo-card py-10 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
          </div>
        ) : !buscado ? (
          <div className="rdo-card py-10 text-center text-muted-foreground text-sm">
            Selecione os filtros acima e clique em Buscar.
          </div>
        ) : rows.length === 0 ? (
          <div className="rdo-card py-10 text-center text-muted-foreground text-sm">
            Nenhum abastecimento encontrado para os filtros selecionados.
          </div>
        ) : (
          <>
            {/* Resumo */}
            <div className="rdo-card bg-operational/5 border-operational/20 flex items-center justify-between">
              <span className="text-sm text-operational-neutral">{rows.length} abastecimento{rows.length !== 1 ? "s" : ""}</span>
              <span className="text-sm font-bold text-operational">Total: {fmtNumLib(totalLitros)} L</span>
            </div>

            {/* Tabela compacta */}
            <div className="rdo-card p-0 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-muted/50 border-b border-border">
                      <th className="text-left py-2.5 px-3 font-semibold">Data</th>
                      <th className="text-left py-2.5 px-3 font-semibold">Frota</th>
                      <th className="text-left py-2.5 px-3 font-semibold">Tipo</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Litros</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Horím.</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Odôm.</th>
                      <th className="text-left py-2.5 px-3 font-semibold">OGS</th>
                      <th className="text-left py-2.5 px-3 font-semibold">Local</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const { num, local } = splitOgs(r.ogs);
                      return (
                        <tr key={r.id} className={`border-b border-border/50 ${i % 2 === 0 ? "" : "bg-muted/20"}`}>
                          <td className="py-2 px-3 whitespace-nowrap">{fmtDate(r.data)}</td>
                          <td className="py-2 px-3 font-medium">{r.equipment_fleet || "-"}</td>
                          <td className="py-2 px-3 text-muted-foreground">{r.equipment_type || "-"}</td>
                          <td className="py-2 px-3 text-right font-semibold text-operational">{r.litros != null ? fmtNumLib(r.litros) : "-"}</td>
                          <td className="py-2 px-3 text-right">{r.horimetro != null ? r.horimetro : "-"}</td>
                          <td className="py-2 px-3 text-right">{r.km_odometro != null ? r.km_odometro : "-"}</td>
                          <td className="py-2 px-3 font-medium">{num}</td>
                          <td className="py-2 px-3 text-muted-foreground">{local}</td>
                        </tr>
                      );
                    })}
                    <tr className="bg-operational/5 font-bold border-t-2 border-operational/30">
                      <td colSpan={3} className="py-2 px-3">TOTAL</td>
                      <td className="py-2 px-3 text-right text-operational">{fmtNumLib(totalLitros)}</td>
                      <td colSpan={4} />
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
