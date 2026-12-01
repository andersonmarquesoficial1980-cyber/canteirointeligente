import { resolveStorageUrl } from "@/lib/storageAccess";
import { StorageImage } from "@/components/StorageMedia";
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { ArrowLeft, Download, CheckCircle2, AlertTriangle, Search, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toLocalISODate } from "@/lib/date-local";

interface ChecklistReport {
  diaryId: string;
  frota: string;
  tipoEquip: string;
  operador: string;
  ogsNumber: string;
  clientName: string;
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
  const [dataIni, setDataIni] = useState(firstDayCurrentMonth);
  const [dataFim, setDataFim] = useState(toLocalISODate());
  const [searchFrota, setSearchFrota] = useState("");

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
        "id, equipment_fleet, equipment_type, operator_name, date, period, submitted_at, created_by",
        (q) => q.gte("date", dataIni).lte("date", dataFim).order("date", { ascending: false }),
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
          tipoEquip: h.equipment_type || "",
          operador: h.operator_name || "—",
          ogsNumber: "",
          clientName: "",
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

      setReports([...reportList, ...orphanReports].sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.submittedAt || "").localeCompare(a.submittedAt || "")));
    } catch (err) {
      console.error("[RelatorioChecklist]", err);
    }
    setLoading(false);
  };

  useEffect(() => {
    buscarRelatorios();
  }, []);

  const reportsFiltrados = reports.filter(r =>
    !searchFrota || r.frota.toLowerCase().includes(searchFrota.toLowerCase())
  );

  const diariosFiltrados = useMemo(() => {
    return allDiariesRows.filter((d) => {
      const frota = (d.equipment_fleet || "").toLowerCase();
      return !searchFrota || frota.includes(searchFrota.toLowerCase());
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

  const handleDownloadPDF = async (report: ChecklistReport) => {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageW = 210;

    // Header
    doc.setFillColor(30, 64, 175);
    doc.rect(0, 0, pageW, 28, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("CHECKLIST PRÉ-OPERAÇÃO", pageW / 2, 11, { align: "center" });
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`Frota: ${report.frota}  |  Data: ${fmtDate(report.data)}  |  Operador: ${report.operador}  |  Preenchido por: ${report.usuarioNome}`, pageW / 2, 17, { align: "center" });
    const ogsLine = report.ogsNumber ? `OGS: ${report.ogsNumber}${report.clientName ? "  |  Cliente: " + report.clientName : ""}  |  ` : "";
    doc.text(`${ogsLine}Enviado em: ${new Date(report.submittedAt).toLocaleString("pt-BR")}`, pageW / 2, 23, { align: "center" });

    // Resumo
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text("RESUMO", 14, 36);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    if (report.ogsNumber) {
      doc.text(`OGS: ${report.ogsNumber}${report.clientName ? "  —  " + report.clientName : ""}`, 14, 40);
    }
    doc.text(`Total de itens: ${report.totalItems}`, 14, report.ogsNumber ? 46 : 43);
    doc.setTextColor(34, 197, 94);
    doc.text(`Conformes: ${report.okCount}`, 60, 43);
    doc.setTextColor(239, 68, 68);
    doc.text(`Não conformes: ${report.naoOkCount}`, 100, 43);
    doc.setTextColor(100, 116, 139);
    doc.text(`N/A: ${report.naCount}`, 155, 43);
    doc.setTextColor(0, 0, 0);

    // Tabela de itens
    const tableRows = report.entries.map(e => [
      e.itemName,
      e.status === "ok" ? "CONFORME" : e.status === "nao_ok" ? "NÃO CONFORME" : "N/A",
      e.observation || "—",
    ]);

    autoTable(doc, {
      startY: 50,
      head: [["Item de Verificação", "Status", "Observação"]],
      body: tableRows,
      headStyles: { fillColor: [30, 64, 175], fontSize: 8, fontStyle: "bold" },
      bodyStyles: { fontSize: 8 },
      columnStyles: { 0: { cellWidth: 70 }, 1: { cellWidth: 35 }, 2: { cellWidth: 75 } },
      didParseCell: (data: any) => {
        if (data.section === "body" && data.column.index === 1) {
          if (data.cell.text[0] === "NÃO CONFORME") data.cell.styles.textColor = [239, 68, 68];
          if (data.cell.text[0] === "CONFORME") data.cell.styles.textColor = [34, 197, 94];
        }
      },
    });

    // Fotos das não conformidades
    const naoOks = report.entries.filter(e => e.status === "nao_ok" && e.photoUrl);
    if (naoOks.length > 0) {
      doc.addPage();
      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("REGISTROS FOTOGRÁFICOS — NÃO CONFORMIDADES", 14, 16);
      let yPos = 25;
      for (const entry of naoOks) {
        if (yPos > 240) { doc.addPage(); yPos = 20; }
        doc.setFontSize(8);
        doc.setFont("helvetica", "bold");
        doc.text(`• ${entry.itemName}`, 14, yPos);
        if (entry.observation) {
          doc.setFont("helvetica", "normal");
          doc.text(`  ${entry.observation}`, 14, yPos + 5);
        }
        if (entry.photoUrl) {
          try {
            const resp = await fetch(await resolveStorageUrl(entry.photoUrl));
            const blob = await resp.blob();
            const base64 = await new Promise<string>((res) => {
              const reader = new FileReader();
              reader.onload = () => res(reader.result as string);
              reader.readAsDataURL(blob);
            });
            doc.addImage(base64, "JPEG", 14, yPos + 10, 80, 60);
            yPos += 80;
          } catch {
            yPos += 15;
          }
        } else {
          yPos += 15;
        }
      }
    }

    // Rodapé
    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(7);
      doc.setTextColor(150, 150, 150);
      doc.text(`Workflux — ${new Date().toLocaleDateString("pt-BR")} — Pág. ${i}/${totalPages}`, pageW / 2, 290, { align: "center" });
    }

    doc.save(`checklist_${report.frota}_${report.data}.pdf`);
  };

  function fmtDate(d: string) {
    if (!d) return "";
    const [y, m, day] = d.split("-");
    return `${day}/${m}/${y}`;
  }

  return (
    <div className="min-h-screen bg-[hsl(210_20%_98%)]">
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
        <div className="max-w-2xl mx-auto px-4 py-4 space-y-3">
          {/* Filtros */}
          <div className="bg-card border border-border rounded-2xl p-3 shadow-card space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] text-muted-foreground font-semibold uppercase">De</label>
                <Input type="date" value={dataIni} onChange={e => setDataIni(e.target.value)} className="h-9 rounded-xl text-sm" />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] text-muted-foreground font-semibold uppercase">Até</label>
                <Input type="date" value={dataFim} onChange={e => setDataFim(e.target.value)} className="h-9 rounded-xl text-sm" />
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                value={searchFrota}
                onChange={e => setSearchFrota(e.target.value)}
                placeholder="Filtrar por frota..."
                className="pl-9 h-9 rounded-xl text-sm"
              />
            </div>
            <Button onClick={buscarRelatorios} disabled={loading} className="w-full h-9 rounded-xl font-bold text-sm gap-2">
              <Filter className="w-4 h-4" />
              {loading ? "Buscando..." : "Buscar Checklists"}
            </Button>
          </div>

          {/* Cobertura Checklist x Diário */}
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
                <p className="text-lg font-extrabold text-foreground">{coverageByFrota.reduce((s, r) => s + r.totalDiarios, 0)}</p>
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

          {/* Resultados */}
          {loading ? (
            <div className="text-center py-8 text-muted-foreground text-sm">Carregando...</div>
          ) : reportsFiltrados.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm">
              <CheckCircle2 className="w-10 h-10 mx-auto mb-2 opacity-20" />
              <p>Nenhum checklist enviado no período</p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground px-1">{reportsFiltrados.length} checklist{reportsFiltrados.length > 1 ? "s" : ""} encontrado{reportsFiltrados.length > 1 ? "s" : ""}</p>
              {reportsFiltrados.map(report => (
                <button
                  key={report.diaryId}
                  onClick={() => setSelectedReport(report)}
                  className="w-full text-left bg-card border border-border rounded-2xl p-3.5 shadow-card hover:border-primary/40 hover:shadow-md transition-all"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-extrabold font-display">{report.frota}</span>
                      <span className="text-xs text-muted-foreground">{report.tipoEquip}</span>
                    </div>
                    <span className="text-xs text-muted-foreground">{fmtDate(report.data)}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-muted-foreground">👷 {report.operador}</span>
                    <span className="ml-auto flex items-center gap-2">
                      <span className="text-emerald-600 font-bold">{report.okCount}C</span>
                      {report.naoOkCount > 0 && (
                        <span className="text-rose-600 font-bold flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          {report.naoOkCount}NC
                        </span>
                      )}
                      <span className="text-slate-500">{report.naCount}NA</span>
                    </span>
                  </div>
                  <div className="mt-2 pt-2 border-t border-border/50 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    Enviado às {new Date(report.submittedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                    {report.missingEntries && (
                      <span className="ml-auto rounded-full bg-amber-100 text-amber-700 px-2 py-0.5 font-bold">
                        itens não carregados
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
