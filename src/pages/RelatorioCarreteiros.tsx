/**
 * WF Carreteiros — Relatório por Período
 * Rota: /relatorios/carreteiros
 */
import { useNavState, useRefazerBusca } from "@/hooks/useNavState";
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { ArrowLeft, FileSpreadsheet, Search, Loader2, AlertTriangle, MapPin, Truck, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ExportButton } from "@/components/ui/export-button";
import * as XLSX from "xlsx";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useCanDelete } from "@/hooks/useCanDelete";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import { toast } from "sonner";

function fmtDate(d: string | null) {
  if (!d) return "-";

  // Blindagem: aceita DATE puro (YYYY-MM-DD) e também datetime ISO (YYYY-MM-DDTHH:mm...)
  // sem depender de timezone do navegador.
  const raw = String(d).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const [, y, mm, dd] = m;
    return `${dd}/${mm}/${y}`;
  }

  // Fallback apenas para formatos não-ISO
  return new Date(raw).toLocaleDateString("pt-BR");
}

function fmtDateTime(d: string | null) {
  if (!d) return "-";
  return new Date(d).toLocaleString("pt-BR");
}

function calcDuracao(saida: string | null, chegada: string | null) {
  if (!saida || !chegada) return "-";
  const diff = new Date(chegada).getTime() - new Date(saida).getTime();
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return `${h}h${m.toString().padStart(2, "0")}`;
}

