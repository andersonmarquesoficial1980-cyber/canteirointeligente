import { useNavState } from "@/hooks/useNavState";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { Button } from "@/components/ui/button";
import { ExportButton } from "@/components/ui/export-button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, ChevronDown, ChevronUp, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import * as XLSX from "xlsx";

type Diario = {
  id: string;
  date: string | null;
  operator_name: string | null;
  operator_solo: string | null;
  equipment_type: string | null;
  equipment_fleet: string | null;
  ogs_number: string | null;
  client_name: string | null;
  location_address: string | null;
  meter_initial: number | null;
  meter_final: number | null;
  odometer_initial: number | null;
  odometer_final: number | null;
  work_status: string | null;
  period: string | null;
  fresagem_type: string | null;
  fuel_type: string | null;
  fuel_liters: number | null;
  fuel_meter: number | null;
  observations: string | null;
  created_at: string | null;
  status: string | null;
  user_id?: string | null;
  created_by?: string | null;
};

// Ordena apontamentos respeitando turno noturno (virada de meia-noite)
// Horários antes de 07:00 são tratados como "dia seguinte"
const sortTimeEntries = (entries: TimeEntry[]): TimeEntry[] => {
  const toMinutes = (t: string | null): number => {
    if (!t) return 0;
    const [h, m] = t.split(":").map(Number);
    const mins = (h ?? 0) * 60 + (m ?? 0);
    // Considera horas de madrugada (< 7h) como pertencentes ao dia seguinte
    return mins < 7 * 60 ? mins + 24 * 60 : mins;
  };
  return [...entries].sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time));
};

type TimeEntry = {
  id: string;
  diary_id: string | null;
  start_time: string | null;
  end_time: string | null;
  activity: string | null;
  description: string | null;
  origin: string | null;
  destination: string | null;
};

type ProductionArea = {
  id: string;
  diary_id: string | null;
  length_m: number | null;
  width_m: number | null;
  thickness_cm: number | null;
  m2: number | null;
  m3: number | null;
};

type BitEntry = {
  id: string;
  diary_id: string;
  quantity: number;
  brand: string;
  horimeter: string | null;
  status: string;
};

type KmaOperation = {
  id: string;
  diary_id: string;
  operation_type: string | null;
  cap_type: string | null;
  cap_supplier: string | null;
  cap_qty_ton: number | null;
  cap_nf_number: string | null;
  filer_type: string | null;
  filer_supplier: string | null;
  filer_qty_ton: number | null;
  aggregates_supplier: string | null;
  silo1_material: string | null;
  silo1_qty: number | null;
  silo2_material: string | null;
  silo2_qty: number | null;
  water_liters: number | null;
  water_supplier: string | null;
  total_volume_machined_ton: number | null;
};

const MONTHS = [
  { v: "01", l: "Janeiro" },
  { v: "02", l: "Fevereiro" },
  { v: "03", l: "Março" },
  { v: "04", l: "Abril" },
  { v: "05", l: "Maio" },
  { v: "06", l: "Junho" },
  { v: "07", l: "Julho" },
  { v: "08", l: "Agosto" },
  { v: "09", l: "Setembro" },
  { v: "10", l: "Outubro" },
  { v: "11", l: "Novembro" },
  { v: "12", l: "Dezembro" },
];

function fmtDate(d?: string | null) {
  if (!d) return "-";
  const [y, m, day] = d.split("-");
  if (!y || !m || !day) return d;
  return `${day}/${m}/${y}`;
}

function fmtDateTime(d?: string | null) {
  if (!d) return "-";
  const parsed = new Date(d);
  if (Number.isNaN(parsed.getTime())) return d;
  return parsed.toLocaleString("pt-BR");
}

function toNum(v?: number | null) {
  return typeof v === "number" && !Number.isNaN(v) ? v : 0;
}

