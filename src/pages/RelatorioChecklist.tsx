import { useNavState } from "@/hooks/useNavState";
import { resolveStorageUrl } from "@/lib/storageAccess";
import { StorageImage } from "@/components/StorageMedia";
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { ArrowLeft, Download, CheckCircle2, AlertTriangle, Search, Filter, X, Fuel, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toLocalISODate } from "@/lib/date-local";
import { gerarChecklistPdf } from "@/lib/checklistPdf";

interface ChecklistReport {
  diaryId: string;
  frota: string;
  tipoEquip: string;
  operador: string;
  ogsNumber: string;
  clientName: string;
  local?: string;
  usuarioNome: string;
  data: string;
  submittedAt: string;
  totalItems: number;
  okCount: number;
  naoOkCount: number;
  naCount: number;
  missingEntries: boolean;
  entries: {
    itemName: string;
    status: "ok" | "nao_ok" | "na";
    observation: string | null;
    photoUrl: string | null;
  }[];
}

interface ChecklistCoverageRow {
  chave: string;
  frota: string;
  operador: string;
  tipoEquip: string;
  totalDiarios: number;
  diariosComChecklist: number;
  diariosSemChecklist: number;
  aderenciaPct: number;
}

interface DiaryRow {
  id: string;
  equipment_fleet: string | null;
  equipment_type: string | null;
  operator_name: string | null;
  ogs_number: string | null;
  client_name: string | null;
  date: string;
  status: string | null;
  checklist_submitted_at: string | null;
  preop_checklist_id: string | null;
  created_at?: string | null;
}