function formatDateInput(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatPeriodoLabel(inicio: string, fim: string) {
  if (!inicio || !fim) return "Período não definido";
  const inicioBR = new Date(`${inicio}T00:00:00`).toLocaleDateString("pt-BR");
  const fimBR = new Date(`${fim}T00:00:00`).toLocaleDateString("pt-BR");
  return inicio === fim ? inicioBR : `${inicioBR} até ${fimBR}`;
}

function loadStatusBadgeClasses(status: string | null | undefined) {
  const v = (status || "").toUpperCase().trim();
  if (v === "CHEIO") return "bg-green-100 text-green-700 border border-green-200";
  if (v === "MEIA CARGA") return "bg-amber-100 text-amber-700 border border-amber-200";
  if (v === "VAZIO") return "bg-slate-100 text-slate-700 border border-slate-200";
  return "bg-muted text-muted-foreground border border-border";
}

export default function RelatorioCarreteiros() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const origem = searchParams.get("origem") || "";
  const goBack = useSmartBack(origem === "gestao-frotas" ? "/gestao-frotas" : "/relatorios");
  const { isAdmin } = useIsAdmin();
  const { canDelete } = useCanDelete();
  const { trail, goTo } = useNavigationTrail({ label: "Relatório Carreteiros" });
  const hoje = new Date();
  const primeiroDiaMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const [dataInicio, setDataInicio] = useNavState("RelatorioCarreteiros.dataInicio", formatDateInput(primeiroDiaMes));
  const [dataFim, setDataFim] = useNavState("RelatorioCarreteiros.dataFim", formatDateInput(hoje));
  const [placa, setPlaca] = useNavState("RelatorioCarreteiros.placa", "");
  const [placas, setPlacas] = useState<string[]>([]);
  const [trips, setTrips] = useState<any[]>([]);
  const [ogsMap, setOgsMap] = useState<Record<string, string>>({});
  const [capacidadeMap, setCapacidadeMap] = useState<Record<string, number>>({});
  const [apontadoresMap, setApontadoresMap] = useState<Record<string, string>>({});

  // Carregar mapa UUID -> OGS (obra)
  useEffect(() => {
    supabase.from("ogs_reference").select("id,ogs_number,client_name,location_address")
      .then(({ data }) => {
        if (data) {
          const map: Record<string,string> = {};
          (data as any[]).forEach((o: any) => {
            const ogsNum = o.ogs_number || "OGS";
            const cliente = o.client_name ? ` — ${o.client_name}` : "";
            map[o.id] = `${ogsNum}${cliente}`;
          });
          setOgsMap(map);
        }
      });
  }, []);

  // Carregar mapa placa -> capacidade
  useEffect(() => {
    supabase.from("truck_registry").select("placa,capacidade_m3")
      .then(({ data }) => {
        if (data) {
          const map: Record<string, number> = {};
          (data as any[]).forEach((t: any) => {
            if (t?.placa) map[t.placa] = Number(t.capacidade_m3) || 0;
          });
          setCapacidadeMap(map);
        }
      });
  }, []);
  const [loading, setLoading] = useState(false);
  const [buscou, setBuscou] = useState(false);
  const [filtroErro, setFiltroErro] = useState("");
  const [excluindoId, setExcluindoId] = useState<string | null>(null);

  // Carregar placas disponíveis
  useEffect(() => {
    supabase.from("trucker_trips").select("truck_plate").then(({ data }) => {
      if (data) {
        const uniq = [...new Set(data.map((r: any) => r.truck_plate).filter(Boolean))].sort();
        setPlacas(uniq);
      }
    });
  }, []);

  const buscar = async () => {
    if (!dataInicio || !dataFim) {
      setFiltroErro("Preencha data inicial e data final.");
      setTrips([]);
      setBuscou(true);
      return;
    }

    if (dataInicio > dataFim) {
      setFiltroErro("A data inicial não pode ser maior que a data final.");
      setTrips([]);
      setBuscou(true);
      return;
    }

    setFiltroErro("");
    setLoading(true);
    setBuscou(true);

    let query = (supabase as any)
      .from("trucker_trips")
      .select("*")
      .gte("date", dataInicio)
      .lte("date", dataFim)
      .order("date", { ascending: false })
      .order("truck_plate");

    if (placa) query = query.eq("truck_plate", placa);

    const { data } = await query;
    const lista = data || [];
    setTrips(lista);

    const userIds = [...new Set(
      lista
        .flatMap((t: any) => [t.departure_user_id, t.arrival_user_id])
        .filter(Boolean)
    )] as string[];

    if (userIds.length > 0) {
      const { data: perfis } = await (supabase as any)
        .from("profiles")
        .select("user_id,nome_completo,email")
        .in("user_id", userIds);

      const map: Record<string, string> = {};
      (perfis || []).forEach((p: any) => {
        map[p.user_id] = p.nome_completo || p.email || p.user_id;
      });
      setApontadoresMap(map);
    } else {
      setApontadoresMap({});
    }

    setLoading(false);
  };

  useRefazerBusca(buscou, true, buscar);

  const excluirViagem = async (id: string) => {
    if (!(isAdmin && canDelete)) return;

    const confirmar = window.confirm("Excluir este lançamento de viagem? Essa ação não pode ser desfeita.");
    if (!confirmar) return;

    setExcluindoId(id);
    const { error } = await supabase.from("trucker_trips").delete().eq("id", id);
    setExcluindoId(null);

    if (error) {
      toast.error("Erro ao excluir viagem: " + error.message);
      return;
    }

    setTrips(prev => prev.filter((t: any) => t.id !== id));
    toast.success("Viagem excluída.");
  };

  // Viagens incompletas (saída sem chegada há mais de 4h)
  const viagensIncompletas = useMemo(() => {
    const agora = Date.now();
    return trips.filter(t =>
      t.status !== "CONCLUÍDO" &&
      t.departure_time &&
      (agora - new Date(t.departure_time).getTime()) > 4 * 3600000
    );
  }, [trips]);

  // Resumo por placa
  const resumoPorPlaca = useMemo(() => {
    const map: Record<string, { viagens: number; m3: number; ogs: Set<string>; dias: Set<string>; materiais: Record<string, number> }> = {};
    trips.filter(t => t.status === "CONCLUÍDO").forEach(t => {
      const p = t.truck_plate || "-";
      if (!map[p]) map[p] = { viagens: 0, m3: 0, ogs: new Set(), dias: new Set(), materiais: {} };
      map[p].viagens++;
      map[p].m3 += Number(t.quantity) || 0;
      if (t.origin_ogs_id) map[p].ogs.add(ogsMap[t.origin_ogs_id] || t.origin_ogs_id);
      if (t.date) map[p].dias.add(t.date);
      const mat = t.material_type || "Outros";
      map[p].materiais[mat] = (map[p].materiais[mat] || 0) + 1;
    });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [trips, ogsMap]);

  const totalViagens = resumoPorPlaca.reduce((s, [, v]) => s + v.viagens, 0);
  const totalM3 = resumoPorPlaca.reduce((s, [, v]) => s + v.m3, 0);

  const periodoLabel = formatPeriodoLabel(dataInicio, dataFim);

  const nomeApontador = (userId: string | null | undefined) => {
    if (!userId) return "-";
    return apontadoresMap[userId] || userId;
  };

  const nomeOgsObra = (originOgsId: string | null | undefined) => {
    if (!originOgsId) return "-";
    return ogsMap[originOgsId] || originOgsId;
  };

  const inferirSituacaoSaida = (trip: any): string => {
    const valorAtual = (trip?.departure_load_status || "").toString().trim();
    if (valorAtual) return valorAtual;

    const qtd = Number(trip?.quantity) || 0;
    if (qtd === 0) return "VAZIO";

    const cap = Number(capacidadeMap[trip?.truck_plate || ""]) || 0;
    if (cap > 0) {
      const tolerancia = 0.05;
      if (Math.abs(qtd - cap) <= tolerancia) return "CHEIO";
      if (Math.abs(qtd - cap / 2) <= tolerancia) return "MEIA CARGA";
    }

    // fallback para históricos sem capacidade cadastrada
    if (qtd > 0) return "CHEIO";

    return "-";
  };

  const inferirSituacaoChegada = (trip: any): string => {
    const valorAtual = (trip?.arrival_load_status || "").toString().trim();
    if (valorAtual) return valorAtual;
    return "-";
  };

  const justificativaGpsSaida = (trip: any): string => {
    if (trip?.departure_geo) return "GPS registrado";

    const reasonMap: Record<string, string> = {
      SEM_SINAL_RODOVIA: "Sem sinal na rodovia",
      GPS_DESATIVADO_APARELHO: "GPS desativado no aparelho",
      PERMISSAO_NEGADA: "Permissão de localização negada",
      FALHA_TEMPORARIA: "Falha momentânea do app/dispositivo",
      OUTRO: "Outro motivo",
    };

    const motivo = reasonMap[(trip?.departure_gps_issue_reason || "").toString()] || "Não informado";
    const obs = (trip?.departure_gps_issue_notes || "").toString().trim();
    return obs ? `${motivo} — ${obs}` : motivo;
  };

  function exportarExcel() {
    const wb = XLSX.utils.book_new();

    // Aba 1: Resumo por placa
    const resumoRows: any[][] = [
      [`RELATÓRIO CARRETEIROS — ${periodoLabel}`],
      [],
      ["Placa", "Viagens", "m³ Total", "Dias Trabalhados", "OGS", "Materiais"],
      ...resumoPorPlaca.map(([p, v]) => [
        p,
        v.viagens,
        v.m3.toFixed(2),
        v.dias.size,
        [...v.ogs].join(", "),
        Object.entries(v.materiais).map(([m, n]) => `${m}(${n})`).join(", "),
      ]),
      [],
      ["TOTAL", totalViagens, totalM3.toFixed(2)],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumoRows), "Resumo");

    // Aba 2: Detalhe de todas as viagens
    const detalheRows: any[][] = [
      ["Data", "Placa", "Material", "Qtd (m³)", "Situação Saída", "Situação Chegada", "OGS (Obra)", "Encarregado", "Destino", "Apontador Origem", "Apontador Destino", "Saída", "Chegada", "Duração", "Status", "GPS Saída", "Justificativa GPS Saída", "GPS Chegada"],
      ...trips.map(t => [
        fmtDate(t.date),
        t.truck_plate || "-",
        t.material_type || "-",
        Number(t.quantity) || 0,
        inferirSituacaoSaida(t),
        inferirSituacaoChegada(t),
        nomeOgsObra(t.origin_ogs_id),
        t.encarregado || "-",
        t.destination_id || "-",
        nomeApontador(t.departure_user_id),
        nomeApontador(t.arrival_user_id),
        fmtDateTime(t.departure_time),
        fmtDateTime(t.arrival_time),
        calcDuracao(t.departure_time, t.arrival_time),
        t.status || "-",
        t.departure_geo || "-",
        justificativaGpsSaida(t),
        t.arrival_geo || "-",
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detalheRows), "Detalhe Viagens");

    // Aba 3: Viagens incompletas
    if (viagensIncompletas.length > 0) {
      const incompRows: any[][] = [
        ["⚠️ VIAGENS SEM CHEGADA REGISTRADA"],
        [],
        ["Data", "Placa", "Material", "Qtd", "Saída", "Horas em aberto"],
        ...viagensIncompletas.map(t => {
          const h = Math.floor((Date.now() - new Date(t.departure_time).getTime()) / 3600000);
          return [fmtDate(t.date), t.truck_plate, t.material_type, t.quantity, fmtDateTime(t.departure_time), `${h}h em aberto`];
        }),
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(incompRows), "Incompletas");
    }

    const inicioSafe = (dataInicio || "inicio").replace(/-/g, "");
    const fimSafe = (dataFim || "fim").replace(/-/g, "");
    XLSX.writeFile(wb, `WF_Carreteiros_${inicioSafe}_${fimSafe}.xlsx`);
  }

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg print:hidden">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <LogoHomeButton className="h-7 object-contain" />
        <div className="flex-1">
          <span className="block font-display font-bold text-sm text-primary-foreground">Relatório Carreteiros</span>
          <span className="block text-[10px] text-primary-foreground/70">Relatório por período de viagens</span>
        </div>
        {buscou && trips.length > 0 && (
          <ExportButton size="sm" onClick={exportarExcel} className="bg-green-600 hover:bg-green-700 text-white border-0 gap-1">
            <FileSpreadsheet className="w-4 h-4" /> Excel
          </ExportButton>
        )}
      </header>

      <div className="px-4 pb-2 bg-header-gradient print:hidden">
        <NavigationTrail trail={trail} onSelect={goTo} />
      </div>

      <main className="max-w-5xl mx-auto p-4 space-y-4">
        {/* Filtros */}
        <div className="rdo-card space-y-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Filtros</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Data inicial</label>
              <input
                type="date"
                value={dataInicio}
                onChange={e => setDataInicio(e.target.value)}
                className="w-full h-10 px-3 text-sm rounded-xl border border-border bg-background outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Data final</label>
              <input
                type="date"
                value={dataFim}
                onChange={e => setDataFim(e.target.value)}
                className="w-full h-10 px-3 text-sm rounded-xl border border-border bg-background outline-none"
              />
            </div>
            <div className="space-y-1 lg:col-span-2">
              <label className="text-xs text-muted-foreground">Placa (opcional)</label>
              <select value={placa} onChange={e => setPlaca(e.target.value)}
                className="w-full h-10 px-3 text-sm rounded-xl border border-border bg-background outline-none">
                <option value="">Todas as placas</option>
                {placas.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const hojeTxt = formatDateInput(new Date());
                setDataInicio(hojeTxt);
                setDataFim(hojeTxt);
              }}
            >
              1 dia (hoje)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const h = new Date();
                const ontem = new Date(h.getFullYear(), h.getMonth(), h.getDate() - 1);
                const ontemTxt = formatDateInput(ontem);
                setDataInicio(ontemTxt);
                setDataFim(ontemTxt);
              }}
            >
              Ontem
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const h = new Date();
                const seteDiasAtras = new Date(h.getFullYear(), h.getMonth(), h.getDate() - 6);
                setDataInicio(formatDateInput(seteDiasAtras));
                setDataFim(formatDateInput(h));
              }}
            >
              Últimos 7 dias
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const h = new Date();
                const trintaDiasAtras = new Date(h.getFullYear(), h.getMonth(), h.getDate() - 29);
                setDataInicio(formatDateInput(trintaDiasAtras));
                setDataFim(formatDateInput(h));
              }}
            >
              Últimos 30 dias
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const h = new Date();
                setDataInicio(formatDateInput(new Date(h.getFullYear(), h.getMonth(), 1)));
                setDataFim(formatDateInput(h));
              }}
            >
              Mês atual
            </Button>
          </div>
          {filtroErro && (
            <p className="text-xs text-red-600 font-medium">{filtroErro}</p>
          )}

          <Button onClick={buscar} disabled={loading} className="gap-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {loading ? "Buscando..." : "Gerar Relatório"}
          </Button>
        </div>

        {buscou && !loading && (
          <>
            {/* Alerta de viagens incompletas */}
            {viagensIncompletas.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-600" />
                  <p className="text-sm font-bold text-amber-800">
                    {viagensIncompletas.length} viagem{viagensIncompletas.length > 1 ? "ns" : ""} sem chegada registrada
                  </p>
                </div>
                <div className="space-y-1">
                  {viagensIncompletas.map(t => {
                    const h = Math.floor((Date.now() - new Date(t.departure_time).getTime()) / 3600000);
                    return (
                      <p key={t.id} className="text-xs text-amber-700">
                        🚛 <strong>{t.truck_plate}</strong> — saiu em {fmtDateTime(t.departure_time)} ({h}h em aberto) · {t.material_type}
                      </p>
                    );
                  })}
                </div>
              </div>
            )}

            {trips.length === 0 ? (
              <div className="rdo-card py-10 text-center">
                <Truck className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">Nenhuma viagem encontrada para {periodoLabel}.</p>
              </div>
            ) : (
              <>
                {/* Resumo geral */}
                <div className="rdo-card">
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <p className="font-display font-bold text-base">{periodoLabel}</p>
                      <p className="text-xs text-muted-foreground">{placa || "Todas as placas"}</p>
                    </div>
                    <div className="flex gap-6 text-center">
                      <div>
                        <p className="text-2xl font-bold text-operational">{totalViagens}</p>
                        <p className="text-xs text-muted-foreground">Viagens</p>
                      </div>
                      <div>
                        <p className="text-2xl font-bold text-green-600">{totalM3.toFixed(1)}</p>
                        <p className="text-xs text-muted-foreground">m³ Total</p>
                      </div>
                      <div>
                        <p className="text-2xl font-bold text-operational-neutral">{resumoPorPlaca.length}</p>
                        <p className="text-xs text-muted-foreground">Placas</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Resumo por placa */}
                <div className="rdo-card space-y-3">
                  <p className="text-sm font-semibold">Resumo por Placa</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="text-left py-2 pr-3">Placa</th>
                          <th className="text-right py-2 pr-3">Viagens</th>
                          <th className="text-right py-2 pr-3">m³ Total</th>
                          <th className="text-right py-2 pr-3">Dias</th>
                          <th className="text-left py-2 pr-3">OGS</th>
                          <th className="text-left py-2">Materiais</th>
                        </tr>
                      </thead>
                      <tbody>
                        {resumoPorPlaca.map(([p, v]) => (
                          <tr key={p} className="border-b border-border/40">
                            <td className="py-2 pr-3 font-bold text-primary">{p}</td>
                            <td className="py-2 pr-3 text-right">{v.viagens}</td>
                            <td className="py-2 pr-3 text-right font-medium">{v.m3.toFixed(2)}</td>
                            <td className="py-2 pr-3 text-right">{v.dias.size}</td>
                            <td className="py-2 pr-3 text-muted-foreground">{[...v.ogs].join(", ") || "-"}</td>
                            <td className="py-2 text-muted-foreground">
                              {Object.entries(v.materiais).map(([m, n]) => (
                                <span key={m} className="inline-flex items-center mr-1 px-1.5 py-0.5 rounded bg-muted text-[10px]">{m} ({n})</span>
                              ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-border font-bold">
                          <td className="py-2 pr-3">TOTAL</td>
                          <td className="text-operational-value py-2 pr-3 text-right">{totalViagens}</td>
                          <td className="text-operational-value py-2 pr-3 text-right">{totalM3.toFixed(2)}</td>
                          <td colSpan={3} />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* Detalhe de viagens */}
                <div className="rdo-card space-y-3">
                  <p className="text-sm font-semibold">Detalhe das Viagens</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs min-w-[1280px]">
                      <thead>
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="text-left py-2 pr-3">Data</th>
                          <th className="text-left py-2 pr-3">Placa</th>
                          <th className="text-left py-2 pr-3">Material</th>
                          <th className="text-right py-2 pr-3">m³</th>
                          <th className="text-left py-2 pr-3">Sit. Saída</th>
                          <th className="text-left py-2 pr-3">Sit. Chegada</th>
                          <th className="text-left py-2 pr-3">OGS (Obra)</th>
                          <th className="text-left py-2 pr-3">Encarregado</th>
                          <th className="text-left py-2 pr-3">Destino</th>
                          <th className="text-left py-2 pr-3">Apontador Origem</th>
                          <th className="text-left py-2 pr-3">Apontador Destino</th>
                          <th className="text-left py-2 pr-3">Saída</th>
                          <th className="text-left py-2 pr-3">Chegada</th>
                          <th className="text-right py-2 pr-3">Duração</th>
                          <th className="text-left py-2 pr-3">GPS Saída</th>
                          <th className="text-left py-2 pr-3">Justificativa GPS Saída</th>
                          <th className="text-left py-2">GPS Chegada</th>
                          {isAdmin && canDelete && <th className="text-right py-2 pl-2">Ações</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {trips.map(t => (
                          <tr key={t.id} className="border-b border-border/40">
                            <td className="py-2 pr-3">{fmtDate(t.date)}</td>
                            <td className="py-2 pr-3 font-medium">{t.truck_plate || "-"}</td>
                            <td className="py-2 pr-3">{t.material_type || "-"}</td>
                            <td className="py-2 pr-3 text-right">{Number(t.quantity).toFixed(2)}</td>
                            <td className="py-2 pr-3">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${loadStatusBadgeClasses(inferirSituacaoSaida(t))}`}>
                                {inferirSituacaoSaida(t)}
                              </span>
                            </td>
                            <td className="py-2 pr-3">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${loadStatusBadgeClasses(inferirSituacaoChegada(t))}`}>
                                {inferirSituacaoChegada(t)}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-muted-foreground">{nomeOgsObra(t.origin_ogs_id)}</td>
                            <td className="py-2 pr-3 text-muted-foreground">{t.encarregado || "-"}</td>
                            <td className="py-2 pr-3">{t.destination_id || "-"}</td>
                            <td className="py-2 pr-3 text-muted-foreground">{nomeApontador(t.departure_user_id)}</td>
                            <td className="py-2 pr-3 text-muted-foreground">{nomeApontador(t.arrival_user_id)}</td>
                            <td className="py-2 pr-3">{t.departure_time ? new Date(t.departure_time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "-"}</td>
                            <td className="py-2 pr-3">{t.arrival_time ? new Date(t.arrival_time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : <span className="text-amber-500 font-medium">Em trânsito</span>}</td>
                            <td className="py-2 pr-3 text-right">{calcDuracao(t.departure_time, t.arrival_time)}</td>
                            <td className="py-2 pr-3">
                              {t.departure_geo ? (
                                <a href={`https://maps.google.com/?q=${t.departure_geo}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                                  <MapPin className="w-3.5 h-3.5" />
                                  <span>Mapa</span>
                                </a>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-700 border border-amber-200">
                                  Sem GPS na saída
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-3 text-muted-foreground">{justificativaGpsSaida(t)}</td>
                            <td className="py-2">
                              {t.arrival_geo ? (
                                <a href={`https://maps.google.com/?q=${t.arrival_geo}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                                  <MapPin className="w-3.5 h-3.5" />
                                  <span>Mapa</span>
                                </a>
                              ) : <span className="text-muted-foreground">—</span>}
                            </td>
                            {isAdmin && canDelete && (
                              <td className="py-2 pl-2 text-right">
                                <button
                                  onClick={() => excluirViagem(t.id)}
                                  disabled={excluindoId === t.id}
                                  className="inline-flex items-center justify-center text-muted-foreground hover:text-destructive transition-colors disabled:opacity-40"
                                  title="Excluir lançamento"
                                >
                                  {excluindoId === t.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-4 h-4" />
                                  )}
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
