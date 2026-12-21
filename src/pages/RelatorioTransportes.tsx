/**
 * RelatorioTransportes — Relatório de Transportes de Carreta por período
 * Rota: /relatorios/transportes?ini=...&fim=...&frota=...
 */
import { useNavState, useRefazerBusca } from "@/hooks/useNavState";
import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { ArrowLeft, FileSpreadsheet, Printer, Loader2, Truck } from "lucide-react";
import { Button as PlainButton } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useOgsReference } from "@/hooks/useOgsReference";
import { buildCarretaEmailReport } from "@/lib/buildEquipmentEmailReport";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { Button } from "@/components/ui/button";
import { ExportButton } from "@/components/ui/export-button";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import { toLocalISODate } from "@/lib/date-local";

function fmtDate(d: string) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

// description salva equipamentos como texto: "CP05" ou "PN49, CH33" ou "VAZIO"
function extractTaggedValue(text: string | null | undefined, tag: string): string {
  if (!text) return "";
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(new RegExp(`${escaped}\\s*([^|]+)`, "i"));
  return match?.[1]?.trim() || "";
}

function parseEquipamentos(desc: string | null): [string, string, string] {
  if (!desc) return ["", "", ""];
  const head = desc.split("|")[0]?.trim() || "";
  if (!head || head.toUpperCase() === "VAZIO") return ["", "", ""];
  if (/^(TRECHO:|KM ORIGEM:|KM DESTINO:|RETORNO:|DETALHE:)/i.test(head)) return ["", "", ""];
  const parts = head.split(",").map(s => s.trim()).filter(Boolean);
  return [parts[0] || "", parts[1] || "", parts[2] || ""];
}

function parseTrecho(desc: string | null | undefined): string {
  if (!desc) return "";
  const match = desc.match(/Trecho:\s*([^|]+)/i);
  return match?.[1]?.trim() || "";
}

function isVazio(desc: string | null | undefined): string {
  if (!desc) return "Não";
  return desc.split("|").some((p) => p.trim().toUpperCase() === "VAZIO") ? "Sim" : "Não";
}

// Ordena apontamentos respeitando turno noturno (virada de meia-noite)
const sortTimeEntries = (entries: any[]): any[] => {
  const toMinutes = (t: string | null | undefined): number => {
    if (!t) return 0;
    const [h, m] = t.split(":").map(Number);
    const mins = (h ?? 0) * 60 + (m ?? 0);
    return mins < 7 * 60 ? mins + 24 * 60 : mins;
  };
  return [...entries].sort((a, b) => toMinutes(a.start_time) - toMinutes(b.start_time));
};

function mapEntry(row: any) {
  const [eq1, eq2, eq3] = parseEquipamentos(row.description);
  return {
    id: row.id || crypto.randomUUID(),
    startTime: row.start_time || "",
    endTime: row.end_time || "",
    activity: row.activity || "",
    isParada: false,
    origin: row.origin || "",
    destination: row.destination || "",
    originKm: extractTaggedValue(row.description, "KM Origem:"),
    destinationKm: extractTaggedValue(row.description, "KM Destino:"),
    transportOgs: row.ogs_destination || "",
    transportEquip1: eq1,
    transportEquip1Custom: "",
    transportEquip2: eq2,
    transportEquip2Custom: "",
    transportEquip3: eq3,
    transportEquip3Custom: "",
    transportObs: "",
    returnReason: "",
    returnDetails: "",
    transportInternalDetails: "",
    maintenanceDetails: "",
  };
}