export default function RelatorioChecklist() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/relatorios");
  const [reports, setReports] = useState<ChecklistReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedReport, setSelectedReport] = useState<ChecklistReport | null>(null);
  const [coverageByFrota, setCoverageByFrota] = useState<ChecklistCoverageRow[]>([]);
  const [coverageByOperador, setCoverageByOperador] = useState<ChecklistCoverageRow[]>([]);
  const [allDiariesRows, setAllDiariesRows] = useState<DiaryRow[]>([]);
  const firstDayCurrentMonth = (() => {
    const now = new Date();
    return toLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1));
  })();
  const [dataIni, setDataIni] = useNavState("RelatorioChecklist.dataIni", firstDayCurrentMonth);
  const [dataFim, setDataFim] = useNavState("RelatorioChecklist.dataFim", toLocalISODate());
  const [searchFrota, setSearchFrota] = useNavState("RelatorioChecklist.searchFrota", "");
  const [aba, setAba] = useNavState<"equip" | "area">("RelatorioChecklist.aba", "equip");
  const [tipoSel, setTipoSel] = useNavState("RelatorioChecklist.tipoSel", "");
  const [statusSel, setStatusSel] = useNavState<"" | "nc" | "vazio">("RelatorioChecklist.statusSel", "");
  const [areaReports, setAreaReports] = useState<ChecklistReport[]>([]);

  const buscarRelatorios = async () => {
    setLoading(true);
    try {
      const PAGE_SIZE = 1000;
      const chunk = <T,>(arr: T[], size: number): T[][] => {
        const out: T[][] = [];
        for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
        return out;
      };

      const fetchAllRows = async (
        table: string,
        select: string,
        apply: (q: any) => any,
      ) => {
        const rows: any[] = [];
        let from = 0;
        while (true) {
          const query = apply((supabase as any).from(table).select(select).range(from, from + PAGE_SIZE - 1));
          const { data, error } = await query;
          if (error) throw error;
          if (!data || data.length === 0) break;
          rows.push(...data);
          if (data.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
        }
        return rows;
      };

      const allDiaries = await fetchAllRows(
        "equipment_diaries",
        "id, equipment_fleet, equipment_type, operator_name, ogs_number, client_name, date, checklist_submitted_at, preop_checklist_id, status, user_id, created_at",
        (q) => q
          .gte("date", dataIni)
          .lte("date", dataFim)
          .neq("status", "rascunho")
          .order("date", { ascending: false })
          .order("created_at", { ascending: false }),
      );

      if (!allDiaries) {
        setReports([]);
        setCoverageByFrota([]);
        setCoverageByOperador([]);
        setAllDiariesRows([]);
        setLoading(false);
        return;
      }

      setAllDiariesRows((allDiaries as any[]) as DiaryRow[]);

      // Cobertura: diário pode estar com checklist por preop_checklist_id OU checklist_submitted_at legado
      const byFrota = new Map<string, ChecklistCoverageRow>();
      const byOperador = new Map<string, ChecklistCoverageRow>();

      for (const d of allDiaries as any[]) {
        const frota = d.equipment_fleet || "—";
        const operador = d.operator_name || "—";
        const tipoEquip = d.equipment_type || "—";
        const temChecklist = Boolean(d.preop_checklist_id || d.checklist_submitted_at);

        const keyFrota = frota;
        const rowFrota = byFrota.get(keyFrota) || {
          chave: keyFrota,
          frota,
          operador: "—",
          tipoEquip: "—",
          totalDiarios: 0,
          diariosComChecklist: 0,
          diariosSemChecklist: 0,
          aderenciaPct: 0,
        };
        rowFrota.totalDiarios += 1;
        if (temChecklist) rowFrota.diariosComChecklist += 1; else rowFrota.diariosSemChecklist += 1;
        byFrota.set(keyFrota, rowFrota);

        const keyOperador = `${operador}||${frota}`;
        const rowOperador = byOperador.get(keyOperador) || {
          chave: keyOperador,
          frota,
          operador,
          tipoEquip,
          totalDiarios: 0,
          diariosComChecklist: 0,
          diariosSemChecklist: 0,
          aderenciaPct: 0,
        };
        rowOperador.totalDiarios += 1;
        if (temChecklist) rowOperador.diariosComChecklist += 1; else rowOperador.diariosSemChecklist += 1;
        byOperador.set(keyOperador, rowOperador);
      }

      const coberturaFrota = Array.from(byFrota.values())
        .map((r) => ({ ...r, aderenciaPct: r.totalDiarios > 0 ? Math.round((r.diariosComChecklist / r.totalDiarios) * 100) : 0 }))
        .sort((a, b) => b.diariosSemChecklist - a.diariosSemChecklist || a.aderenciaPct - b.aderenciaPct);

      const coberturaOperador = Array.from(byOperador.values())
        .map((r) => ({ ...r, aderenciaPct: r.totalDiarios > 0 ? Math.round((r.diariosComChecklist / r.totalDiarios) * 100) : 0 }))
        .sort((a, b) => b.diariosSemChecklist - a.diariosSemChecklist || a.aderenciaPct - b.aderenciaPct);

      setCoverageByFrota(coberturaFrota);
      setCoverageByOperador(coberturaOperador);

      // Lista detalhada (somente diários com checklist para tela de detalhe existente)
      const diaries = (allDiaries as any[]).filter((d) => Boolean(d.checklist_submitted_at || d.preop_checklist_id));

      const diaryIds = diaries.map((d: any) => d.id);
      const linkedPreopIds = new Set((allDiaries as any[]).map((d: any) => d.preop_checklist_id).filter(Boolean));

      // Checklists pré-op sem diário no período (órfãos): o checklist é independente do diário e não pode ficar invisível.
      const orphanHeaders = (await fetchAllRows(
        "equipment_preop_checklists",
        "id, equipment_fleet, equipment_type, truck_type, operator_name, date, period, submitted_at, created_by, ogs_number, client_name, location_address",
        (q) => q.is("anulado_em", null).gte("date", dataIni).lte("date", dataFim).order("date", { ascending: false }),
      )).filter((h: any) => !linkedPreopIds.has(h.id));

      const preopIds = [...new Set([
        ...diaries.map((d: any) => d.preop_checklist_id).filter(Boolean),
        ...orphanHeaders.map((h: any) => h.id),
      ])] as string[];

      const preopSubmittedMap: Record<string, string> = {};
      if (preopIds.length > 0) {
        for (const idsChunk of chunk(preopIds, 100)) {
          const { data: preopHeaders } = await (supabase as any)
            .from("equipment_preop_checklists")
            .select("id, submitted_at")
            .in("id", idsChunk);
          (preopHeaders || []).forEach((p: any) => { preopSubmittedMap[p.id] = p.submitted_at; });
        }
      }

      const userIds = [...new Set([...diaries.map((d: any) => d.user_id), ...orphanHeaders.map((h: any) => h.created_by)].filter(Boolean))] as string[];
      const { data: profilesData } = await supabase
        .from("profiles")
        .select("user_id, nome_completo")
        .in("user_id", userIds);
      const profileMap: Record<string, string> = {};
      (profilesData || []).forEach((p: any) => { profileMap[p.user_id] = p.nome_completo || ""; });

      const legacyEntries: any[] = [];
      for (const idsChunk of chunk(diaryIds, 100)) {
        const rows = await fetchAllRows(
          "checklist_entries",
          "diary_id, status, observation, photo_url, item_id",
          (q) => q.in("diary_id", idsChunk),
        );
        legacyEntries.push(...rows);
      }

      const preopEntries: any[] = [];
      for (const idsChunk of chunk(preopIds, 100)) {
        const rows = await fetchAllRows(
          "equipment_preop_checklist_entries",
          "preop_checklist_id, status, observation, photo_url, item_id",
          (q) => q.in("preop_checklist_id", idsChunk),
        );
        preopEntries.push(...rows);
      }

      const allItemIds = [...new Set([
        ...legacyEntries.map((e: any) => e.item_id),
        ...preopEntries.map((e: any) => e.item_id),
      ])] as string[];

      const { data: itemsData } = allItemIds.length > 0
        ? await (supabase as any)
          .from("checklist_items_standard")
          .select("id, item_name")
          .in("id", allItemIds)
        : { data: [] };

      const itemMap: Record<string, string> = {};
      (itemsData || []).forEach((i: any) => { itemMap[i.id] = i.item_name; });

      const legacyByDiary = new Map<string, any[]>();
      for (const e of legacyEntries) {
        const arr = legacyByDiary.get(e.diary_id) || [];
        arr.push(e);
        legacyByDiary.set(e.diary_id, arr);
      }

      const preopById = new Map<string, any[]>();
      for (const e of preopEntries) {
        const arr = preopById.get(e.preop_checklist_id) || [];
        arr.push(e);
        preopById.set(e.preop_checklist_id, arr);
      }

      const reportList: ChecklistReport[] = diaries.map((d: any) => {
        const legacyRows = legacyByDiary.get(d.id) || [];
        const preopRows = d.preop_checklist_id ? (preopById.get(d.preop_checklist_id) || []) : [];
        const sourceRows = legacyRows.length > 0 ? legacyRows : preopRows;

        const ok = sourceRows.filter((e: any) => e.status === "ok").length;
        const naoOk = sourceRows.filter((e: any) => e.status === "nao_ok").length;
        const na = sourceRows.filter((e: any) => e.status === "na").length;

        const hasChecklistHeader = Boolean(d.preop_checklist_id || d.checklist_submitted_at);
        const missingEntries = hasChecklistHeader && sourceRows.length === 0;

        return {
          diaryId: d.id,
          frota: d.equipment_fleet || "",
          tipoEquip: d.equipment_type || "",
          operador: d.operator_name || "—",
          ogsNumber: d.ogs_number || "",
          clientName: d.client_name || "",
          usuarioNome: d.user_id ? (profileMap[d.user_id] || "—") : "—",
          data: d.date,
          submittedAt: d.checklist_submitted_at || (d.preop_checklist_id ? preopSubmittedMap[d.preop_checklist_id] : null) || d.created_at || new Date().toISOString(),
          totalItems: sourceRows.length,
          okCount: ok,
          naoOkCount: naoOk,
          naCount: na,
          missingEntries,
          entries: sourceRows.map((e: any) => ({
            itemName: itemMap[e.item_id] || e.item_id,
            status: e.status,
            observation: e.observation,
            photoUrl: e.photo_url,
          })),
        };
      });

      const orphanReports: ChecklistReport[] = orphanHeaders.map((h: any) => {
        const rows = preopById.get(h.id) || [];
        return {
          diaryId: `preop:${h.id}`,
          frota: h.equipment_fleet || "",
          tipoEquip: h.truck_type || h.equipment_type || "",
          operador: h.operator_name || "—",
          ogsNumber: h.ogs_number || "",
          clientName: h.client_name || "",
          local: h.location_address || "",
          usuarioNome: h.created_by ? (profileMap[h.created_by] || "—") : "—",
          data: h.date,
          submittedAt: h.submitted_at || preopSubmittedMap[h.id] || h.date,
          totalItems: rows.length,
          okCount: rows.filter((e: any) => e.status === "ok").length,
          naoOkCount: rows.filter((e: any) => e.status === "nao_ok").length,
          naCount: rows.filter((e: any) => e.status === "na").length,
          missingEntries: rows.length === 0,
          entries: rows.map((e: any) => ({ itemName: itemMap[e.item_id] || e.item_id, status: e.status, observation: e.observation, photoUrl: e.photo_url })),
        };
      });

      // Checklists da Área de Abastecimento (local/pista): lista própria, não depende de diário.
      try {
        const areaHeaders = await fetchAllRows(
          "abastecimento_area_checklists",
          "id, date, period, responsavel_name, status_final, submitted_at, created_by",
          (q) => q.gte("date", dataIni).lte("date", dataFim).order("date", { ascending: false }),
        );
        const areaIds = areaHeaders.map((h: any) => h.id);
        const areaEntries: any[] = [];
        for (const idsChunk of chunk(areaIds, 100)) {
          areaEntries.push(...await fetchAllRows(
            "abastecimento_area_checklist_entries",
            "area_checklist_id, status, observation, photo_url, item_id",
            (q) => q.in("area_checklist_id", idsChunk),
          ));
        }
        const areaItemIds = [...new Set(areaEntries.map((e: any) => e.item_id))] as string[];
        const areaItemMap: Record<string, string> = {};
        for (const idsChunk of chunk(areaItemIds, 100)) {
          const { data: it } = await (supabase as any).from("checklist_items_standard").select("id, item_name").in("id", idsChunk);
          (it || []).forEach((i: any) => { areaItemMap[i.id] = i.item_name; });
        }
        const areaUserIds = [...new Set(areaHeaders.map((h: any) => h.created_by).filter(Boolean))] as string[];
        const areaProfiles: Record<string, string> = {};
        if (areaUserIds.length) {
          const { data: ap } = await supabase.from("profiles").select("user_id, nome_completo").in("user_id", areaUserIds);
          (ap || []).forEach((p: any) => { areaProfiles[p.user_id] = p.nome_completo || ""; });
        }
        setAreaReports(areaHeaders.map((h: any) => {
          const rows = areaEntries.filter((e: any) => e.area_checklist_id === h.id);
          return {
            diaryId: `area:${h.id}`,
            frota: "Área de Abastecimento",
            tipoEquip: h.period === "noturno" ? "Noturno" : "Diurno",
            operador: h.responsavel_name || "—",
            ogsNumber: "", clientName: "",
            usuarioNome: h.created_by ? (areaProfiles[h.created_by] || "—") : "—",
            data: h.date,
            submittedAt: h.submitted_at || h.date,
            totalItems: rows.length,
            okCount: rows.filter((e: any) => e.status === "ok").length,
            naoOkCount: rows.filter((e: any) => e.status === "nao_ok").length,
            naCount: rows.filter((e: any) => e.status === "na").length,
            missingEntries: rows.length === 0,
            entries: rows.map((e: any) => ({ itemName: areaItemMap[e.item_id] || e.item_id, status: e.status, observation: e.observation, photoUrl: e.photo_url })),
          } as ChecklistReport;
        }).sort((a: ChecklistReport, b: ChecklistReport) => (b.data || "").localeCompare(a.data || "") || (b.submittedAt || "").localeCompare(a.submittedAt || "")));
      } catch (err) {
        console.error("[RelatorioChecklist] área de abastecimento", err);
        setAreaReports([]);
      }

      setReports([...reportList, ...orphanReports].sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.submittedAt || "").localeCompare(a.submittedAt || "")));
    } catch (err) {
      console.error("[RelatorioChecklist]", err);
    }
    setLoading(false);
  };

  // Busca sozinha ao mudar o período (sem precisar clicar em "Buscar").
  useEffect(() => {
    if (!dataIni || !dataFim || dataIni > dataFim) return;
    const t = setTimeout(() => { void buscarRelatorios(); }, 350);
    return () => clearTimeout(t);
  }, [dataIni, dataFim]);

  const norm = (v: string) => (v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const termos = norm(searchFrota).split(/\s+/).filter(Boolean);
  const bate = (r: ChecklistReport) => {
    const alvo = norm(`${r.frota} ${r.tipoEquip} ${r.operador} ${r.usuarioNome} ${r.ogsNumber} ${r.clientName} ${r.local || ""}`);
    return termos.every((t) => alvo.includes(t));
  };
  const reportsBusca = reports.filter(bate);
  const tiposContagem = useMemo(() => {
    const m = new Map<string, number>();
    reportsBusca.forEach((r) => { const t = r.tipoEquip || "—"; m.set(t, (m.get(t) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
  }, [reportsBusca]);
  const reportsFiltrados = reportsBusca.filter((r) =>
    (!tipoSel || (r.tipoEquip || "—") === tipoSel) &&
    (statusSel === "" || (statusSel === "nc" ? r.naoOkCount > 0 : r.missingEntries)),
  );
  const totalNc = reportsBusca.filter((r) => r.naoOkCount > 0).length;
  const areaFiltrados = areaReports.filter((r) => statusSel === "" || (statusSel === "nc" ? r.naoOkCount > 0 : r.missingEntries));

  const porDia = (lista: ChecklistReport[]) => {
    const m = new Map<string, ChecklistReport[]>();
    lista.forEach((r) => { const a = m.get(r.data) || []; a.push(r); m.set(r.data, a); });
    return [...m.entries()];
  };
  const atalhoPeriodo = (dias: number | "mes") => {
    const hoje = new Date();
    const ini = dias === "mes" ? new Date(hoje.getFullYear(), hoje.getMonth(), 1) : new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - dias);
    setDataIni(toLocalISODate(ini));
    setDataFim(toLocalISODate(hoje));
  };

  const diariosFiltrados = useMemo(() => {
    return allDiariesRows.filter((d) => {
      const alvo = norm(`${d.equipment_fleet || ""} ${d.equipment_type || ""} ${d.operator_name || ""} ${d.ogs_number || ""} ${d.client_name || ""}`);
      return termos.every((t) => alvo.includes(t));
    });
  }, [allDiariesRows, searchFrota]);

  const downloadXlsx = async (filename: string, sheetName: string, rows: Record<string, any>[]) => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: "Sem registros no período" }]);
    ws["!cols"] = Object.keys(rows[0] || { Info: "" }).map(() => ({ wch: 20 }));
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, filename);
  };

  const handleExportDiariosCsv = async () => {
    const rows = diariosFiltrados.map((d) => {
      const hasChecklist = Boolean(d.preop_checklist_id || d.checklist_submitted_at);
      return {
        Data: d.date,
        Frota: d.equipment_fleet || "",
        Tipo: d.equipment_type || "",
        Operador: d.operator_name || "",
        Status: d.status || "",
        OGS: d.ogs_number || "",
        Cliente: d.client_name || "",
        "Tem Checklist": hasChecklist ? "SIM" : "NÃO",
        "Checklist Enviado Em": d.checklist_submitted_at || "",
        "Preop Checklist ID": d.preop_checklist_id || "",
        "Diário ID": d.id,
      };
    });

    await downloadXlsx(
      `diarios_equipamentos_${dataIni}_a_${dataFim}.xlsx`,
      "Diarios",
      rows,
    );
  };

  const handleExportChecklistCsv = async () => {
    const reportMap = new Map(reportsFiltrados.map((r) => [r.diaryId, r]));
    const rows = diariosFiltrados
      .filter((d) => Boolean(d.preop_checklist_id || d.checklist_submitted_at))
      .map((d) => {
        const rep = reportMap.get(d.id);
        return {
          Data: d.date,
          Frota: d.equipment_fleet || "",
          Tipo: d.equipment_type || "",
          Operador: d.operator_name || "",
          "Enviado Em": rep?.submittedAt || d.checklist_submitted_at || "",
          "Itens Total": rep?.totalItems ?? 0,
          OK: rep?.okCount ?? 0,
          "Não OK": rep?.naoOkCount ?? 0,
          NA: rep?.naCount ?? 0,
          "Preop Checklist ID": d.preop_checklist_id || "",
          "Diário ID": d.id,
        };
      });

    reportsFiltrados.filter((r) => r.diaryId.startsWith("preop:")).forEach((r) => rows.push({
      Data: r.data, Frota: r.frota, Tipo: r.tipoEquip, Operador: r.operador, "Enviado Em": r.submittedAt,
      "Itens Total": r.totalItems, OK: r.okCount, "Não OK": r.naoOkCount, NA: r.naCount,
      "Preop Checklist ID": r.diaryId.replace("preop:", ""), "Diário ID": "",
    }));

    await downloadXlsx(
      `checklists_${dataIni}_a_${dataFim}.xlsx`,
      "Checklists",
      rows,
    );
  };

  const handleExportConsolidadoCsv = async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const reportMap = new Map(reports.map((r) => [r.diaryId, r]));

    // Aba 1: Consolidado
    const consolidadoRows = diariosFiltrados.map((d) => {
      const rep = reportMap.get(d.id);
      const hasChecklist = Boolean(d.preop_checklist_id || d.checklist_submitted_at);
      return {
        Data: d.date,
        Frota: d.equipment_fleet || "",
        Tipo: d.equipment_type || "",
        Operador: d.operator_name || "",
        "Status Diário": d.status || "",
        "Tem Checklist": hasChecklist ? "SIM" : "NÃO",
        "Checklist Enviado Em": rep?.submittedAt || d.checklist_submitted_at || "",
        "Itens Total": rep?.totalItems ?? 0,
        OK: rep?.okCount ?? 0,
        "Não OK": rep?.naoOkCount ?? 0,
        NA: rep?.naCount ?? 0,
        "Diário ID": d.id,
      };
    });
    const wsConsolidado = XLSX.utils.json_to_sheet(consolidadoRows.length > 0 ? consolidadoRows : [{ Info: "Sem registros no período" }]);
    wsConsolidado["!cols"] = Object.keys(consolidadoRows[0] || { Info: "" }).map(() => ({ wch: 20 }));
    XLSX.utils.book_append_sheet(wb, wsConsolidado, "Consolidado");

    // Aba 2: Só Diários
    const diariosRows = diariosFiltrados.map((d) => {
      const hasChecklist = Boolean(d.preop_checklist_id || d.checklist_submitted_at);
      return {
        Data: d.date,
        Frota: d.equipment_fleet || "",
        Tipo: d.equipment_type || "",
        Operador: d.operator_name || "",
        Status: d.status || "",
        OGS: d.ogs_number || "",
        Cliente: d.client_name || "",
        "Tem Checklist": hasChecklist ? "SIM" : "NÃO",
        "Checklist Enviado Em": d.checklist_submitted_at || "",
        "Preop Checklist ID": d.preop_checklist_id || "",
        "Diário ID": d.id,
      };
    });
    const wsDiarios = XLSX.utils.json_to_sheet(diariosRows.length > 0 ? diariosRows : [{ Info: "Sem registros no período" }]);
    wsDiarios["!cols"] = Object.keys(diariosRows[0] || { Info: "" }).map(() => ({ wch: 20 }));
    XLSX.utils.book_append_sheet(wb, wsDiarios, "So Diarios");

    // Aba 3: Só Checklists
    const checklistRows = diariosFiltrados
      .filter((d) => Boolean(d.preop_checklist_id || d.checklist_submitted_at))
      .map((d) => {
        const rep = reportMap.get(d.id);
        return {
          Data: d.date,
          Frota: d.equipment_fleet || "",
          Tipo: d.equipment_type || "",
          Operador: d.operator_name || "",
          "Enviado Em": rep?.submittedAt || d.checklist_submitted_at || "",
          "Itens Total": rep?.totalItems ?? 0,
          OK: rep?.okCount ?? 0,
          "Não OK": rep?.naoOkCount ?? 0,
          NA: rep?.naCount ?? 0,
          "Preop Checklist ID": d.preop_checklist_id || "",
          "Diário ID": d.id,
        };
      });
    const wsChecklist = XLSX.utils.json_to_sheet(checklistRows.length > 0 ? checklistRows : [{ Info: "Sem registros no período" }]);
    wsChecklist["!cols"] = Object.keys(checklistRows[0] || { Info: "" }).map(() => ({ wch: 20 }));
    XLSX.utils.book_append_sheet(wb, wsChecklist, "So Checklists");

    // Aba 4: Ranking Cobrança (frota + operador)
    const rankingRows: Record<string, any>[] = [];

    rankingRows.push({ "Tipo Ranking": "POR FROTA", Referencia: "", "Diários": "", "Com Checklist": "", "Sem Checklist": "", "Aderência %": "" });
    coverageByFrota.forEach((row) => {
      rankingRows.push({
        "Tipo Ranking": "FROTA",
        Referencia: row.frota,
        "Diários": row.totalDiarios,
        "Com Checklist": row.diariosComChecklist,
        "Sem Checklist": row.diariosSemChecklist,
        "Aderência %": row.aderenciaPct,
      });
    });

    rankingRows.push({ "Tipo Ranking": "", Referencia: "", "Diários": "", "Com Checklist": "", "Sem Checklist": "", "Aderência %": "" });
    rankingRows.push({ "Tipo Ranking": "POR OPERADOR", Referencia: "", "Diários": "", "Com Checklist": "", "Sem Checklist": "", "Aderência %": "" });
    coverageByOperador.forEach((row) => {
      rankingRows.push({
        "Tipo Ranking": "OPERADOR",
        Referencia: `${row.operador} • ${row.frota}`,
        "Diários": row.totalDiarios,
        "Com Checklist": row.diariosComChecklist,
        "Sem Checklist": row.diariosSemChecklist,
        "Aderência %": row.aderenciaPct,
      });
    });

    const wsRanking = XLSX.utils.json_to_sheet(rankingRows.length > 0 ? rankingRows : [{ Info: "Sem dados de ranking no período" }]);
    wsRanking["!cols"] = Object.keys(rankingRows[0] || { Info: "" }).map(() => ({ wch: 24 }));
    XLSX.utils.book_append_sheet(wb, wsRanking, "Ranking Cobranca");

    XLSX.writeFile(wb, `consolidado_diario_checklist_${dataIni}_a_${dataFim}.xlsx`);
  };

  const handleDownloadPDF = (report: ChecklistReport) => gerarChecklistPdf(report);

  function fmtDate(d: string) {
    if (!d) return "";
    const [y, m, day] = d.split("-");
    return `${day}/${m}/${y}`;
  }

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button
          onClick={() => selectedReport ? setSelectedReport(null) : goBack()}
          className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <span className="block font-display font-extrabold text-sm text-primary-foreground">
            Checklist Pré-Operação
          </span>
          <span className="block text-[11px] text-primary-foreground/80">
            {selectedReport ? `${selectedReport.frota} — ${fmtDate(selectedReport.data)}` : "Histórico de checklists enviados"}
          </span>
        </div>
        {selectedReport && (
          <Button
            size="sm"
            variant="secondary"
            className="text-xs gap-1.5 font-bold"
            onClick={() => handleDownloadPDF(selectedReport)}
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </Button>
        )}
      </header>

      {/* Detalhe do checklist selecionado */}
      {selectedReport ? (
        <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">
          {/* Resumo */}
          <div className="bg-card border border-border rounded-2xl p-4 shadow-card">
            <div className="grid grid-cols-2 gap-3 text-sm mb-3">
              <div><span className="text-muted-foreground text-xs">Frota</span><p className="font-bold">{selectedReport.frota}</p></div>
              <div><span className="text-muted-foreground text-xs">Data</span><p className="font-bold">{fmtDate(selectedReport.data)}</p></div>
              <div><span className="text-muted-foreground text-xs">Operador</span><p className="font-bold">{selectedReport.operador}</p></div>
              <div><span className="text-muted-foreground text-xs">Preenchido por</span><p className="font-bold">{selectedReport.usuarioNome}</p></div>
              <div><span className="text-muted-foreground text-xs">Enviado às</span><p className="font-bold">{new Date(selectedReport.submittedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p></div>
              {selectedReport.ogsNumber && <div className="col-span-2"><span className="text-muted-foreground text-xs">Obra (OGS)</span><p className="font-bold">OGS {selectedReport.ogsNumber}{selectedReport.clientName ? ` — ${selectedReport.clientName}` : ""}</p></div>}
            </div>
            <div className="flex gap-3 pt-3 border-t border-border">
              <div className="flex-1 text-center">
                <p className="text-xl font-extrabold text-emerald-500">{selectedReport.okCount}</p>
                <p className="text-[10px] text-muted-foreground">Conformes</p>
              </div>
              <div className="flex-1 text-center">
                <p className="text-xl font-extrabold text-rose-500">{selectedReport.naoOkCount}</p>
                <p className="text-[10px] text-muted-foreground">Não conformes</p>
              </div>
              <div className="flex-1 text-center">
                <p className="text-xl font-extrabold text-slate-400">{selectedReport.naCount}</p>
                <p className="text-[10px] text-muted-foreground">N/A</p>
              </div>
            </div>
            {selectedReport.missingEntries && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-700">
                Checklist enviado, mas sem itens carregados. Refaça a busca; se persistir, tratar como inconsistência de dados.
              </div>
            )}
          </div>

          {/* Lista de itens */}
          <div className="space-y-2">
            {selectedReport.entries.map((entry, idx) => (
              <div key={idx} className={`bg-card border rounded-xl p-3 shadow-card ${entry.status === "nao_ok" ? "border-rose-300" : "border-border"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold flex-1">{entry.itemName}</span>
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                    entry.status === "ok" ? "bg-emerald-100 text-emerald-700" :
                    entry.status === "nao_ok" ? "bg-rose-100 text-rose-700" :
                    "bg-slate-100 text-slate-600"
                  }`}>
                    {entry.status === "ok" ? "CONFORME" : entry.status === "nao_ok" ? "NÃO CONFORME" : "N/A"}
                  </span>
                </div>
                {entry.status === "nao_ok" && (
                  <div className="mt-2 pl-2 border-l-2 border-rose-400 space-y-2">
                    {entry.observation && (
                      <p className="text-xs text-muted-foreground italic">{entry.observation}</p>
                    )}
                    {entry.photoUrl && (
                      <StorageImage
                        src={entry.photoUrl}
                        alt="Foto da avaria"
                        className="w-32 h-32 object-cover rounded-xl border border-border cursor-pointer hover:opacity-80"
                        onClick={(event) => window.open(event.currentTarget.src, "_blank", "noopener,noreferrer")}
                      />
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Lista de checklists enviados */
        <div className="max-w-6xl mx-auto px-4 py-4 space-y-3">
          {/* Abas */}
          <div className="grid grid-cols-2 gap-2 max-w-md">
            <button onClick={() => setAba("equip")} className={`h-11 rounded-xl border font-display font-bold text-sm ${aba === "equip" ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>
              🚜 Equipamentos <span className="opacity-70 font-normal">({reports.length})</span>
            </button>
            <button onClick={() => setAba("area")} className={`h-11 rounded-xl border font-display font-bold text-sm flex items-center justify-center gap-1.5 ${aba === "area" ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>
              <Fuel className="w-4 h-4" /> Área de Abastecimento <span className="opacity-70 font-normal">({areaReports.length})</span>
            </button>
          </div>

          {/* Filtros */}
          <div className="bg-card border border-border rounded-2xl p-3 shadow-card space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase mr-1">Período</span>
              {([["Hoje", 0], ["Ontem", 1], ["7 dias", 6], ["Este mês", "mes"]] as const).map(([lab, d]) => (
                <button key={lab} onClick={() => d === 1 ? (setDataIni(toLocalISODate(new Date(Date.now() - 86400000))), setDataFim(toLocalISODate(new Date(Date.now() - 86400000)))) : atalhoPeriodo(d as any)}
                  className="px-3 h-8 rounded-full border text-xs font-bold bg-card hover:bg-muted">{lab}</button>
              ))}
              <div className="flex items-center gap-1.5 ml-auto">
                <Input type="date" value={dataIni} onChange={e => setDataIni(e.target.value)} className="h-8 w-36 rounded-lg text-xs" aria-label="De" />
                <span className="text-xs text-muted-foreground">até</span>
                <Input type="date" value={dataFim} onChange={e => setDataFim(e.target.value)} className="h-8 w-36 rounded-lg text-xs" aria-label="Até" />
                <Button type="button" variant="outline" size="icon" className="h-8 w-8" onClick={buscarRelatorios} disabled={loading} aria-label="Atualizar"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /></Button>
              </div>
            </div>
            {aba === "equip" && (
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  value={searchFrota}
                  onChange={e => setSearchFrota(e.target.value)}
                  placeholder="Buscar por frota, tipo, operador, OGS ou cliente (ex.: CH04, rolo, Clodoaldo)"
                  className="pl-9 pr-9 h-10 rounded-xl text-sm"
                />
                {searchFrota && <button onClick={() => setSearchFrota("")} aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground font-semibold uppercase mr-1">Mostrar</span>
              <button onClick={() => setStatusSel("")} className={`px-3 h-8 rounded-full border text-xs font-bold ${statusSel === "" ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}>Todos</button>
              <button onClick={() => setStatusSel(statusSel === "nc" ? "" : "nc")} className={`px-3 h-8 rounded-full border text-xs font-bold flex items-center gap-1 ${statusSel === "nc" ? "bg-rose-600 text-white border-rose-600" : "bg-card hover:bg-muted text-rose-700"}`}>
                <AlertTriangle className="w-3 h-3" /> Com não conforme{aba === "equip" ? ` (${totalNc})` : ` (${areaReports.filter((r) => r.naoOkCount > 0).length})`}
              </button>
              <button onClick={() => setStatusSel(statusSel === "vazio" ? "" : "vazio")} className={`px-3 h-8 rounded-full border text-xs font-bold ${statusSel === "vazio" ? "bg-amber-500 text-white border-amber-500" : "bg-card hover:bg-muted"}`}>Sem itens</button>
            </div>
            {aba === "equip" && tiposContagem.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-muted-foreground font-semibold uppercase mr-1">Tipo</span>
                <button onClick={() => setTipoSel("")} className={`px-3 h-8 rounded-full border text-xs font-bold ${tipoSel === "" ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}>Todos ({reportsBusca.length})</button>
                {tiposContagem.map(([t, n]) => (
                  <button key={t} onClick={() => setTipoSel(tipoSel === t ? "" : t)} className={`px-3 h-8 rounded-full border text-xs font-bold ${tipoSel === t ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}>{t} <span className="opacity-70 font-normal">({n})</span></button>
                ))}
              </div>
            )}
          </div>

          {/* Cobertura Checklist x Diário */}
          {aba === "equip" && (
          <div className="bg-card border border-border rounded-2xl p-3 shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-foreground">Cobertura Checklist x Diário (Veículos em geral)</h3>
              <span className="text-[10px] text-muted-foreground">Período: {fmtDate(dataIni)} a {fmtDate(dataFim)}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Button type="button" variant="outline" className="h-8 rounded-xl text-[11px] font-bold" onClick={handleExportDiariosCsv}>
                <Download className="w-3.5 h-3.5 mr-1.5" /> Exportar só Diários
              </Button>
              <Button type="button" variant="outline" className="h-8 rounded-xl text-[11px] font-bold" onClick={handleExportChecklistCsv}>
                <Download className="w-3.5 h-3.5 mr-1.5" /> Exportar só Checklists
              </Button>
              <Button type="button" className="h-8 rounded-xl text-[11px] font-bold" onClick={handleExportConsolidadoCsv}>
                <Download className="w-3.5 h-3.5 mr-1.5" /> Exportar Consolidado
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-border p-2 text-center">
                <p className="text-[10px] text-muted-foreground uppercase">Diários</p>
                <p className="text-lg font-extrabold text-operational-value">{coverageByFrota.reduce((s, r) => s + r.totalDiarios, 0)}</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-center">
                <p className="text-[10px] text-emerald-700 uppercase">Com checklist</p>
                <p className="text-lg font-extrabold text-emerald-700">{coverageByFrota.reduce((s, r) => s + r.diariosComChecklist, 0)}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-center">
                <p className="text-[10px] text-rose-700 uppercase">Sem checklist</p>
                <p className="text-lg font-extrabold text-rose-700">{coverageByFrota.reduce((s, r) => s + r.diariosSemChecklist, 0)}</p>
              </div>
            </div>

          </div>
          )}

          {/* Resultados */}
          {(() => {
            const lista = aba === "equip" ? reportsFiltrados : areaFiltrados;
            if (loading && lista.length === 0) return <div className="text-center py-8 text-muted-foreground text-sm">Carregando...</div>;
            if (lista.length === 0) return (
              <div className="text-center py-8 text-muted-foreground text-sm">
                <CheckCircle2 className="w-10 h-10 mx-auto mb-2 opacity-20" />
                <p>{aba === "equip" ? "Nenhum checklist de equipamento encontrado com esses filtros" : "Nenhum checklist da Área de Abastecimento no período"}</p>
                {(searchFrota || tipoSel || statusSel) && aba === "equip" && <button className="mt-2 text-primary underline text-xs" onClick={() => { setSearchFrota(""); setTipoSel(""); setStatusSel(""); }}>Limpar filtros</button>}
              </div>
            );
            return (
              <div className="space-y-4">
                <p className="text-xs text-operational-neutral px-1">{lista.length} checklist{lista.length > 1 ? "s" : ""} encontrado{lista.length > 1 ? "s" : ""}{aba === "equip" && reportsBusca.length !== reports.length ? ` (de ${reports.length})` : ""}</p>
                {porDia(lista).map(([dia, itens]) => (
                  <section key={dia} className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground px-1 sticky top-0 bg-page py-1">
                      {fmtDate(dia)} <span className="font-normal text-operational-neutral">· {itens.length} checklist{itens.length > 1 ? "s" : ""}{itens.some((r) => r.naoOkCount > 0) ? ` · ${itens.filter((r) => r.naoOkCount > 0).length} com não conforme` : ""}</span>
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                      {itens.map(report => (
                        <button
                          key={report.diaryId}
                          onClick={() => setSelectedReport(report)}
                          className={`w-full text-left bg-card border rounded-2xl p-3.5 shadow-card hover:border-primary/40 hover:shadow-md transition-all ${report.naoOkCount > 0 ? "border-rose-300" : "border-border"}`}
                        >
                          <div className="flex items-center justify-between mb-1.5 gap-2">
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="text-base font-extrabold font-display truncate">{report.frota}</span>
                              <span className="text-xs text-muted-foreground truncate">{report.tipoEquip}</span>
                            </div>
                            <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">{new Date(report.submittedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                          </div>
                          <div className="flex items-center gap-3 text-xs">
                            <span className="text-muted-foreground truncate">👷 {report.operador}</span>
                            <span className="ml-auto flex items-center gap-2 shrink-0">
                              <span className="text-emerald-600 font-bold">{report.okCount}C</span>
                              {report.naoOkCount > 0 && (
                                <span className="text-rose-600 font-bold flex items-center gap-0.5 bg-rose-50 rounded-full px-1.5">
                                  <AlertTriangle className="w-3 h-3" />{report.naoOkCount}NC
                                </span>
                              )}
                              <span className="text-slate-500">{report.naCount}NA</span>
                            </span>
                          </div>
                          {(report.ogsNumber || report.local) && (
                            <p className="mt-1 text-[11px] text-muted-foreground truncate">{report.ogsNumber ? `OGS ${report.ogsNumber}` : ""}{report.ogsNumber && report.clientName ? ` — ${report.clientName}` : ""}{report.local ? ` · ${report.local}` : ""}</p>
                          )}
                          {report.missingEntries && (
                            <span className="mt-1.5 inline-block rounded-full bg-amber-100 text-amber-700 px-2 py-0.5 text-[10px] font-bold">itens não carregados</span>
                          )}
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
