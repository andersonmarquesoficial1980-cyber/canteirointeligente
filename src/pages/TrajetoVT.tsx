import { useState, useRef, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { loadGoogleMaps } from "@/lib/loadGoogleMaps";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft, Bus, MapPin, Clock, Route, Search, Loader2, DollarSign,
} from "lucide-react";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { useSmartBack } from "@/hooks/useSmartBack";

declare global {
  interface Window {
    google: any;
  }
}

interface Tarifa {
  id: string;
  tipo_transporte: string;
  valor_unitario: number;
  ativo: boolean;
}

interface TransitStep {
  mode: string;
  line: string;
  vehicle: string;
  departureStop: string;
  arrivalStop: string;
  numStops: number;
  duration: string;
  distance: string;
}

interface TransitResult {
  duration: string;
  distance: string;
  departureTime: string;
  arrivalTime: string;
  steps: TransitStep[];
  fareEstimate: number;
  fareSource: "google" | "tabela";
  temRodoviario: boolean; // true se tiver ônibus interestadual/intermunicipal longo
  fareRodoviario: number; // valor do trecho rodoviário (editavel pelo usuario)
  fareLocal: number; // valor dos trechos municipais/metrô
}

function PlacesAutocomplete({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (val: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<Array<{ place_id: string; description: string }>>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const serviceRef = useRef<any>(null);
  const sessionTokenRef = useRef<any>(null);
  const placesServiceRef = useRef<any>(null);

  useEffect(() => {
    const tryInit = () => {
      if (!window.google?.maps?.places) return false;
      try {
        serviceRef.current = new window.google.maps.places.AutocompleteService();
        sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
        const dummyDiv = document.createElement("div");
        placesServiceRef.current = new window.google.maps.places.PlacesService(dummyDiv);
        return true;
      } catch {
        return false;
      }
    };

    loadGoogleMaps()
      .then(() => {
        if (!tryInit()) {
          const interval = setInterval(() => {
            if (tryInit()) clearInterval(interval);
          }, 500);
          setTimeout(() => clearInterval(interval), 5000);
        }
      })
      .catch(() => {
        // Google Maps unavailable — manual input still works
      });
  }, []);

  const handleInputChange = (text: string) => {
    onChange(text);
    if (!serviceRef.current || text.trim().length < 3) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    serviceRef.current.getPlacePredictions(
      {
        input: text,
        componentRestrictions: { country: "br" },
        sessionToken: sessionTokenRef.current,
      },
      (predictions: any[] | null, status: string) => {
        if (status === "OK" && predictions) {
          setSuggestions(predictions.map((p) => ({ place_id: p.place_id, description: p.description })));
          setShowSuggestions(true);
        } else {
          setSuggestions([]);
          setShowSuggestions(false);
        }
      }
    );
  };

  const handleSelect = (placeId: string, description: string) => {
    onChange(description);
    setSuggestions([]);
    setShowSuggestions(false);
    // Refresh session token after selection
    if (window.google?.maps?.places) {
      sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
    }
  };

  // Close suggestions on click outside
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div className="space-y-1.5 relative" ref={containerRef}>
      <Label>{label}</Label>
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => handleInputChange(e.target.value)}
        onFocus={() => { if (suggestions.length > 0) setShowSuggestions(true); }}
        autoComplete="off"
        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:text-sm"
      />
      {showSuggestions && suggestions.length > 0 && (
        <ul className="absolute z-50 top-full left-0 right-0 mt-1 bg-popover border border-border rounded-md shadow-lg max-h-60 overflow-y-auto">
          {suggestions.map((s) => (
            <li
              key={s.place_id}
              className="px-3 py-2.5 text-sm cursor-pointer hover:bg-accent transition-colors"
              onMouseDown={() => handleSelect(s.place_id, s.description)}
            >
              {s.description}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function getModeLabel(mode: string): string {
  const map: Record<string, string> = {
    BUS: "🚌 Ônibus",
    SUBWAY: "🚇 Metrô",
    RAIL: "🚆 Trem / CPTM",
    HEAVY_RAIL: "🚆 Trem Metropolitano",
    TRAM: "🚊 VLT",
    WALKING: "🚶 A pé",
    INTERCITY_BUS: "🚌 Ônibus Intermunicipal",
    TROLLEYBUS: "🚌 Troléibus",
  };
  return map[mode] || mode;
}

// Linhas que fazem parte do sistema metroferroviário integrado de SP
// Metrô (1-5,15) + CPTM (7-13) + ViaMobilidade (8,9) — integração gratuita entre si
const METRO_FERROVIARIO_PREFIXES = [
  "linha 1", "linha 2", "linha 3", "linha 4", "linha 5", "linha 15",
  "linha 7", "linha 8", "linha 9", "linha 10", "linha 11", "linha 12", "linha 13",
  "l1-", "l2-", "l3-", "l4-", "l5-",
];

function isMetroFerroviario(step: TransitStep): boolean {
  if (step.mode === "SUBWAY") return true;
  // HEAVY_RAIL = Linhas 7-13 CPTM + ViaMobilidade (8, 9, 11) — sempre metroférroviario em SP
  if (step.mode === "HEAVY_RAIL") return true;
  if (step.mode !== "RAIL") return false;
  const lineName = (step.line || "").toLowerCase();
  return METRO_FERROVIARIO_PREFIXES.some(p => lineName.startsWith(p)) || lineName.includes("linha");
}

// Detecta ônibus rodoviario/interestadual pelo nome da linha ou distância
function isOnibusRodoviario(step: TransitStep): boolean {
  if (step.mode !== "BUS") return false;
  const line = (step.line || "").toLowerCase();
  const depart = (step.departureStop || "").toLowerCase();
  const arrive = (step.arrivalStop || "").toLowerCase();
  // Empresas rodoviarias comuns SP (nomes de empresa, NAO prefixos de linha de trem/metro)
  const empresas = ["guerino seiscento", "viacao prata", "expresso de prata", "cometa", "util ", "catarinense", "garcia ", "andorinha", "itapemirim", "reunidas", "são luiz"];
  if (empresas.some(e => line.includes(e))) return true;
  // Terminal rodoviário como origem/destino (cidade de origem/destino diferente indica interestadual)
  if ((depart.includes("rodoviário") && arrive.includes("rodoviário")) ||
      (depart.includes("rodoviario") && arrive.includes("rodoviario"))) return true;
  // Distâncias longas (>80km) indicam interestadual
  // Converte corretamente: "11,0 km" -> 11.0, "283 km" -> 283
  const distStr = (step.distance || "0").replace(",", ".").replace(/[^0-9.]/g, "");
  const distKm = parseFloat(String(distStr).replace(",", "."));
  if (step.distance?.includes("km") && distKm > 80) return true;
  return false;
}

function isBusConectadoMetro(step: TransitStep, steps: TransitStep[], idx: number): boolean {
  // Ônibus que parte de terminal de metrô/trem pode ter integração
  // Detectar pelo nome da parada de origem
  const origem = (step.departureStop || "").toLowerCase();
  const integracaoKeywords = ["terminal metrô", "terminal metro", "estação", "metro ", "metrô ", "cptm", "terminal"];
  return integracaoKeywords.some(k => origem.includes(k));
}

// Retorna label de custo para cada step individual (para exibir no itinerário)
function getFarePerStep(steps: TransitStep[], tarifas: Tarifa[]): Record<number, string> {
  const findTarifa = (keywords: string[]): number | null => {
    for (const t of tarifas) {
      const k = t.tipo_transporte.toLowerCase();
      if (keywords.some(kw => k.includes(kw.toLowerCase()))) return t.valor_unitario;
    }
    return null;
  };
  const tarifaMetroVT = findTarifa(["metrô sp - vale"]) ?? 5.92;
  const tarifaBarueri = findTarifa(["barueri", "osasco", "carapicuíba"]) ?? 6.10;
  const tarifaIntegracaoVT = findTarifa(["integração ônibus + metrô", "vale-transporte"]) ?? 11.32;
  const allStops = steps.flatMap(s => [s.departureStop, s.arrivalStop]).join(" ").toLowerCase();
  const tarifaOnibus = allStops.includes("guarulhos") ? (findTarifa(["guarulhos"]) ?? 6.20) : tarifaBarueri;

  const result: Record<number, string> = {};
  let temMetro = false;
  let primeiroOnibus = true;

  // Primeiro pass: detecta se tem metrô
  for (const s of steps) {
    if (isMetroFerroviario(s)) { temMetro = true; break; }
  }

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.mode === "WALKING") { result[i] = ""; continue; }
    if (isMetroFerroviario(s)) {
      if (temMetro && steps.some(st => st.mode === "BUS" && !isOnibusRodoviario(st))) {
        result[i] = "Integrado";
      } else {
        result[i] = `R$ ${tarifaMetroVT.toFixed(2).replace(".", ",")}`;
      }
      continue;
    }
    if (s.mode === "BUS" && !isOnibusRodoviario(s)) {
      if (temMetro && primeiroOnibus) {
        result[i] = `R$ ${tarifaIntegracaoVT.toFixed(2).replace(".", ",")} (c/ metrô)`;
        primeiroOnibus = false;
      } else {
        result[i] = `R$ ${tarifaOnibus.toFixed(2).replace(".", ",")}`;
        primeiroOnibus = false;
      }
      continue;
    }
    if (isOnibusRodoviario(s)) {
      result[i] = "Ver passagem";
      continue;
    }
    result[i] = "";
  }
  return result;
}

function estimateFareFromSteps(steps: TransitStep[], tarifas: Tarifa[]): number {
  // Monta mapa de tarifas do banco
  const findTarifa = (keywords: string[]): number | null => {
    for (const t of tarifas) {
      const k = t.tipo_transporte.toLowerCase();
      if (keywords.some(kw => k.includes(kw.toLowerCase()))) return t.valor_unitario;
    }
    return null;
  };

  // Tarifas base Jan/2026
  const tarifaMetroUnitario  = findTarifa(["metrô sp (unitário)"]) ?? 5.40;
  const tarifaMetroVT        = findTarifa(["metrô sp - vale"]) ?? 5.92;
  const tarifaOnibusSpComum  = findTarifa(["sptrans", "sp (sptrans)"]) ?? 5.30;
  const tarifaOnibusSpVT     = findTarifa(["sptrans", "vale-transporte"]) ?? 5.82;
  const tarifaBarueri        = findTarifa(["barueri", "osasco", "carapicuíba"]) ?? 6.10;
  const tarifaIntegracaoVT   = findTarifa(["integração ônibus + metrô", "vale-transporte"]) ?? 11.32;
  const tarifaIntegracaoComum= findTarifa(["integração ônibus + metrô", "comum"]) ?? 9.38;

  // Usar VT como padrão (empresa paga VT)
  const tarifaMetro  = tarifaMetroVT;
  const tarifaOnibus = tarifaBarueri; // padrão Fremix (região oeste)

  // Detecta município pelas paradas
  const allStops = steps.flatMap(s => [s.departureStop, s.arrivalStop]).join(" ").toLowerCase();
  const tarifaOnibusLocal = allStops.includes("guarulhos") ? (findTarifa(["guarulhos"]) ?? 6.20)
    : allStops.includes("são bernardo") || allStops.includes(" sbc") ? (findTarifa(["são bernardo"]) ?? 5.95)
    : allStops.includes("santo andré") ? (findTarifa(["santo andré", "vale-transporte"]) ?? 7.25)
    : tarifaOnibus;

  let qtdOnibus = 0;
  let jaCobrouMetro = false;
  let total = 0;

  for (const step of steps) {
    if (step.mode === "WALKING") continue;

    if (isMetroFerroviario(step)) {
      // Sistema metroferroviário — cobra só uma vez (integração gratuita Metrô/CPTM)
      if (!jaCobrouMetro) { jaCobrouMetro = true; }
      continue;
    }

    if (step.mode === "BUS") {
      qtdOnibus++;
    }
  }

  // Lógica de cobrança:
  // Ônibus + Metrô: o PRIMEIRO ônibus tem integração com metrô (tarifa especial)
  //                 demais ônibus são cobrados normalmente
  // Só metrô: tarifa unitária metrô
  // Só ônibus: cada um cobrado separadamente (sem integração entre ônibus)
  if (jaCobrouMetro && qtdOnibus > 0) {
    // Primeiro ônibus integrado com metrô
    total = tarifaIntegracaoVT;
    // Ônibus adicionais além do integrado
    if (qtdOnibus > 1) total += tarifaOnibusLocal * (qtdOnibus - 1);
  } else if (jaCobrouMetro) {
    total = tarifaMetro;
  } else {
    // Só ônibus — cobra cada um
    total = tarifaOnibusLocal * qtdOnibus;
  }

  return total;
}

export default function TrajetoVT() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/rh");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<TransitResult[]>([]);
  const [selectedRoute, setSelectedRoute] = useState(0);
  const [valoresRodoviario, setValoresRodoviario] = useState<Record<number, string>>({});
  const result = results[selectedRoute] ?? null;
  const valorRodoviarioEditado = parseFloat((valoresRodoviario[selectedRoute] || "0").replace(",", ".")) || 0;
  const fareTotal = result ? (result.fareLocal + valorRodoviarioEditado) : 0;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tarifas, setTarifas] = useState<Tarifa[]>([]);
  const calculatingRef = useRef(false);

  useEffect(() => {
    supabase
      .from("vt_tarifas")
      .select("*")
      .eq("ativo", true)
      .order("tipo_transporte")
      .then(({ data }) => {
        if (data) setTarifas(data as any as Tarifa[]);
      });
  }, []);

  const handleCalculate = () => {
    if (!origin.trim() || !destination.trim()) return;
    // Prevent double-fire
    if (calculatingRef.current) return;
    calculatingRef.current = true;

    if (!window.google?.maps?.DirectionsService) {
      setErrorMsg("Google Maps não carregou. Recarregue a página ou insira os valores manualmente.");
      calculatingRef.current = false;
      return;
    }

    setLoading(true);
    setResults([]);
    setSelectedRoute(0);
    setErrorMsg(null);

    try {
      const service = new window.google.maps.DirectionsService();
      service.route(
        {
          origin,
          destination,
          travelMode: window.google.maps.TravelMode.TRANSIT,
          provideRouteAlternatives: true, // pede até 3 rotas alternativas
          transitOptions: {
            modes: [
              window.google.maps.TransitMode.BUS,
              window.google.maps.TransitMode.RAIL,
              window.google.maps.TransitMode.SUBWAY,
              window.google.maps.TransitMode.TRAM,
            ],
          },
        },
        (response: any, status: string) => {
          setLoading(false);
          calculatingRef.current = false;

          if (status !== "OK" || !response?.routes?.length) {
            setErrorMsg("Rota de transporte público não encontrada. Insira os valores manualmente.");
            return;
          }

          // Processa todas as rotas retornadas
          const allResults: TransitResult[] = [];

          for (let ri = 0; ri < response.routes.length; ri++) {
            const route = response.routes[ri];
            const leg = route.legs[0];
            if (!leg) continue;

            const steps: TransitStep[] = [];
            for (const step of leg.steps) {
              if (step.travel_mode === "TRANSIT") {
                const transit = step.transit;
                steps.push({
                  mode: transit.line.vehicle.type,
                  line: transit.line.short_name || transit.line.name || "",
                  vehicle: transit.line.vehicle.name || "",
                  departureStop: transit.departure_stop.name,
                  arrivalStop: transit.arrival_stop.name,
                  numStops: transit.num_stops || 0,
                  duration: step.duration.text,
                  distance: step.distance.text,
                });
              } else {
                steps.push({
                  mode: "WALKING",
                  line: "",
                  vehicle: "A pé",
                  departureStop: "",
                  arrivalStop: "",
                  numStops: 0,
                  duration: step.duration.text,
                  distance: step.distance.text,
                });
              }
            }

            // Detecta se tem ônibus rodoviário na rota
            const stepsRodoviario = steps.filter(s => isOnibusRodoviario(s));
            const stepsLocais = steps.filter(s => !isOnibusRodoviario(s));
            const temRodoviario = stepsRodoviario.length > 0;

            // Calcula trecho local (municipal + metrô)
            let fareLocal = estimateFareFromSteps(stepsLocais, tarifas);
            let fareSource: "google" | "tabela" = "tabela";

            // Se só metrô/municipal (sem rodoviario), tenta usar Google
            if (!temRodoviario) {
              const qtdOnibusNaRota = steps.filter(s => s.mode === "BUS").length;
              const googleFare = route.fare;
              if (googleFare && googleFare.value > 0 && qtdOnibusNaRota <= 1) {
                fareLocal = googleFare.value;
                fareSource = "google";
              }
            }

            allResults.push({
              duration: leg.duration.text,
              distance: leg.distance.text,
              departureTime: leg.departure_time?.text || "",
              arrivalTime: leg.arrival_time?.text || "",
              steps,
              fareEstimate: fareLocal, // total inicial sem rodoviário
              fareSource,
              temRodoviario,
              fareRodoviario: 0, // usuário preenche manualmente
              fareLocal,
            });
          }

          setResults(allResults);
          setSelectedRoute(0);
        }
      );
    } catch (err) {
      setLoading(false);
      calculatingRef.current = false;
      setErrorMsg("Erro ao acessar o Google Maps. Verifique se a API está ativada.");
    }
  };

  const custoMensal = fareTotal * 2 * 22;

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 bg-header-gradient text-primary-foreground px-4 py-3 flex items-center gap-3 shadow-md">
        <button onClick={goBack} className="p-1.5 rounded-lg hover:bg-white/10 transition">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <LogoHomeButton className="h-7 object-contain" />
        <div className="flex-1">
          <h1 className="font-display font-bold text-base leading-tight">Trajeto e VT</h1>
          <p className="text-[10px] text-primary-foreground/70">Transporte Público de Funcionários</p>
        </div>
      </header>

      <div className="max-w-lg mx-auto px-4 py-5 space-y-4">
        {/* Address inputs */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Route className="h-4 w-4 text-primary" /> Calcular Trajeto
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <PlacesAutocomplete
              label="Residência do Funcionário (Origem)"
              placeholder="Digite o endereço de casa..."
              value={origin}
              onChange={setOrigin}
            />
            <PlacesAutocomplete
              label="Frente de Obra / Aeroporto (Destino)"
              placeholder="Digite o local de trabalho..."
              value={destination}
              onChange={setDestination}
            />
            <Button
              onClick={handleCalculate}
              disabled={loading || !origin.trim() || !destination.trim()}
              className="w-full h-12 text-base font-bold"
            >
              {loading ? (
                <Loader2 className="animate-spin mr-2 h-5 w-5" />
              ) : (
                <Bus className="mr-2 h-5 w-5" />
              )}
              Calcular Trajeto
            </Button>
            {errorMsg && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {errorMsg}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Seletor de rotas alternativas */}
        {results.length > 1 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-operational-neutral">
              {results.length} rotas encontradas
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {results.map((r, i) => (
                <button
                  key={i}
                  onClick={() => setSelectedRoute(i)}
                  className={`shrink-0 flex flex-col items-start px-3 py-2 rounded-xl border text-left transition-colors ${
                    selectedRoute === i
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card border-border hover:border-primary/50"
                  }`}
                >
                  <span className="text-xs font-bold">Opção {i + 1}</span>
                  <span className="text-[11px] opacity-80">{r.duration} · {r.distance}</span>
                  <span className="text-[11px] font-semibold">
                    R$ {r.fareEstimate.toFixed(2).replace(".", ",")}/trecho
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Result */}
        {result && (
          <>
            {/* Summary */}
            <Card className="border-primary/30">
              <CardContent className="p-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="text-xs text-muted-foreground">Tempo estimado</p>
                      <p className="font-bold text-sm">{result.duration}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="text-xs text-muted-foreground">Distância</p>
                      <p className="font-bold text-sm">{result.distance}</p>
                    </div>
                  </div>
                </div>

                {(result.departureTime || result.arrivalTime) && (
                  <div className="text-xs text-muted-foreground border-t pt-2">
                    {result.departureTime && <span>Saída: {result.departureTime}</span>}
                    {result.departureTime && result.arrivalTime && <span> → </span>}
                    {result.arrivalTime && <span>Chegada: {result.arrivalTime}</span>}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Itinerary */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Itinerário</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(() => {
                  const farePerStep = getFarePerStep(result.steps, tarifas);
                  return result.steps.map((step, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-3 p-3 rounded-lg ${
                        step.mode === "WALKING" ? "bg-muted/30" : "bg-primary/5 border border-primary/10"
                      }`}
                    >
                      <div className="shrink-0 mt-0.5">
                        <Badge
                          variant={step.mode === "WALKING" ? "outline" : "default"}
                          className={step.mode !== "WALKING" ? "bg-primary text-primary-foreground" : ""}
                        >
                          {step.line || getModeLabel(step.mode)}
                        </Badge>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium">{getModeLabel(step.mode)}</p>
                          {farePerStep[idx] && (
                            <span className={`text-xs font-bold shrink-0 px-1.5 py-0.5 rounded ${
                              farePerStep[idx] === "Ver passagem" 
                                ? "bg-orange-100 text-orange-700"
                                : farePerStep[idx] === "Integrado"
                                  ? "bg-green-100 text-green-700"
                                  : "bg-operational/10 text-operational"
                            }`}>
                              {farePerStep[idx]}
                            </span>
                          )}
                        </div>
                        {step.mode !== "WALKING" && (
                          <p className="text-xs text-muted-foreground">
                            {step.departureStop} → {step.arrivalStop}
                            {step.numStops > 0 && ` (${step.numStops} paradas)`}
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground">{step.duration} · {step.distance}</p>
                      </div>
                    </div>
                  ));
                })()}
              </CardContent>
            </Card>

            {/* Fare */}
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center gap-2 mb-1">
                  <DollarSign className="h-5 w-5 text-primary" />
                  <p className="font-bold text-sm">Estimativa de Custo</p>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="flex items-center gap-1">
                    Passagem (1 trecho)
                    <Badge variant="outline" className="text-[9px] px-1 py-0 h-auto font-normal">
                      {result.fareSource === "google" ? "Valor real via Google" : "Estimado via Tabela"}
                    </Badge>
                  </span>
                  <span className="text-operational-value font-medium">R$ {result.fareLocal.toFixed(2).replace(".", ",")}</span>
                </div>

                {/* Campo de ônibus rodoviário */}
                {result.temRodoviario && (
                  <div className="rounded-lg border border-orange-300 bg-orange-50 p-3 space-y-2">
                    <p className="text-xs font-semibold text-orange-800 flex items-center gap-1">
                      ⚠️ Rota inclui ônibus rodoviário/interestadual
                    </p>
                    <p className="text-xs text-orange-700">O valor varia por empresa e data. Informe o valor real da passagem:</p>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">R$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0,00"
                        value={valoresRodoviario[selectedRoute] || ""}
                        onChange={e => setValoresRodoviario(prev => ({ ...prev, [selectedRoute]: e.target.value }))}
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                      />
                    </div>
                    <p className="text-[10px] text-orange-600">Ex: Bauru → São Paulo (Expresso de Prata): R$ 156,60</p>
                  </div>
                )}

                {result.temRodoviario && valorRodoviarioEditado > 0 && (
                  <div className="flex justify-between text-sm">
                    <span>Ônibus rodoviário:</span>
                    <span className="text-operational-value font-medium">R$ {valorRodoviarioEditado.toFixed(2).replace(".", ",")}</span>
                  </div>
                )}

                <div className="flex justify-between text-sm">
                  <span>Custo diário (ida + volta):</span>
                  <span className="text-operational-value font-medium">R$ {(fareTotal * 2).toFixed(2).replace(".", ",")}</span>
                </div>
                <div className="flex justify-between text-base font-bold border-t pt-2">
                  <span>Custo mensal (22 dias):</span>
                  <span className="text-operational">R$ {custoMensal.toFixed(2).replace(".", ",")}</span>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">
                  {result.fareSource === "google"
                    ? "* Valor real obtido via Google Maps."
                    : "* Valor estimado com base na tabela de tarifas fixas cadastrada no sistema."}
                </p>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