export default function RelatorioTransportes() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/relatorios");
  const [searchParams] = useSearchParams();
  const { data: ogsData = [] } = useOgsReference();

  const frotaParam = searchParams.get("frota") || "";
  const breadcrumbLabel = `Relatório Transportes · ${frotaParam && frotaParam !== "TODAS" ? frotaParam : "Todas as Carretas"}`;
  const { trail, goTo } = useNavigationTrail({ label: breadcrumbLabel });
  const today = toLocalISODate();
  const now = new Date();
  const firstDay = toLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1));

  const [ini, setIni] = useNavState("RelatorioTransportes.ini", searchParams.get("ini") || firstDay);
  const [fim, setFim] = useNavState("RelatorioTransportes.fim", searchParams.get("fim") || today);
  const [loading, setLoading] = useState(false);
  const [diarios, setDiarios] = useState<any[]>([]);
  const [entriesByDiary, setEntriesByDiary] = useState<Record<string, any[]>>({});
  const [buscado, setBuscado] = useState(false);

  const buscar = async () => {
    setLoading(true);
    setBuscado(true);

    let query = (supabase as any)
      .from("equipment_diaries")
      .select("*")
      .eq("equipment_type", "Carreta")
      .or("status.is.null,status.neq.rascunho")
      .gte("date", ini)
      .lte("date", fim)
      .order("date", { ascending: true })
      .order("equipment_fleet", { ascending: true });

    if (frotaParam && frotaParam !== "TODAS") {
      query = query.ilike("equipment_fleet", frotaParam);
    }

    const { data } = await query;
    const rows = data || [];
    setDiarios(rows);

    if (rows.length > 0) {
      const ids = rows.map((d: any) => d.id);
      // Chunkar IDs para evitar limite de 1000 linhas do Supabase
      const CHUNK = 200;
      const allEntries: any[] = [];
      for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        const { data: chunkEntries } = await supabase
          .from("equipment_time_entries")
          .select("*")
          .in("diary_id", chunk)
          .order("start_time");
        allEntries.push(...(chunkEntries || []));
      }
      const map: Record<string, any[]> = {};
      allEntries.forEach((e: any) => {
        if (!map[e.diary_id]) map[e.diary_id] = [];
        map[e.diary_id].push(e);
      });
      // Reordena cada grupo respeitando virada de meia-noite
      Object.keys(map).forEach(id => { map[id] = sortTimeEntries(map[id]); });
      setEntriesByDiary(map);
    } else {
      setEntriesByDiary({});
    }

    setLoading(false);
  };

  useRefazerBusca(buscado, !(searchParams.get("ini") && searchParams.get("fim")), buscar);

  // Busca automática se vier com parâmetros da URL
  useEffect(() => {
    if (searchParams.get("ini") && searchParams.get("fim")) buscar();
  }, []);

  const exportarExcel = () => {
    const linhas: string[][] = [
      ["Data", "Cavalo Mecânico", "Prancha", "Operador", "Turno",
       "KM Inicial", "KM Final", "KM Percorrido",
       "Equip. 01", "Equip. 02", "Equip. 03", "Vazio",
       "OGS Origem", "Endereço Origem", "KM Origem",
       "OGS Destino", "Endereço Destino", "KM Destino",
       "Horário Início", "Horário Fim", "Atividade", "Trecho", "OGS de Destino", "Descrição Bruta"]
    ];

    const extractDigitsToken = (text: string) => {
      const trimmed = (text || "").trim();
      if (!trimmed) return "";
      if (/^\d+$/.test(trimmed)) return trimmed;
      const match = trimmed.match(/\b\d{3,6}\b/);
      return match?.[0] || "";
    };

    const resolveAddr = (raw: string) => {
      const normalized = (raw || "").trim();
      if (!normalized) return "";
      if (normalized.toUpperCase().includes("BASE")) return "PÁTIO CENTRAL / OFICINA";
      if (normalized.includes("|")) return normalized.split("|").slice(1).join("|").trim();
      if (normalized.includes(" — ")) return normalized.split(" — ").slice(1).join(" — ").trim();
      return extractDigitsToken(normalized) ? "" : normalized;
    };

    const resolveNum = (raw: string) => {
      const normalized = (raw || "").trim();
      if (!normalized) return "";
      if (normalized.includes("|")) return extractDigitsToken(normalized.split("|")[0] || "");
      if (normalized.includes(" — ")) return extractDigitsToken(normalized.split(" — ")[0] || "");
      return extractDigitsToken(normalized);
    };

    diarios.forEach((d: any) => {
      const entries = entriesByDiary[d.id] || [];
      const kmIni = Number(d.odometer_initial) || 0;
      const kmFin = Number(d.odometer_final) || 0;
      const kmPerc = kmFin - kmIni;
      const prancha = d.attachment_type || "";

      if (entries.length === 0) {
        linhas.push([fmtDate(d.date), d.equipment_fleet, prancha, d.operator_name, d.period,
          kmIni > 0 ? String(kmIni) : "", kmFin > 0 ? String(kmFin) : "", kmPerc > 0 ? String(kmPerc) : "",
          "", "", "", "Não", "", "", "", "", "", "", "", "", "", "", "", d.observations || ""]);
      } else {
        entries.forEach((e: any) => {
          const [eq1, eq2, eq3] = parseEquipamentos(e.description);
          const vazio = isVazio(e.description);
          const kmOrigem = extractTaggedValue(e.description, "KM Origem:");
          const kmDestino = extractTaggedValue(e.description, "KM Destino:");
          const trecho = parseTrecho(e.description);
          linhas.push([fmtDate(d.date), d.equipment_fleet, prancha, d.operator_name, d.period,
            kmIni > 0 ? String(kmIni) : "", kmFin > 0 ? String(kmFin) : "", kmPerc > 0 ? String(kmPerc) : "",
            eq1, eq2, eq3, vazio,
            resolveNum(e.origin), resolveAddr(e.origin), kmOrigem,
            resolveNum(e.destination), resolveAddr(e.destination), kmDestino,
            e.start_time || "", e.end_time || "", e.activity || "", trecho, e.ogs_destination || "", e.description || ""]);
        });
      }
    });

    const csv = "\uFEFF" + linhas.map(l => l.map(c => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const frotaSufixo = frotaParam && frotaParam !== "TODAS" ? `_${frotaParam.replace(/\s/g,"_")}` : "";
    a.download = `WF_Transportes${frotaSufixo}_${ini}_a_${fim}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportarPdf = (diario: any) => {
    const html = buildCarretaEmailReport({
      fleet: diario.equipment_fleet || "",
      prancha: diario.attachment_type || "",
      date: diario.date || "",
      operator: diario.operator_name || "",
      turno: diario.period || "",
      odometerInitial: String(diario.odometer_initial || ""),
      odometerFinal: String(diario.odometer_final || ""),
      timeEntries: (entriesByDiary[diario.id] || []).map(mapEntry),
      observations: diario.observations || "",
      ogsData: ogsData as any[],
    });
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 500);
  };

  const frotaLabel = frotaParam && frotaParam !== "TODAS" ? frotaParam : "Todas as Carretas";

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <LogoHomeButton className="h-10 object-contain" />
        <div className="flex-1">
          <span className="block font-display font-extrabold text-sm text-primary-foreground">Relatório de Transportes</span>
          <span className="block text-[11px] text-primary-foreground/80">{frotaLabel} • {fmtDate(ini)} a {fmtDate(fim)}</span>
        </div>
      </header>

      <div className="px-4 pb-2 bg-header-gradient">
        <NavigationTrail trail={trail} onSelect={goTo} />
      </div>

      <main className="max-w-4xl mx-auto p-4 space-y-4">
        {/* Filtros */}
        <div className="rdo-card space-y-3">
          <p className="text-sm font-semibold text-foreground">Período e Frota</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] text-muted-foreground">Data Inicial</label>
              <input type="date" value={ini} onChange={e => setIni(e.target.value)}
                className="w-full h-10 text-sm bg-background border border-border rounded-xl px-3" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-muted-foreground">Data Final</label>
              <input type="date" value={fim} onChange={e => setFim(e.target.value)}
                className="w-full h-10 text-sm bg-background border border-border rounded-xl px-3" />
            </div>
          </div>
          <Button onClick={buscar} disabled={loading} className="w-full h-11 gap-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Truck className="w-4 h-4" />}
            {loading ? "Buscando..." : "Gerar Relatório"}
          </Button>
        </div>

        {/* Resultados */}
        {buscado && !loading && (
          <>
            {diarios.length === 0 ? (
              <div className="rdo-card py-8 text-center text-sm text-muted-foreground">
                Nenhum transporte encontrado no período.
              </div>
            ) : (
              <>
                {/* Botão Excel do período completo */}
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">{diarios.length} diário{diarios.length !== 1 ? "s" : ""} encontrado{diarios.length !== 1 ? "s" : ""}</p>
                  <ExportButton variant="outline" size="sm" className="gap-2 text-xs" onClick={exportarExcel}>
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Excel do Período
                  </ExportButton>
                </div>

                {/* Lista de diários */}
                {diarios.map((d: any) => {
                  const entries = entriesByDiary[d.id] || [];
                  const kmIni = Number(d.odometer_initial) || 0;
                  const kmFin = Number(d.odometer_final) || 0;
                  return (
                    <div key={d.id} className="rdo-card space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-display font-bold text-primary">{fmtDate(d.date)} — {d.equipment_fleet}</p>
                          <p className="text-xs text-muted-foreground">{d.operator_name} • Prancha: {d.attachment_type || "—"} • Turno: {d.period}</p>
                          {(kmIni > 0 || kmFin > 0) && (
                            <p className="text-xs text-muted-foreground">
                              KM: {kmIni} → {kmFin} <span className="text-operational font-semibold">({kmFin - kmIni} km)</span>
                            </p>
                          )}
                        </div>
                        <PlainButton variant="outline" size="sm" className="gap-1.5 text-xs shrink-0" onClick={() => exportarPdf(d)}>
                          <Printer className="w-3.5 h-3.5" /> PDF
                        </PlainButton>
                      </div>

                      {entries.length > 0 && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="border-b border-border bg-muted/30">
                                <th className="text-left py-1.5 px-2">Equip. 01</th>
                                <th className="text-left py-1.5 px-2">Equip. 02</th>
                                <th className="text-left py-1.5 px-2">Equip. 03</th>
                                <th className="text-left py-1.5 px-2">Origem</th>
                                <th className="text-left py-1.5 px-2">Destino</th>
                                <th className="text-left py-1.5 px-2">OGS (Destino)</th>
                                <th className="text-left py-1.5 px-2">Horário</th>
                              </tr>
                            </thead>
                            <tbody>
                              {entries.map((e: any) => {
                                const [eq1, eq2, eq3] = parseEquipamentos(e.description);
                                return (
                                  <tr key={e.id} className="border-b border-border/60 last:border-0">
                                    <td className="py-1.5 px-2">{eq1 || "—"}</td>
                                    <td className="py-1.5 px-2">{eq2 || "—"}</td>
                                    <td className="py-1.5 px-2">{eq3 || "—"}</td>
                                    <td className="py-1.5 px-2">{e.origin === "BASE / PÁTIO CENTRAL" ? "BASE" : (e.origin || "—")}</td>
                                    <td className="py-1.5 px-2">{e.destination === "BASE / PÁTIO CENTRAL" ? "BASE" : (e.destination || "—")}</td>
                                    <td className="py-1.5 px-2">{e.ogs_destination || "—"}</td>
                                    <td className="py-1.5 px-2 whitespace-nowrap">{e.start_time} — {e.end_time}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