function getMonthRange(year: string, month: string) {
  const y = Number(year);
  const m = Number(month);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    ini: `${year}-${month}-01`,
    fim: `${year}-${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function getHoras(diario: Diario) {
  const meterIni = diario.meter_initial;
  const meterFim = diario.meter_final;
  if (typeof meterIni === "number" && typeof meterFim === "number" && meterFim >= meterIni) {
    return meterFim - meterIni;
  }

  const odoIni = diario.odometer_initial;
  const odoFim = diario.odometer_final;
  if (typeof odoIni === "number" && typeof odoFim === "number" && odoFim >= odoIni) {
    return odoFim - odoIni;
  }

  return 0;
}

// Tipos de equipamento que usam odômetro em vez de horímetro
const EQUIPMENT_USES_ODOMETER = [
  "caminhão",
  "caminhoes",
  "caminhôes",
  "caminhão",
  "veículo",
  "veiculo",
  "veículos",
  "veiculos",
  "comboio",
  "carreta",
  "carretas",
];

function getMarcador(diario: Diario) {
  // Determina qual medição usar baseado no tipo de equipamento
  const equipType = (diario.equipment_type || diario.equipment_fleet || "").toLowerCase().trim();
  const usesOdometer = EQUIPMENT_USES_ODOMETER.some(type => equipType.includes(type));

  if (usesOdometer) {
    return {
      label: "Odômetro",
      ini: diario.odometer_initial,
      fim: diario.odometer_final,
    };
  }

  // Para qualquer outro equipamento (Fresadora, Rolo, etc), usa horímetro
  return {
    label: "Horímetro",
    ini: diario.meter_initial,
    fim: diario.meter_final,
  };
}

export default function RelatorioEquipamento() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/relatorios");
  const { fleet, frota } = useParams<{ fleet?: string; frota?: string }>();
  const fleetParam = (frota || fleet || "").trim();
  const [searchParams] = useSearchParams();

  const now = new Date();
  const monthNow = String(now.getMonth() + 1).padStart(2, "0");
  const yearNow = String(now.getFullYear());

  // Suporte a modo período (ini+fim) E modo mês
  const urlIni = searchParams.get("ini");
  const urlFim = searchParams.get("fim");
  const modoPeriodo = Boolean(urlIni && urlFim);

  // Lê sempre da URL para garantir sincronia após navigate
  const mes = searchParams.get("mes") || monthNow;
  const ano = searchParams.get("ano") || yearNow;
  const returnTo = searchParams.get("returnTo") || "";
  const breadcrumbLabel = `Relatório ${fleetParam || "Equipamento"}`;
  const { trail, goTo } = useNavigationTrail({ label: breadcrumbLabel });
  const returnToQuery = returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : "";
  const setMes = (v: string) => navigate(`/relatorios/equipamento/${encodeURIComponent(fleetParam)}?mes=${v}&ano=${searchParams.get("ano") || yearNow}${returnToQuery}`, { replace: true });
  const setAno = (v: string) => navigate(`/relatorios/equipamento/${encodeURIComponent(fleetParam)}?mes=${searchParams.get("mes") || monthNow}&ano=${v}${returnToQuery}`, { replace: true });
  const [loading, setLoading] = useState(false);
  const [diarios, setDiarios] = useState<Diario[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, string>>({});
  const [areasMap, setAreasMap] = useState<Record<string, { m2: number; m3: number }>>({});
  const [selectedDiaryId, setSelectedDiaryId] = useNavState<string | null>("RelatorioEquipamento.selectedDiaryId", null);
  const [timeEntriesMap, setTimeEntriesMap] = useState<Record<string, TimeEntry[]>>({});
  const [areasDetailMap, setAreasDetailMap] = useState<Record<string, ProductionArea[]>>({});
  const [bitsMap, setBitsMap] = useState<Record<string, BitEntry[]>>({});
  const [kmaOperationsMap, setKmaOperationsMap] = useState<Record<string, KmaOperation | null>>({});

  const fetchPeriodo = useCallback(async () => {
    if (!fleetParam) return;
    setLoading(true);

    // Modo período (ini+fim da URL) ou modo mês
    const { ini, fim } = modoPeriodo && urlIni && urlFim
      ? { ini: urlIni, fim: urlFim }
      : getMonthRange(ano, mes);

    const { data: diariosRows, error: diariosError } = await supabase
      .from("equipment_diaries")
      .select("*")
      .ilike("equipment_fleet", fleetParam)
      .or("status.is.null,status.neq.rascunho")
      .gte("date", ini)
      .lte("date", fim)
      .order("date", { ascending: false });

    if (diariosError) {
      console.error("Erro ao buscar diários:", diariosError);
      setDiarios([]);
      setAreasMap({});
      setProfilesMap({});
      setTimeEntriesMap({});
      setAreasDetailMap({});
      setBitsMap({});
      setKmaOperationsMap({});
      setSelectedDiaryId(null);
      setLoading(false);
      return;
    }

    const rows = (diariosRows || []) as Diario[];
    setDiarios(rows);

    if (rows.length === 0) {
      setAreasMap({});
      setProfilesMap({});
      setTimeEntriesMap({});
      setAreasDetailMap({});
      setBitsMap({});
      setKmaOperationsMap({});
      setSelectedDiaryId(null);
      setLoading(false);
      return;
    }

    const diaryIds = rows.map((d) => d.id);
    const userIds = Array.from(new Set(rows.map((d) => d.user_id).filter(Boolean))) as string[];

    // Busca tudo de uma vez — detalhes completos para todos os diários do período
    const [areasRes, profilesRes, timeRes, prodDetailRes, bitsRes, kmaRes] = await Promise.all([
      supabase.from("equipment_production_areas").select("diary_id,m2,m3").in("diary_id", diaryIds),
      userIds.length > 0
        ? supabase.from("profiles").select("user_id,nome_completo").in("user_id", userIds)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("equipment_time_entries").select("id,diary_id,start_time,end_time,activity,description,origin,destination").in("diary_id", diaryIds).order("start_time", { ascending: true }),
      supabase.from("equipment_production_areas").select("id,diary_id,length_m,width_m,thickness_cm,m2,m3").in("diary_id", diaryIds),
      supabase.from("bit_entries").select("id,diary_id,quantity,brand,horimeter,status").in("diary_id", diaryIds),
      supabase.from("kma_operations").select("*").in("diary_id", diaryIds),
    ]);

    // Agrupa áreas (resumo)
    const groupedAreas: Record<string, { m2: number; m3: number }> = {};
    (areasRes.data || []).forEach((a: any) => {
      if (!a?.diary_id) return;
      if (!groupedAreas[a.diary_id]) groupedAreas[a.diary_id] = { m2: 0, m3: 0 };
      groupedAreas[a.diary_id].m2 += toNum(a.m2);
      groupedAreas[a.diary_id].m3 += toNum(a.m3);
    });

    // Perfis
    const profileByUser: Record<string, string> = {};
    (profilesRes.data || []).forEach((p: any) => {
      if (p?.user_id) profileByUser[p.user_id] = p.nome_completo || "-";
    });

    // Agrupa time entries por diary_id
    const timeByDiary: Record<string, TimeEntry[]> = {};
    diaryIds.forEach(id => { timeByDiary[id] = []; });
    (timeRes.data || []).forEach((t: any) => {
      if (t?.diary_id) {
        if (!timeByDiary[t.diary_id]) timeByDiary[t.diary_id] = [];
        timeByDiary[t.diary_id].push(t as TimeEntry);
      }
    });
    // Reordena cada grupo respeitando virada de meia-noite
    Object.keys(timeByDiary).forEach(id => {
      timeByDiary[id] = sortTimeEntries(timeByDiary[id]);
    });

    // Agrupa produção detalhada por diary_id
    const areasByDiary: Record<string, ProductionArea[]> = {};
    diaryIds.forEach(id => { areasByDiary[id] = []; });
    (prodDetailRes.data || []).forEach((a: any) => {
      if (a?.diary_id) {
        if (!areasByDiary[a.diary_id]) areasByDiary[a.diary_id] = [];
        areasByDiary[a.diary_id].push(a as ProductionArea);
      }
    });

    // Agrupa bits por diary_id
    const bitsByDiary: Record<string, BitEntry[]> = {};
    diaryIds.forEach(id => { bitsByDiary[id] = []; });
    (bitsRes.data || []).forEach((b: any) => {
      if (b?.diary_id) {
        if (!bitsByDiary[b.diary_id]) bitsByDiary[b.diary_id] = [];
        bitsByDiary[b.diary_id].push(b as BitEntry);
      }
    });

    // Mapa de operação KMA por diário (1 registro por diary)
    const kmaByDiary: Record<string, KmaOperation | null> = {};
    diaryIds.forEach(id => { kmaByDiary[id] = null; });
    (kmaRes.data || []).forEach((k: any) => {
      if (k?.diary_id && !kmaByDiary[k.diary_id]) {
        kmaByDiary[k.diary_id] = k as KmaOperation;
      }
    });

    setAreasMap(groupedAreas);
    setProfilesMap(profileByUser);
    setTimeEntriesMap(timeByDiary);
    setAreasDetailMap(areasByDiary);
    setBitsMap(bitsByDiary);
    setKmaOperationsMap(kmaByDiary);

    setSelectedDiaryId((prev) => {
      if (prev && rows.some((r) => r.id === prev)) return prev;
      return rows[0]?.id || null;
    });

    setLoading(false);
  }, [ano, fleetParam, mes, modoPeriodo, urlIni, urlFim]);

  const loadDiaryDetails = useCallback(async (diaryId: string) => {
    // Se já foi populado pelo fetchPeriodo (array existe, mesmo vazio), não rebusca
    const hasTimes = diaryId in timeEntriesMap;
    const hasAreas = diaryId in areasDetailMap;
    const hasBits = diaryId in bitsMap;
    const hasKma = diaryId in kmaOperationsMap;
    if (hasTimes && hasAreas && hasBits && hasKma) return;

    const [timeRes, prodRes, bitsRes, kmaRes] = await Promise.all([
      supabase
        .from("equipment_time_entries")
        .select("id,diary_id,start_time,end_time,activity,description,origin,destination")
        .eq("diary_id", diaryId)
        .order("start_time", { ascending: true }),
      supabase
        .from("equipment_production_areas")
        .select("id,diary_id,length_m,width_m,thickness_cm,m2,m3")
        .eq("diary_id", diaryId),
      supabase
        .from("bit_entries")
        .select("id,diary_id,quantity,brand,horimeter,status")
        .eq("diary_id", diaryId),
      supabase
        .from("kma_operations")
        .select("*")
        .eq("diary_id", diaryId)
        .limit(1),
    ]);

    if (timeRes.error) console.error("Erro ao buscar apontamentos:", timeRes.error);
    if (prodRes.error) console.error("Erro ao buscar áreas de produção:", prodRes.error);
    if (bitsRes.error) console.error("Erro ao buscar bits:", bitsRes.error);
    if (kmaRes.error) console.error("Erro ao buscar operação KMA:", kmaRes.error);

    setTimeEntriesMap((prev) => ({
      ...prev,
      [diaryId]: sortTimeEntries((timeRes.data || []) as TimeEntry[]),
    }));
    setAreasDetailMap((prev) => ({
      ...prev,
      [diaryId]: (prodRes.data || []) as ProductionArea[],
    }));
    setBitsMap((prev) => ({
      ...prev,
      [diaryId]: (bitsRes.data || []) as BitEntry[],
    }));
    setKmaOperationsMap((prev) => ({
      ...prev,
      [diaryId]: ((kmaRes.data || [])[0] as KmaOperation | undefined) ?? null,
    }));
  }, [areasDetailMap, bitsMap, kmaOperationsMap, timeEntriesMap]);

  useEffect(() => {
    fetchPeriodo();
  }, [fetchPeriodo]);

  useEffect(() => {
    if (selectedDiaryId) {
      loadDiaryDetails(selectedDiaryId);
    }
  }, [loadDiaryDetails, selectedDiaryId]);

  const selectedDiary = useMemo(() => diarios.find((d) => d.id === selectedDiaryId) || null, [diarios, selectedDiaryId]);
  const selectedTimeEntries = selectedDiaryId ? (timeEntriesMap[selectedDiaryId] || []) : [];
  const selectedAreas = selectedDiaryId ? (areasDetailMap[selectedDiaryId] || []) : [];
  const selectedBits = selectedDiaryId ? (bitsMap[selectedDiaryId] || []) : [];
  const selectedKmaOperation = selectedDiaryId ? (kmaOperationsMap[selectedDiaryId] || null) : null;

  const mesLabel = MONTHS.find((m) => m.v === mes)?.l || mes;
  const periodoLabel = modoPeriodo && urlIni && urlFim
    ? `${urlIni.split("-").reverse().join("/")} a ${urlFim.split("-").reverse().join("/")}`
    : `${mesLabel}/${ano}`;

  const onChangeMes = setMes;
  const onChangeAno = setAno;

  function abrirDetalhe(diaryId: string) {
    setSelectedDiaryId((prev) => (prev === diaryId ? null : diaryId));
    if (selectedDiaryId !== diaryId) {
      loadDiaryDetails(diaryId);
    }
  }

  function fmtNum(val: any): string {
    if (val === null || val === undefined || val === "") return "-";
    return String(val).replace(".", ",");
  }

  function exportarExcel() {
    if (!selectedDiary) return;
    const wb = XLSX.utils.book_new();
    const marcador = getMarcador(selectedDiary);
    const lancadoPor = (selectedDiary.user_id && profilesMap[selectedDiary.user_id]) || selectedDiary.created_by || "-";
    const rows: any[][] = [];

    // Cabeçalho
    rows.push(["RELATÓRIO DE EQUIPAMENTO"]);
    rows.push([]);
    rows.push(["Frota:", selectedDiary.equipment_fleet || "-", "Tipo:", selectedDiary.equipment_type || "-"]);
    rows.push(["Data:", fmtDate(selectedDiary.date), "Turno:", selectedDiary.period || "-"]);
    rows.push(["Operador:", selectedDiary.operator_name || "-", "Auxiliar/Solo:", selectedDiary.operator_solo || "-"]);
    rows.push(["OGS:", selectedDiary.ogs_number || "-", "Cliente:", selectedDiary.client_name || "-"]);
    rows.push(["Local/Endereço:", selectedDiary.location_address || "-"]);
    rows.push([marcador.label + " Inicial:", fmtNum(marcador.ini), marcador.label + " Final:", fmtNum(marcador.fim)]);
    rows.push(["Status:", selectedDiary.work_status || selectedDiary.status || "-", "Horas Trabalhadas:", fmtNum(getHoras(selectedDiary).toFixed(2))]);
    rows.push(["Observações:", selectedDiary.observations || "-"]);
    if (selectedKmaOperation) {
      rows.push([]);
      rows.push(["OPERAÇÃO KMA"]);
      rows.push(["Tipo de Operação:", selectedKmaOperation.operation_type || "-"]);
      rows.push(["CAP", selectedKmaOperation.cap_type || "-", "Fornecedor", selectedKmaOperation.cap_supplier || "-"]);
      rows.push(["Qtd CAP (ton)", selectedKmaOperation.cap_qty_ton ?? "-", "NF CAP", selectedKmaOperation.cap_nf_number || "-"]);
      rows.push(["Filer", selectedKmaOperation.filer_type || "-", "Fornecedor", selectedKmaOperation.filer_supplier || "-"]);
      rows.push(["Qtd Filer (ton)", selectedKmaOperation.filer_qty_ton ?? "-"]);
      rows.push(["Fornecedor Agregados", selectedKmaOperation.aggregates_supplier || "-"]);
      rows.push(["Silo 1", selectedKmaOperation.silo1_material || "-", "Qtd (ton)", selectedKmaOperation.silo1_qty ?? "-"]);
      rows.push(["Silo 2", selectedKmaOperation.silo2_material || "-", "Qtd (ton)", selectedKmaOperation.silo2_qty ?? "-"]);
      rows.push(["Água (L)", selectedKmaOperation.water_liters ?? "-", "Fornecedor Água", selectedKmaOperation.water_supplier || "-"]);
      rows.push(["Volume Total Usinado (ton)", selectedKmaOperation.total_volume_machined_ton ?? "-"]);
    }
    rows.push(["Lançado por:", lancadoPor]);
    rows.push([]);

    // Apontamento de Horas
    if (selectedTimeEntries.length > 0) {
      rows.push(["APONTAMENTO DE HORAS"]);
      rows.push(["Início", "Término", "Atividade", "Descrição", "Origem", "Destino"]);
      selectedTimeEntries.forEach(t => {
        rows.push([t.start_time || "-", t.end_time || "-", t.activity || "-", t.description || "-", t.origin || "-", t.destination || "-"]);
      });
      rows.push([]);
    }

    // Produção / Fresagem — só para Fresadora
    if (selectedDiary.equipment_type === "Fresadora" && selectedAreas.length > 0) {
      rows.push(["PRODUÇÃO / FRESAGEM"]);
      rows.push(["#", "Comprimento (m)", "Largura (m)", "Espessura (cm)", "Área (m²)", "Volume (m³)"]);
      selectedAreas.forEach((a, i) => {
        rows.push([i + 1, toNum(a.length_m), toNum(a.width_m), toNum(a.thickness_cm), toNum(a.m2), toNum(a.m3)]);
      });
      rows.push(["", "", "", "Totais",
        selectedAreas.reduce((s, a) => s + toNum(a.m2), 0),
        selectedAreas.reduce((s, a) => s + toNum(a.m3), 0),
      ]);
      rows.push([]);
    }

    // Bits — só para Fresadora
    if (selectedDiary.equipment_type === "Fresadora") {
      rows.push(["BITS LANÇADOS"]);
      if (selectedBits.length === 0) {
        rows.push(["Nenhum bit registrado."]);
      } else {
        rows.push(["Quantidade", "Marca", "Horímetro", "Status"]);
        selectedBits.forEach(b => rows.push([b.quantity, b.brand, b.horimeter || "-", b.status]));
      }
      rows.push([]);
    }

    // Abastecimento
    rows.push(["ABASTECIMENTO"]);
    rows.push(["Tipo Combustível:", selectedDiary.fuel_type || "-", "Litros:", fmtNum(toNum(selectedDiary.fuel_liters).toFixed(2)), "Horímetro:", fmtNum(selectedDiary.fuel_meter)]);

    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Relatório");
    const MONTH_NAMES = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
    const mesNome = MONTH_NAMES[parseInt(mes, 10) - 1] || mes;
    const tipoLabel = (selectedDiary.equipment_type || "Equipamento").replace(/\s/g, "_");
    const frotaLabel = fleetParam.replace(/\s/g, "_");
    const nomeArq = modoPeriodo
      ? `WF_${tipoLabel}_${frotaLabel}_${urlIni}_a_${urlFim}.xlsx`
      : `WF_${tipoLabel}_${frotaLabel}_${mesNome}_${ano}.xlsx`;
    XLSX.writeFile(wb, nomeArq);
  }

  function imprimirPDF() {
    window.print();
  }

  return (
    <div className="min-h-screen bg-page print:bg-white">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg print:hidden">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <span className="block font-display font-extrabold text-sm text-primary-foreground">Relatório de Equipamento</span>
          <span className="block text-[11px] text-primary-foreground/80">{fleetParam} • {periodoLabel}</span>
        </div>
        <div className="flex gap-2">
          <ExportButton size="sm" onClick={exportarExcel} className="bg-green-600 hover:bg-green-700 text-white border-0 gap-1">
            <FileSpreadsheet className="w-4 h-4" /> Excel
          </ExportButton>
          <ExportButton size="sm" onClick={imprimirPDF} className="bg-white/20 hover:bg-white/30 text-white border-0 gap-1">
            <Printer className="w-4 h-4" /> PDF
          </ExportButton>
        </div>
      </header>

      <div className="px-4 pb-2 bg-header-gradient print:hidden">
        <NavigationTrail trail={trail} onSelect={goTo} />
      </div>

      <div className="px-4 py-3 flex gap-2 print:hidden">
        {modoPeriodo && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="text-xs bg-primary/10 text-primary px-3 py-1 rounded-full font-medium">
              Período: {periodoLabel}
            </span>
            <button onClick={() => navigate(`/relatorios/equipamento/${encodeURIComponent(fleetParam)}${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`, { replace: true })} className="text-xs text-muted-foreground hover:text-foreground underline">ver por mês</button>
          </div>
        )}
        {!modoPeriodo && <Select value={mes} onValueChange={onChangeMes}>
          <SelectTrigger className="h-9 rounded-xl w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MONTHS.map((m) => (
              <SelectItem key={m.v} value={m.v}>{m.l}</SelectItem>
            ))}
          </SelectContent>
        </Select>}
        {!modoPeriodo && <Select value={ano} onValueChange={onChangeAno}>
          <SelectTrigger className="h-9 rounded-xl w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[2024, 2025, 2026, 2027].map((y) => (
              <SelectItem key={y} value={String(y)}>{y}</SelectItem>
            ))}
          </SelectContent>
        </Select>}
        {loading && <Loader2 className="w-5 h-5 animate-spin text-primary self-center" />}
      </div>

      <main className="max-w-7xl mx-auto px-4 pb-8 space-y-4 print:px-8 print:pt-4">
        <section className="rdo-card print:hidden">
          <h3 className="font-display font-bold text-sm mb-3">Relatório por Período</h3>
          {diarios.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">Nenhum diário encontrado para a frota no mês selecionado.</p>
          ) : (
            <div className="overflow-x-auto">
              {(() => {
                const firstEquipType = (diarios[0]?.equipment_type || fleetParam || "").toLowerCase().trim();
                const usesOdometer = EQUIPMENT_USES_ODOMETER.some(type => firstEquipType.includes(type));
                const tableMeterLabel = usesOdometer ? "Odômetro" : "Horímetro";
                return (
                  <table className="w-full min-w-[1100px] text-xs">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">Data</th>
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">Frota</th>
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">Operador</th>
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">Auxiliar</th>
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">OGS</th>
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">Status</th>
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">Tipo Operação</th>
                        <th className="text-right py-2 pr-3 font-semibold text-muted-foreground">Vol. Usinado (ton)</th>
                        <th className="text-right py-2 pr-3 font-semibold text-muted-foreground">{tableMeterLabel} Inicial</th>
                        <th className="text-right py-2 pr-3 font-semibold text-muted-foreground">{tableMeterLabel} Final</th>
                        <th className="text-right py-2 pr-3 font-semibold text-muted-foreground">Horas</th>
                        <th className="text-right py-2 pr-3 font-semibold text-muted-foreground">Área m²</th>
                        <th className="text-right py-2 pr-3 font-semibold text-muted-foreground">Diesel (L)</th>
                        <th className="text-left py-2 pr-3 font-semibold text-muted-foreground">Lançado por</th>
                        <th className="text-right py-2 font-semibold text-muted-foreground">Detalhe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diarios.map((d) => {
                        const marcador = getMarcador(d);
                        const lancadoPor = (d.user_id && profilesMap[d.user_id]) || d.created_by || "-";
                        const aberto = selectedDiaryId === d.id;
                        const kma = kmaOperationsMap[d.id] || null;

                        return (
                          <tr
                            key={d.id}
                            className={`border-b border-border/50 hover:bg-muted/40 cursor-pointer ${aberto ? "bg-muted/40" : ""}`}
                            onClick={() => abrirDetalhe(d.id)}
                          >
                            <td className="py-2 pr-3">{fmtDate(d.date)}</td>
                            <td className="py-2 pr-3 font-medium">{d.equipment_fleet || "-"}</td>
                            <td className="py-2 pr-3">{d.operator_name || "-"}</td>
                            <td className="py-2 pr-3">{d.operator_solo || "-"}</td>
                            <td className="py-2 pr-3">{d.ogs_number || "-"}</td>
                            <td className="py-2 pr-3">{d.work_status || d.status || "-"}</td>
                            <td className="py-2 pr-3">{kma?.operation_type || "-"}</td>
                            <td className="py-2 pr-3 text-right">{kma?.total_volume_machined_ton != null ? Number(kma.total_volume_machined_ton).toFixed(2) : "-"}</td>
                            <td className="py-2 pr-3 text-right">{marcador.ini ?? "-"}</td>
                            <td className="py-2 pr-3 text-right">{marcador.fim ?? "-"}</td>
                            <td className="py-2 pr-3 text-right font-medium">{getHoras(d).toFixed(2)}</td>
                            <td className="py-2 pr-3 text-right">{(areasMap[d.id]?.m2 || 0).toFixed(2)}</td>
                            <td className="py-2 pr-3 text-right">{toNum(d.fuel_liters).toFixed(2)}</td>
                            <td className="py-2 pr-3">{lancadoPor}</td>
                            <td className="py-2 text-right">{aberto ? <ChevronUp className="w-4 h-4 inline" /> : <ChevronDown className="w-4 h-4 inline" />}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })()}
            </div>
          )}
        </section>

        {selectedDiary && (
          <section className="rdo-card space-y-4">
            <h3 className="font-display font-bold text-sm">Detalhe do Diário • {fmtDate(selectedDiary.date)}</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              <p><strong>Frota:</strong> {selectedDiary.equipment_fleet || "-"}</p>
              <p><strong>Tipo de Equipamento:</strong> {selectedDiary.equipment_type || "-"}</p>
              <p><strong>Data:</strong> {fmtDate(selectedDiary.date)}</p>
              <p><strong>Turno:</strong> {selectedDiary.period || "-"}</p>
              <p><strong>Operador:</strong> {selectedDiary.operator_name || "-"}</p>
              <p><strong>Auxiliar/Solo:</strong> {selectedDiary.operator_solo || "-"}</p>
              <p><strong>OGS:</strong> {selectedDiary.ogs_number || "-"}</p>
              <p><strong>Cliente:</strong> {selectedDiary.client_name || "-"}</p>
              <p className="md:col-span-2"><strong>Local/Endereço:</strong> {selectedDiary.location_address || "-"}</p>
              <p>
                <strong>{getMarcador(selectedDiary).label} Inicial:</strong> {getMarcador(selectedDiary).ini ?? "-"} <strong>→ Final:</strong> {getMarcador(selectedDiary).fim ?? "-"}
              </p>
              <p><strong>Status:</strong> {selectedDiary.work_status || selectedDiary.status || "-"}</p>
              <p className="md:col-span-2"><strong>Observações:</strong> {selectedDiary.observations || "-"}</p>
              {selectedKmaOperation && (
                <>
                  <p><strong>Tipo de Operação:</strong> {selectedKmaOperation.operation_type || "-"}</p>
                  <p><strong>Volume Total Usinado (ton):</strong> {selectedKmaOperation.total_volume_machined_ton ?? "-"}</p>
                </>
              )}
              <p className="md:col-span-2 rounded-lg bg-muted/40 p-2">
                <strong>Lançado por:</strong> {(selectedDiary.user_id && profilesMap[selectedDiary.user_id]) || selectedDiary.created_by || "-"} em {fmtDateTime(selectedDiary.created_at)}
              </p>
            </div>

            {selectedKmaOperation && (
              <div>
                <h4 className="font-semibold text-sm mb-2">Operação KMA</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <p><strong>CAP (Tipo):</strong> {selectedKmaOperation.cap_type || "-"}</p>
                  <p><strong>CAP (Fornecedor):</strong> {selectedKmaOperation.cap_supplier || "-"}</p>
                  <p><strong>CAP Qtd (ton):</strong> {selectedKmaOperation.cap_qty_ton ?? "-"}</p>
                  <p><strong>CAP Nº NF:</strong> {selectedKmaOperation.cap_nf_number || "-"}</p>

                  <p><strong>Filer (Tipo):</strong> {selectedKmaOperation.filer_type || "-"}</p>
                  <p><strong>Filer (Fornecedor):</strong> {selectedKmaOperation.filer_supplier || "-"}</p>
                  <p><strong>Filer Qtd (ton):</strong> {selectedKmaOperation.filer_qty_ton ?? "-"}</p>

                  <p><strong>Fornecedor Agregados:</strong> {selectedKmaOperation.aggregates_supplier || "-"}</p>
                  <p><strong>Silo 1:</strong> {selectedKmaOperation.silo1_material || "-"} {selectedKmaOperation.silo1_qty != null ? `(${selectedKmaOperation.silo1_qty} ton)` : ""}</p>
                  <p><strong>Silo 2:</strong> {selectedKmaOperation.silo2_material || "-"} {selectedKmaOperation.silo2_qty != null ? `(${selectedKmaOperation.silo2_qty} ton)` : ""}</p>

                  <p><strong>Água (Litros):</strong> {selectedKmaOperation.water_liters ?? "-"}</p>
                  <p><strong>Água (Fornecedor):</strong> {selectedKmaOperation.water_supplier || "-"}</p>
                  <p className="md:col-span-2"><strong>Volume Total Usinado (ton):</strong> {selectedKmaOperation.total_volume_machined_ton ?? "-"}</p>
                </div>
              </div>
            )}

            <div>
              <h4 className="font-semibold text-sm mb-2">Apontamento de Horas</h4>
              {selectedTimeEntries.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">Nenhum apontamento registrado.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-xs">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left py-2 pr-3">Início</th>
                        <th className="text-left py-2 pr-3">Término</th>
                        <th className="text-left py-2 pr-3">Atividade</th>
                        <th className="text-left py-2 pr-3">Descrição</th>
                        <th className="text-left py-2 pr-3">Origem</th>
                        <th className="text-left py-2">Destino</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedTimeEntries.map((item) => (
                        <tr key={item.id} className="border-b border-border/50">
                          <td className="py-2 pr-3">{item.start_time || "-"}</td>
                          <td className="py-2 pr-3">{item.end_time || "-"}</td>
                          <td className="py-2 pr-3">{item.activity || "-"}</td>
                          <td className="py-2 pr-3">{item.description || "-"}</td>
                          <td className="py-2 pr-3">{item.origin || "-"}</td>
                          <td className="py-2">{item.destination || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {selectedDiary.equipment_type === "Fresadora" && (
            <div>
              <h4 className="font-semibold text-sm mb-2">Produção / Fresagem</h4>
              {selectedAreas.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">Nenhuma área registrada.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-xs">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left py-2 pr-3">#</th>
                        <th className="text-right py-2 pr-3">Comprimento (m)</th>
                        <th className="text-right py-2 pr-3">Largura (m)</th>
                        <th className="text-right py-2 pr-3">Espessura (cm)</th>
                        <th className="text-right py-2 pr-3">Área (m²)</th>
                        <th className="text-right py-2">Volume (m³)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedAreas.map((item, idx) => (
                        <tr key={item.id} className="border-b border-border/50">
                          <td className="py-2 pr-3">{idx + 1}</td>
                          <td className="py-2 pr-3 text-right">{toNum(item.length_m).toFixed(2)}</td>
                          <td className="py-2 pr-3 text-right">{toNum(item.width_m).toFixed(2)}</td>
                          <td className="py-2 pr-3 text-right">{toNum(item.thickness_cm).toFixed(2)}</td>
                          <td className="py-2 pr-3 text-right">{toNum(item.m2).toFixed(2)}</td>
                          <td className="py-2 text-right">{toNum(item.m3).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-border font-semibold">
                        <td className="py-2 pr-3" colSpan={4}>Totais</td>
                        <td className="text-operational-value py-2 pr-3 text-right">{selectedAreas.reduce((acc, item) => acc + toNum(item.m2), 0).toFixed(2)}</td>
                        <td className="text-operational-value py-2 text-right">{selectedAreas.reduce((acc, item) => acc + toNum(item.m3), 0).toFixed(2)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
            )}

            {selectedDiary.equipment_type === "Fresadora" && (
            <div>
              <h4 className="font-semibold text-sm mb-2">Bits Lançados</h4>
              {selectedBits.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">Nenhum bit registrado.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-xs">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-right py-2 pr-3">Quantidade</th>
                        <th className="text-left py-2 pr-3">Marca</th>
                        <th className="text-left py-2 pr-3">Horímetro</th>
                        <th className="text-left py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBits.map((item) => (
                        <tr key={item.id} className="border-b border-border/50">
                          <td className="py-2 pr-3 text-right">{item.quantity ?? 0}</td>
                          <td className="py-2 pr-3">{item.brand || "-"}</td>
                          <td className="py-2 pr-3">{item.horimeter || "-"}</td>
                          <td className="py-2">{item.status || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )}

            <div>
              <h4 className="font-semibold text-sm mb-2">Abastecimento</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                <p><strong>Tipo combustível:</strong> {selectedDiary.fuel_type || "-"}</p>
                <p><strong>Litros:</strong> {toNum(selectedDiary.fuel_liters).toFixed(2)}</p>
                <p><strong>Horímetro abastecimento:</strong> {selectedDiary.fuel_meter ?? "-"}</p>
              </div>
            </div>
          </section>
        )}
      </main>

      <style>{`
        @media print {
          .print\\:hidden { display: none !important; }
          .rdo-card { box-shadow: none !important; border: 1px solid #e5e7eb !important; }
          body { font-size: 12px; }
        }
      `}</style>
    </div>
  );
}
