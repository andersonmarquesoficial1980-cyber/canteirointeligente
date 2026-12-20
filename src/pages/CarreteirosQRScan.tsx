/**
 * /carreteiros/scan/:truckId
 * Página aberta ao escanear QR Code do caminhão.
 * Detecta se há viagem em aberto (lança chegada) ou não (lança saída).
 */
import { currentCompanyId } from "@/config/company";
import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Truck, MapPin, Send, CheckCircle2, Loader2, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOgsReference } from "@/hooks/useOgsReference";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { getLegacyModeState, isLegacyFallbackEnabled } from "@/lib/materialsFeatureFlags";

const GPS_REASON_OPTIONS = [
  { value: "SEM_SINAL_RODOVIA", label: "Sem sinal na rodovia" },
  { value: "GPS_DESATIVADO_APARELHO", label: "GPS desativado no aparelho" },
  { value: "PERMISSAO_NEGADA", label: "Permissão de localização negada" },
  { value: "FALHA_TEMPORARIA", label: "Falha momentânea do app/dispositivo" },
  { value: "OUTRO", label: "Outro motivo" },
] as const;
type GpsReason = typeof GPS_REASON_OPTIONS[number]["value"];

function localDateISO() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

const toLoadStatus = (tipo: "maxima"|"meia"|"vazio"): "CHEIO" | "MEIA CARGA" | "VAZIO" => {
  if (tipo === "meia") return "MEIA CARGA";
  if (tipo === "vazio") return "VAZIO";
  return "CHEIO";
};

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export default function CarreteirosQRScan() {
  const { truckId } = useParams<{ truckId: string }>();
  const navigate = useNavigate();
  const { data: ogsData } = useOgsReference();

  const [loading, setLoading] = useState(true);
  const [truck, setTruck] = useState<any>(null);
  const [tripAberta, setTripAberta] = useState<any>(null);
  const [geoStatus, setGeoStatus] = useState<"aguardando" | "ok" | "erro">("aguardando");
  const [geo, setGeo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<"saida" | "chegada" | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // Campos do formulário de saída
  const [material, setMaterial] = useState("");
  const [quantidadeTipo, setQuantidadeTipo] = useState<"maxima"|"meia"|"vazio">("maxima");
  const [originOgs, setOriginOgs] = useState("");
  const [destination, setDestination] = useState("Canteiro");
  const [arrivalLoadStatus, setArrivalLoadStatus] = useState<""|"CHEIO"|"MEIA CARGA"|"VAZIO">("");
  const [materiais, setMateriais] = useState<string[]>([]);
  const legacyFallbackEnabled = isLegacyFallbackEnabled();
  const legacyModeState = getLegacyModeState();
  const [gpsIssueReason, setGpsIssueReason] = useState<"" | GpsReason>("");
  const [gpsIssueNotes, setGpsIssueNotes] = useState("");
  const [gpsJustificationRequired, setGpsJustificationRequired] = useState(false);

  const captureGeoNow = async (): Promise<string | null> => {
    if (geo) return geo;
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000, enableHighAccuracy: true })
      );
      const valor = `${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}`;
      setGeo(valor);
      setGeoStatus("ok");
      return valor;
    } catch {
      setGeoStatus("erro");
      return null;
    }
  };

  useEffect(() => {
    if (!truckId) return;
    async function load() {
      // Buscar caminhão
      const { data: t } = await supabase.from("truck_registry").select("*").eq("id", truckId).maybeSingle();
      setTruck(t);

      // Verificar se há viagem em aberto (saída sem chegada)
      const { data: trips } = await supabase.from("trucker_trips")
        .select("*")
        .eq("truck_plate", t?.placa)
        .eq("status", "EM TRÂNSITO")
        .order("departure_time", { ascending: false })
        .limit(1);
      setTripAberta(trips?.[0] || null);
      setLoading(false);
    }
    load();
  }, [truckId]);

  // Capturar GPS
  useEffect(() => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo(`${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}`);
        setGeoStatus("ok");
      },
      () => setGeoStatus("erro"),
      { timeout: 8000, enableHighAccuracy: true }
    );
  }, []);

  // Materiais de Transporte: usa central e, quando habilitado, também legado
  useEffect(() => {
    async function loadMateriaisTransporte() {
      const matResp = await supabase
        .from("materiais")
        .select("nome,tipo_uso,tipos_uso")
        .or("tipo_uso.eq.Transporte,tipo_uso.eq.Ambos,tipos_uso.cs.{Transporte},tipos_uso.cs.{Ambos}")
        .order("nome");

      const legacyResp = legacyFallbackEnabled
        ? await supabase.from("insumos_materiais").select("nome").eq("ativo", true).order("nome")
        : { data: [] as any[], error: null as any };

      const merged = new Set<string>();
      (legacyResp.data || []).forEach((m: any) => {
        const nome = String(m?.nome || "").trim();
        if (nome) merged.add(nome);
      });

      if (!matResp.error) {
        (matResp.data || []).forEach((m: any) => {
          const nome = String(m?.nome || "").trim();
          if (nome) merged.add(nome);
        });
      }

      setMateriais(Array.from(merged).sort((a, b) => a.localeCompare(b, "pt-BR")));
    }

    loadMateriaisTransporte();
  }, [legacyFallbackEnabled]);

  const hasMaterialsAvailable = materiais.length > 0;

  const ogsExpandido = (ogsData || []).flatMap((o: any) => {
    const addrs = (o.location_address || "").split(";").map((a: string) => a.trim()).filter(Boolean);
    if (addrs.length <= 1) return [{ value: o.id, label: `${o.ogs_number} — ${o.client_name}${o.location_address ? ` — ${o.location_address}` : ""}` }];
    return addrs.map((addr: string) => ({ value: o.id, label: `${o.ogs_number} — ${addr}` }));
  });

  async function lancarSaida() {
    if (!hasMaterialsAvailable) { setErro("Nenhum material disponível. Cadastre no Painel > Materiais antes de lançar saída."); return; }
    if (!material || !destination) { setErro("Selecione o Material e o Destino."); return; }
    setSubmitting(true); setErro(null);
    // Calcular quantidade baseado no tipo selecionado
    const cap = truck?.capacidade_m3 || 0;
    if (quantidadeTipo !== "vazio" && (!Number.isFinite(cap) || cap <= 0)) {
      setSubmitting(false);
      setErro("Capacidade do caminhão está zerada. Ajuste a capacidade no Painel de Controle antes de lançar como CHEIO/MEIA CARGA.");
      return;
    }
    const qtd = quantidadeTipo === "maxima" ? cap
      : quantidadeTipo === "meia" ? cap / 2
      : 0;

    const { data: { user } } = await supabase.auth.getUser();
    const geoAtSubmit = await captureGeoNow();

    if (!geoAtSubmit) {
      setGpsJustificationRequired(true);
      if (!gpsIssueReason) {
        setSubmitting(false);
        setErro("Sem GPS na saída: selecione a justificativa para concluir o lançamento.");
        return;
      }
      if (gpsIssueReason === "OUTRO" && !gpsIssueNotes.trim()) {
        setSubmitting(false);
        setErro("Descreva o motivo no campo de observação para concluir o lançamento.");
        return;
      }
    } else {
      setGpsJustificationRequired(false);
    }

    // Usar fetch com service key para evitar problema de RLS sem autenticação
    const payload = {
      truck_plate: truck.placa,
      material_type: material,
      quantity: qtd,
      origin_ogs_id: originOgs || null,
      destination_id: destination,
      departure_load_status: toLoadStatus(quantidadeTipo),
      departure_user_id: user?.id || null,
      departure_time: new Date().toISOString(),
      departure_geo: geoAtSubmit,
      departure_gps_issue_reason: geoAtSubmit ? null : gpsIssueReason,
      departure_gps_issue_notes: geoAtSubmit ? null : (gpsIssueReason === "OUTRO" ? gpsIssueNotes.trim() : null),
      status: "EM TRÂNSITO",
      date: localDateISO(),
      company_id: currentCompanyId(),
    };
    try {
      const { error: insertError } = await (supabase as any)
        .from("trucker_trips")
        .insert(payload);
      setSubmitting(false);
      if (!insertError) {
        setDone("saida");
        setGpsIssueReason("");
        setGpsIssueNotes("");
        setGpsJustificationRequired(false);
      } else {
        setErro("Erro ao registrar saída: " + insertError.message.slice(0, 120));
      }
    } catch (e: any) {
      setSubmitting(false);
      setErro("Erro de rede: " + e.message);
    }
  }

  async function lancarChegada() {
    if (!tripAberta) return;
    if (!arrivalLoadStatus) { setErro("Selecione como o caminhão chegou: Cheio, Meia Carga ou Vazio."); return; }
    setSubmitting(true); setErro(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const geoAtSubmit = await captureGeoNow();
      const { error: updateError } = await (supabase as any)
        .from("trucker_trips")
        .update({ arrival_time: new Date().toISOString(), arrival_geo: geoAtSubmit, arrival_user_id: user?.id || null, arrival_load_status: arrivalLoadStatus, status: "CONCLUÍDO" })
        .eq("id", tripAberta.id);
      setSubmitting(false);
      if (updateError) { setErro("Erro: " + updateError.message.slice(0, 100)); }
      else setDone("chegada");
    } catch (e: any) {
      setSubmitting(false);
      setErro("Erro de rede: " + e.message);
    }
  }

  const inp: React.CSSProperties = { width: "100%", height: 44, borderRadius: 12, border: "1.5px solid #e5e7eb", padding: "0 14px", fontSize: 14, outline: "none", boxSizing: "border-box", background: "white" };

  if (loading) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc" }}>
      <Loader2 size={32} color="#006C88" className="animate-spin" />
    </div>
  );

  if (!truck) return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, background: "#f8fafc" }}>
      <AlertTriangle size={48} color="#ef4444" />
      <p style={{ marginTop: 12, fontSize: 16, fontWeight: 700, color: "#374151" }}>Caminhão não encontrado</p>
      <p style={{ fontSize: 13, color: "#9ca3af" }}>QR Code inválido ou caminhão removido</p>
    </div>
  );

  if (done) return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, background: done === "saida" ? "#eff6ff" : "#f0fdf4" }}>
      <CheckCircle2 size={64} color={done === "saida" ? "#0055AA" : "#16a34a"} />
      <p style={{ marginTop: 16, fontSize: 20, fontWeight: 900, color: done === "saida" ? "#0055AA" : "#16a34a", fontFamily: "Inter, system-ui, sans-serif" }}>
        {done === "saida" ? "Saída Registrada!" : "Chegada Registrada!"}
      </p>
      <p style={{ fontSize: 14, color: "#6b7280", marginTop: 8, textAlign: "center" }}>
        {truck.placa} · {new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
      </p>
      {geo && <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 6 }}>📍 GPS: {geo}</p>}
      {done === "saida" && (
        <div style={{ marginTop: 20, background: "#E9F6F9", borderRadius: 12, padding: "12px 16px", maxWidth: 320, textAlign: "center" }}>
          <p style={{ fontSize: 13, color: "#006C88", fontWeight: 600, lineHeight: 1.5 }}>
            📦 Na chegada ao canteiro, o apontador deve escanear novamente o QR Code deste caminhão para registrar a chegada.
          </p>
        </div>
      )}
      <button onClick={() => { window.close(); if (!window.closed) window.history.back(); }}
        style={{ marginTop: 24, padding: "12px 32px", borderRadius: 12, background: done === "saida" ? "#0055AA" : "#16a34a", color: "white", fontWeight: 700, fontSize: 15, border: "none", cursor: "pointer" }}>
        Fechar
      </button>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", paddingBottom: 32 }}>
      {/* Header */}
      <div style={{ background: "var(--brand-header)", padding: "16px", display: "flex", alignItems: "center", gap: 12 }}>
        <LogoHomeButton style={{ height: 32 }} />
        <div>
          <p style={{ color: "white", fontWeight: 800, fontSize: 14, fontFamily: "Inter, system-ui, sans-serif" }}>WF Carreteiros</p>
          <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 11 }}>Registro por QR Code</p>
        </div>
      </div>

      <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px 16px" }}>
        <div
          style={{
            marginBottom: 12,
            borderRadius: 12,
            padding: "10px 12px",
            border: legacyFallbackEnabled ? "1px solid #fcd34d" : "1px solid #86efac",
            background: legacyFallbackEnabled ? "#fffbeb" : "#f0fdf4",
          }}
        >
          <p style={{ fontSize: 12, fontWeight: 800, color: legacyFallbackEnabled ? "#92400e" : "#166534" }}>
            {legacyFallbackEnabled ? "Modo ativo: Compatibilidade (Central + Legado)" : "Modo ativo: Corte definitivo (Somente Central)"}
          </p>
          {!legacyFallbackEnabled && legacyModeState.rollbackUntil && (
            <p style={{ fontSize: 11, color: "#166534", marginTop: 4 }}>
              Janela de rollback até {new Date(legacyModeState.rollbackUntil).toLocaleString("pt-BR")}
            </p>
          )}
        </div>

        {!hasMaterialsAvailable && (
          <div style={{ marginBottom: 12, border: "1px solid #fecaca", background: "#fef2f2", borderRadius: 12, padding: "10px 12px" }}>
            <p style={{ fontSize: 12, fontWeight: 800, color: "#b91c1c" }}>Trava de segurança: sem materiais disponíveis</p>
            <p style={{ fontSize: 11, color: "#b91c1c", marginTop: 4 }}>Cadastre materiais no painel para liberar lançamentos.</p>
          </div>
        )}

        {/* Info do caminhão */}
        <div style={{ background: "white", borderRadius: 16, padding: 16, marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)", display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ width: 52, height: 52, borderRadius: 12, background: "linear-gradient(135deg,#092239,#006C88)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Truck size={24} color="white" />
          </div>
          <div>
            <p style={{ fontSize: 20, fontWeight: 900, color: "#1e293b", fontFamily: "Inter, system-ui, sans-serif" }}>{truck.placa}</p>
            <p style={{ fontSize: 12, color: "#9ca3af" }}>{truck.fornecedor || "Caminhão Basculante"}{truck.modelo ? ` · ${truck.modelo}` : ""}</p>
          </div>
          {/* GPS status */}
          <div style={{ marginLeft: "auto", textAlign: "center" }}>
            <MapPin size={20} color={geoStatus === "ok" ? "#22c55e" : geoStatus === "erro" ? "#ef4444" : "#f97316"} />
            <p style={{ fontSize: 9, color: geoStatus === "ok" ? "#22c55e" : "#9ca3af", marginTop: 2 }}>
              {geoStatus === "ok" ? "GPS OK" : geoStatus === "erro" ? "Sem GPS" : "..."}
            </p>
          </div>
        </div>

        {/* Viagem em aberto → lançar chegada */}
        {tripAberta ? (
          <div style={{ background: "white", borderRadius: 16, padding: 20, boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: "#092239", marginBottom: 4 }}>📦 Viagem em andamento</p>
            <p style={{ fontSize: 12, color: "#9ca3af", marginBottom: 16 }}>
              Saída às {fmtTime(tripAberta.departure_time)} · {tripAberta.material_type} · {tripAberta.quantity} m³
            </p>
            <div style={{ marginBottom: 12, fontSize: 12, color: "#64748b" }}>
              <strong>Situação na saída:</strong> {tripAberta.departure_load_status || "-"}
            </div>
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#64748b", display: "block", marginBottom: 6 }}>
                SITUAÇÃO NA CHEGADA *
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                {(["CHEIO", "MEIA CARGA", "VAZIO"] as const).map(opt => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setArrivalLoadStatus(opt)}
                    style={{
                      flex: 1,
                      padding: "8px 4px",
                      borderRadius: 10,
                      border: `2px solid ${arrivalLoadStatus===opt ? "#16a34a" : "#e5e7eb"}`,
                      background: arrivalLoadStatus===opt ? "#ecfdf3" : "white",
                      color: arrivalLoadStatus===opt ? "#166534" : "#6b7280",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                      lineHeight: 1.3
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
            {erro && <p style={{ color: "#ef4444", fontSize: 12, marginBottom: 10 }}>{erro}</p>}
            <button onClick={lancarChegada} disabled={submitting}
              style={{ width: "100%", height: 50, borderRadius: 14, background: submitting ? "#9ca3af" : "#16a34a", color: "white", fontWeight: 800, fontSize: 15, border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              {submitting ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
              {submitting ? "Registrando..." : "Registrar Chegada"}
            </button>
            {geoStatus === "erro" && <p style={{ fontSize: 11, color: "#f97316", textAlign: "center", marginTop: 8 }}>⚠️ GPS indisponível — chegada será registrada sem localização</p>}
          </div>
        ) : (
          /* Sem viagem aberta → lançar saída */
          <div style={{ background: "white", borderRadius: 16, padding: 20, boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
            <p style={{ fontSize: 14, fontWeight: 800, color: "#092239", marginBottom: 16 }}>🚛 Lançar Saída</p>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#64748b", display: "block", marginBottom: 4 }}>MATERIAL *</label>
              <select style={{ ...inp, background: hasMaterialsAvailable ? "white" : "#f3f4f6" }} value={material} onChange={e => setMaterial(e.target.value)} disabled={!hasMaterialsAvailable}>
                <option value="">Selecione o material...</option>
                {materiais.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#64748b", display: "block", marginBottom: 4 }}>QUANTIDADE *</label>
              <div style={{ display: "flex", gap: 8 }}>
                {([
                  { v: "maxima" as const, label: `Carga Máxima${truck?.capacidade_m3 ? ` (${truck.capacidade_m3} m³)` : ""}` },
                  { v: "meia" as const, label: `Meia Carga${truck?.capacidade_m3 ? ` (${truck.capacidade_m3/2} m³)` : ""}` },
                  { v: "vazio" as const, label: "Vazio" },
                ]).map(opt => (
                  <button key={opt.v} type="button" onClick={() => setQuantidadeTipo(opt.v)}
                    style={{ flex: 1, padding: "8px 4px", borderRadius: 10, border: `2px solid ${quantidadeTipo===opt.v ? "#006C88" : "#e5e7eb"}`,
                      background: quantidadeTipo===opt.v ? "#E9F6F9" : "white", color: quantidadeTipo===opt.v ? "#006C88" : "#6b7280",
                      fontSize: 11, fontWeight: 700, cursor: "pointer", lineHeight: 1.3 }}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#64748b", display: "block", marginBottom: 4 }}>OGS DE ORIGEM</label>
              <select style={{ ...inp, background: "white" }} value={originOgs} onChange={e => setOriginOgs(e.target.value)}>
                <option value="">Selecione a OGS...</option>
                {ogsExpandido.map((o: any) => <option key={o.value + o.label} value={o.value}>{o.label}</option>)}
              </select>
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#64748b", display: "block", marginBottom: 4 }}>DESTINO *</label>
              <select style={{ ...inp, background: "white" }} value={destination} onChange={e => setDestination(e.target.value)}>
                <option value="Canteiro">Canteiro</option>
                <option value="Usina">Usina</option>
                <option value="Depósito">Depósito</option>
                <option value="Outro">Outro</option>
              </select>
            </div>

            {erro && <p style={{ color: "#ef4444", fontSize: 12, marginBottom: 10 }}>{erro}</p>}
            {geoStatus === "erro" && <p style={{ fontSize: 11, color: "#f97316", marginBottom: 10 }}>⚠️ GPS indisponível — saída será registrada sem localização</p>}

            {(gpsJustificationRequired || gpsIssueReason) && (
              <div style={{ marginBottom: 12, border: "1px solid #fcd34d", background: "#fffbeb", borderRadius: 10, padding: 10 }}>
                <p style={{ fontSize: 11, fontWeight: 700, color: "#92400e", marginBottom: 8 }}>
                  Justificativa obrigatória (GPS na saída indisponível)
                </p>
                <label style={{ fontSize: 11, fontWeight: 700, color: "#64748b", display: "block", marginBottom: 4 }}>MOTIVO *</label>
                <select
                  style={{ ...inp, background: "white", marginBottom: 8 }}
                  value={gpsIssueReason}
                  onChange={e => setGpsIssueReason(e.target.value as GpsReason)}
                >
                  <option value="">Selecione o motivo...</option>
                  {GPS_REASON_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>

                {gpsIssueReason === "OUTRO" && (
                  <>
                    <label style={{ fontSize: 11, fontWeight: 700, color: "#64748b", display: "block", marginBottom: 4 }}>OBSERVAÇÃO *</label>
                    <input
                      style={inp}
                      value={gpsIssueNotes}
                      onChange={e => setGpsIssueNotes(e.target.value)}
                      placeholder="Descreva o motivo"
                      maxLength={160}
                    />
                  </>
                )}
              </div>
            )}

            <button onClick={lancarSaida} disabled={submitting || !hasMaterialsAvailable}
              style={{ width: "100%", height: 50, borderRadius: 14, background: (submitting || !hasMaterialsAvailable) ? "#9ca3af" : "#006C88", color: "white", fontWeight: 800, fontSize: 15, border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              {submitting ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              {submitting ? "Registrando..." : "Lançar Saída"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
