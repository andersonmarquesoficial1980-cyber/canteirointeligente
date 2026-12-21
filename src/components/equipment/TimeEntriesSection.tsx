import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2, Clock, Warehouse } from "lucide-react";
import { buildEquipmentTypeOptionsFromEquipments, listEquipmentFleetsByCategory } from "@/lib/equipmentTypeCatalog";

const BASE_PATIO_VALUE = "BASE / PÁTIO CENTRAL";
const RETURN_REASONS = ["Manutenção / Oficina", "Término de Obra / Desmobilização"] as const;

const ACTIVITIES = [
  "Check e Preparação",
  "Trabalhando",
  "Refeições",
  "À Disposição",
  "Manutenção",
  "Transporte",
] as const;

const OGS_RODOVIA_KM_REQUIRED = "2539";

function extractOgsNumber(raw: string | undefined): string {
  const normalized = (raw || "").trim();
  if (!normalized) return "";
  if (normalized.toUpperCase().includes("BASE")) return "BASE";
  if (normalized.includes("|")) return normalized.split("|")[0]?.trim() || "";
  if (normalized.includes(" — ")) return normalized.split(" — ")[0]?.trim() || "";
  return normalized;
}

function shouldShowRodoviaKm(raw: string | undefined): boolean {
  return extractOgsNumber(raw) === OGS_RODOVIA_KM_REQUIRED;
}

export interface TimeEntry {
   id: string;
   startTime: string;
   endTime: string;
   activity: string;
   isParada: boolean;
   maintenanceDetails?: string;
   origin?: string;
   originCustom?: string;
   originAddress?: string;
   originKm?: string;
   destination?: string;
   destinationCustom?: string;
   destinationAddress?: string;
   destinationKm?: string;
   transportObs?: string;
   transportOgs?: string;
   transportPassengers?: string;
   transportEquip1?: string;
   transportEquip1Custom?: string;
   transportEquip2?: string;
   transportEquip2Custom?: string;
   transportEquip3?: string;
   transportEquip3Custom?: string;
   transportInternalDetails?: string;
   returnReason?: string;
   returnDetails?: string;
   transportVazio?: boolean;
}

const PRODUCTION_EQUIPMENT_TYPES = ["fresadora", "bobcat", "retroescavadeira", "rolo", "vibroacabadora", "usina"];

interface Props {
  entries: TimeEntry[];
  onChange: (entries: TimeEntry[]) => void;
  turno: "diurno" | "noturno";
  showTransportOgs?: boolean;
  showTransportPassengers?: boolean;
  ogsData?: any[];
  isCarreta?: boolean;
  allFleets?: any[];
  equipmentType?: string;
}

function parseAddresses(raw: string | null | undefined): string[] {
  return String(raw || "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildOgsNumberOptions(ogsData: any[]): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  const seen = new Set<string>();

  ogsData.forEach((o: any) => {
    if (!o.ogs_number) return;
    const num = String(o.ogs_number || "").trim();
    const numUpper = num.toUpperCase();
    if (!num || numUpper.includes("BASE") || numUpper.includes("OSASCO")) return;
    if (seen.has(num)) return;
    seen.add(num);

    const cliente = String(o.client_name || "").trim();
    options.push({
      value: num,
      label: cliente ? `${num} — ${cliente}` : num,
    });
  });

  return options;
}

function buildOgsAddressesByNumber(ogsData: any[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  ogsData.forEach((o: any) => {
    const num = String(o?.ogs_number || "").trim();
    if (!num) return;
    const addresses = parseAddresses(o?.location_address);
    if (!map[num]) map[num] = [];
    addresses.forEach((addr) => {
      if (!map[num].includes(addr)) map[num].push(addr);
    });
  });
  return map;
}

export function createDefaultTimeEntry(turno: "diurno" | "noturno"): TimeEntry {
  return {
    id: crypto.randomUUID(),
    startTime: turno === "diurno" ? "07:00" : "20:30",
    endTime: "",
    activity: "",
    isParada: false,
    maintenanceDetails: "",
    origin: "",
    originAddress: "",
    originKm: "",
    destination: "",
    destinationAddress: "",
    destinationKm: "",
    transportObs: "",
    transportOgs: "",
    transportPassengers: "",
    transportEquip1: "",
    transportEquip1Custom: "",
    transportEquip2: "",
    transportEquip2Custom: "",
    transportEquip3: "",
    transportEquip3Custom: "",
    transportInternalDetails: "",
    returnReason: "",
    returnDetails: "",
  };
}

export default function TimeEntriesSection({ entries, onChange, turno, showTransportOgs, showTransportPassengers, ogsData = [], isCarreta = false, allFleets = [], equipmentType = "" }: Props) {
  const showReturnReason = PRODUCTION_EQUIPMENT_TYPES.some(t => equipmentType.toLowerCase().includes(t));
  const fleetOptions = useMemo(() => {
    return allFleets
      .map((f: any) => ({
        frota: f.fleet_number || f.frota,
        nome: f.nome || f.equipment_type || "",
        tipo: f.tipo || f.equipment_type || "",
        categoria_rdo: f.categoria_rdo || null,
      }))
      .filter((f) => f.frota)
      .sort((a, b) => a.frota.localeCompare(b.frota));
  }, [allFleets]);
  const equipmentTypeOptions = useMemo(
    () => buildEquipmentTypeOptionsFromEquipments(fleetOptions as any[]).filter((opt) => opt.value !== "OUTROS"),
    [fleetOptions]
  );

  /* Per-equipment-slot cascade state: track selected type for each of 3 slots */
  const [equipTypeSlots, setEquipTypeSlots] = useState<Record<string, string>>({});

  const getFilteredFleets = (slotKey: string) => {
    const selectedType = equipTypeSlots[slotKey];
    if (!selectedType) return [];
    return listEquipmentFleetsByCategory(fleetOptions as any[], selectedType);
  };
  const ogsNumberOptions = useMemo(() => buildOgsNumberOptions(ogsData), [ogsData]);
  const ogsAddressesByNumber = useMemo(() => buildOgsAddressesByNumber(ogsData), [ogsData]);
  const addEntry = () => {
    const lastEnd = entries.length > 0 ? entries[entries.length - 1].endTime : "";
    onChange([
      ...entries,
      {
        ...createDefaultTimeEntry(turno),
        id: crypto.randomUUID(),
        startTime: lastEnd || (turno === "diurno" ? "07:00" : "20:30"),
      },
    ]);
  };

  const updateEntry = (index: number, field: keyof TimeEntry, value: any, extraFields?: Partial<TimeEntry>) => {
    const updated = entries.map((e, i) => {
      if (i !== index) return e;
      const newEntry = { ...e, [field]: value, ...extraFields };
      if (field === "activity") {
        const paradaActivities = ["Refeições", "À Disposição", "Manutenção"];
        newEntry.isParada = paradaActivities.includes(value);
        if (value !== "Manutenção") newEntry.maintenanceDetails = "";
        if (value !== "Transporte") {
          newEntry.origin = "";
          newEntry.originAddress = "";
          newEntry.originKm = "";
          newEntry.destination = "";
          newEntry.destinationAddress = "";
          newEntry.destinationKm = "";
          newEntry.transportObs = "";
          newEntry.transportOgs = "";
          newEntry.transportPassengers = "";
          newEntry.transportEquip1 = "";
          newEntry.transportEquip1Custom = "";
          newEntry.transportEquip2 = "";
          newEntry.transportEquip2Custom = "";
          newEntry.transportEquip3 = "";
          newEntry.transportEquip3Custom = "";
          newEntry.returnReason = "";
          newEntry.returnDetails = "";
        }
      }
      return newEntry;
    });
    if (field === "endTime" && value && index < updated.length - 1) {
      updated[index + 1] = { ...updated[index + 1], startTime: value };
    }
    onChange(updated);
  };

  const removeEntry = (index: number) => onChange(entries.filter((_, i) => i !== index));

  const totalHoras = entries.reduce((acc, e) => {
    if (!e.startTime || !e.endTime) return acc;
    const [sh, sm] = e.startTime.split(":").map(Number);
    const [eh, em] = e.endTime.split(":").map(Number);
    let diff = (eh * 60 + em) - (sh * 60 + sm);
    if (diff < 0) diff += 24 * 60;
    return acc + diff / 60;
  }, 0);

  const totalParada = entries
    .filter((e) => e.isParada)
    .reduce((acc, e) => {
      if (!e.startTime || !e.endTime) return acc;
      const [sh, sm] = e.startTime.split(":").map(Number);
      const [eh, em] = e.endTime.split(":").map(Number);
      let diff = (eh * 60 + em) - (sh * 60 + sm);
      if (diff < 0) diff += 24 * 60;
      return acc + diff / 60;
    }, 0);

  // Unique OGS for transport selector
  const uniqueOgs = ogsData.reduce((acc: any[], o: any) => {
    if (o.ogs_number && !acc.find((x: any) => x.ogs_number === o.ogs_number)) acc.push(o);
    return acc;
  }, []);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <h3 className="text-sm font-bold text-foreground uppercase tracking-wide flex items-center gap-2">
          <Clock className="w-4 h-4 text-primary" />
          Apontamento de Horas
        </h3>
        <div className="flex gap-3 text-xs text-muted-foreground">
          <span>Total: <strong className="text-operational-value">{totalHoras.toFixed(1)}h</strong></span>
          {totalParada > 0 && (
            <span>Parada: <strong className="text-destructive">{totalParada.toFixed(1)}h</strong></span>
          )}
        </div>
      </div>

      {entries.map((entry, idx) => (
        <div
          key={entry.id}
          className={`border rounded-lg p-3 space-y-2 ${entry.isParada ? "border-destructive/30 bg-destructive/5" : "border-border"}`}
        >
          {/* Linha 1: Início + Fim + Remover */}
          <div className="grid grid-cols-[1fr_1fr_36px] gap-2 items-end">
            <div className="space-y-1">
              <span className="text-[10px] font-extrabold text-[hsl(220,60%,30%)] uppercase">Início</span>
              <Input
                type="time"
                value={entry.startTime}
                onChange={(e) => updateEntry(idx, "startTime", e.target.value)}
                className="bg-secondary border-border text-xs h-9"
              />
            </div>
            <div className="space-y-1">
              <span className="text-[10px] font-extrabold text-[hsl(220,60%,30%)] uppercase">Fim</span>
              <Input
                type="time"
                value={entry.endTime}
                onChange={(e) => updateEntry(idx, "endTime", e.target.value)}
                className="bg-secondary border-border text-xs h-9"
              />
            </div>
            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" onClick={() => removeEntry(idx)}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
          {/* Linha 2: Atividade full-width */}
          <div className="space-y-1">
            <span className="text-[10px] font-extrabold text-[hsl(220,60%,30%)] uppercase">Atividade</span>
            <Select value={entry.activity} onValueChange={(v) => updateEntry(idx, "activity", v)}>
              <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                <SelectValue placeholder="Selecione..." />
              </SelectTrigger>
              <SelectContent>
                {ACTIVITIES.map((a) => (
                  <SelectItem key={a} value={a}>{a}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Maintenance details field */}
          {entry.activity === "Manutenção" && (
            <div className="space-y-1">
              <span className="text-[10px] font-semibold text-accent uppercase">Relato da Manutenção</span>
              <Textarea
                value={entry.maintenanceDetails || ""}
                onChange={(e) => updateEntry(idx, "maintenanceDetails", e.target.value)}
                placeholder="Descreva brevemente o serviço de manutenção..."
                className="bg-secondary border-border text-xs min-h-[60px]"
              />
            </div>
          )}

          {/* Transport fields */}
          {entry.activity === "Transporte" && (
            <div className="space-y-2 border-t border-border pt-2">
              <div className="grid grid-cols-2 gap-2">
                {/* ORIGEM */}
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold text-accent uppercase">Origem</span>
                  {entry.origin === "__OUTROS__" ? (
                    <div className="flex gap-1">
                      <Input
                        value={entry.originCustom || ""}
                        onChange={e => updateEntry(idx, "originCustom", e.target.value)}
                        placeholder="Digite a origem..."
                        className="bg-secondary border-border h-9 text-xs flex-1"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => updateEntry(idx, "origin", "", { originCustom: "", originAddress: "", originKm: "" })}
                        className="text-muted-foreground hover:text-foreground px-1.5"
                        title="Limpar"
                      >✕</button>
                    </div>
                  ) : (
                    <Select value={entry.origin || ""} onValueChange={(v) => {
                      const addresses = ogsAddressesByNumber[v] || [];
                      updateEntry(idx, "origin", v, {
                        originCustom: "",
                        originAddress: addresses.length === 1 ? addresses[0] : "",
                        originKm: shouldShowRodoviaKm(v) ? (entry.originKm || "") : "",
                      });
                    }}>
                      <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                        <SelectValue placeholder="Selecione..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-[300px]">
                        <SelectItem value={BASE_PATIO_VALUE} className="text-xs font-semibold">
                          <span className="flex items-center gap-1.5">
                            <Warehouse className="w-3 h-3 text-primary" />
                            {BASE_PATIO_VALUE}
                          </span>
                        </SelectItem>
                        {ogsNumberOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} className="text-xs">{opt.label}</SelectItem>
                        ))}
                        <SelectItem value="__OUTROS__" className="text-xs font-semibold text-primary">✏️ Outros (digitar)</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {entry.origin && entry.origin !== BASE_PATIO_VALUE && entry.origin !== "__OUTROS__" && (ogsAddressesByNumber[entry.origin] || []).length > 1 && (
                  <div className="space-y-1 col-span-2">
                    <span className="text-[10px] font-semibold text-accent uppercase">Rodovia/Endereço da Origem *</span>
                    <Select
                      value={entry.originAddress || ""}
                      onValueChange={(v) => updateEntry(idx, "originAddress", v)}
                    >
                      <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                        <SelectValue placeholder="Selecione a rodovia/endereço..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-[300px]">
                        {(ogsAddressesByNumber[entry.origin] || []).map((addr) => (
                          <SelectItem key={`${entry.origin}-${addr}`} value={addr} className="text-xs">{addr}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {shouldShowRodoviaKm(entry.origin) && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">KM Origem *</span>
                    <Input
                      value={entry.originKm || ""}
                      onChange={(e) => updateEntry(idx, "originKm", e.target.value)}
                      placeholder="KM-100"
                      className="bg-secondary border-border h-9 text-xs"
                    />
                  </div>
                )}

                {/* DESTINO */}
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold text-accent uppercase">Destino</span>
                  {entry.destination === "__OUTROS__" ? (
                    <div className="flex gap-1">
                      <Input
                        value={entry.destinationCustom || ""}
                        onChange={e => updateEntry(idx, "destinationCustom", e.target.value)}
                        placeholder="Digite o destino..."
                        className="bg-secondary border-border h-9 text-xs flex-1"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => updateEntry(idx, "destination", "", { destinationCustom: "", destinationAddress: "", destinationKm: "" })}
                        className="text-muted-foreground hover:text-foreground px-1.5"
                        title="Limpar"
                      >✕</button>
                    </div>
                  ) : (
                    <Select value={entry.destination || ""} onValueChange={(v) => {
                      const addresses = ogsAddressesByNumber[v] || [];
                      const extra: Partial<TimeEntry> = v !== BASE_PATIO_VALUE
                        ? {
                            returnReason: "",
                            returnDetails: "",
                            destinationCustom: "",
                            destinationAddress: addresses.length === 1 ? addresses[0] : "",
                            destinationKm: shouldShowRodoviaKm(v) ? (entry.destinationKm || "") : "",
                          }
                        : { destinationCustom: "", destinationAddress: "", destinationKm: "" };
                      updateEntry(idx, "destination", v, extra);
                    }}>
                      <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                        <SelectValue placeholder="Selecione..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-[300px]">
                        <SelectItem value={BASE_PATIO_VALUE} className="text-xs font-semibold">
                          <span className="flex items-center gap-1.5">
                            <Warehouse className="w-3 h-3 text-primary" />
                            {BASE_PATIO_VALUE}
                          </span>
                        </SelectItem>
                        {ogsNumberOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} className="text-xs">{opt.label}</SelectItem>
                        ))}
                        <SelectItem value="__OUTROS__" className="text-xs font-semibold text-primary">✏️ Outros (digitar)</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {entry.destination && entry.destination !== BASE_PATIO_VALUE && entry.destination !== "__OUTROS__" && (ogsAddressesByNumber[entry.destination] || []).length > 1 && (
                  <div className="space-y-1 col-span-2">
                    <span className="text-[10px] font-semibold text-accent uppercase">Rodovia/Endereço do Destino *</span>
                    <Select
                      value={entry.destinationAddress || ""}
                      onValueChange={(v) => updateEntry(idx, "destinationAddress", v)}
                    >
                      <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                        <SelectValue placeholder="Selecione a rodovia/endereço..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-[300px]">
                        {(ogsAddressesByNumber[entry.destination] || []).map((addr) => (
                          <SelectItem key={`${entry.destination}-${addr}`} value={addr} className="text-xs">{addr}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {shouldShowRodoviaKm(entry.destination) && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">KM Destino *</span>
                    <Input
                      value={entry.destinationKm || ""}
                      onChange={(e) => updateEntry(idx, "destinationKm", e.target.value)}
                      placeholder="KM-125"
                      className="bg-secondary border-border h-9 text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Return reason when destination is BASE */}
              {entry.destination === BASE_PATIO_VALUE && showReturnReason && (
                <div className="space-y-2 bg-primary/5 border border-primary/20 rounded-lg p-3">
                  <div className="flex items-center gap-2">
                    <Warehouse className="w-4 h-4 text-primary" />
                    <span className="text-[10px] font-extrabold text-foreground uppercase tracking-wide">
                      Finalidade do Retorno *
                    </span>
                  </div>
                  <Select value={entry.returnReason || ""} onValueChange={(v) => {
                    const extra: Partial<TimeEntry> = v !== "Manutenção / Oficina" ? { returnDetails: "" } : {};
                    updateEntry(idx, "returnReason", v, extra);
                  }}>
                    <SelectTrigger className="bg-background border-border h-9 text-xs">
                      <SelectValue placeholder="Selecione o motivo..." />
                    </SelectTrigger>
                    <SelectContent>
                      {RETURN_REASONS.map((r) => (
                        <SelectItem key={r} value={r} className="text-xs">{r}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {entry.returnReason === "Manutenção / Oficina" && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Detalhes da Manutenção</span>
                      <Textarea
                        value={entry.returnDetails || ""}
                        onChange={(e) => updateEntry(idx, "returnDetails", e.target.value)}
                        placeholder="Ex: Troca de mangueira hidráulica"
                        className="bg-background border-border text-xs min-h-[50px]"
                      />
                    </div>
                  )}
                </div>
              )}
              {showTransportOgs && (
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold text-accent uppercase">OGS de Destino</span>
                  <Select value={entry.transportOgs || ""} onValueChange={(v) => updateEntry(idx, "transportOgs", v)}>
                    <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                      <SelectValue placeholder="Selecione OGS..." />
                    </SelectTrigger>
                    <SelectContent>
                      {uniqueOgs.map((o: any) => (
                        <SelectItem key={o.id} value={o.ogs_number}>{o.ogs_number} — {o.client_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {showTransportPassengers && (
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold text-accent uppercase">Qtd. Passageiros</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={entry.transportPassengers || ""}
                    onChange={(e) => updateEntry(idx, "transportPassengers", e.target.value)}
                    placeholder="0"
                    className="bg-secondary border-border text-xs h-9 w-24"
                  />
                </div>
              )}

              {/* Carreta: VAZIO toggle + 3 equipment fields with cascade Type→Fleet */}
               {isCarreta ? (
                 <>
                   <div className="flex items-center gap-2 py-1">
                     <input
                       type="checkbox"
                       id={`vazio-${entry.id}`}
                       checked={!!entry.transportVazio}
                       onChange={(e) => updateEntry(idx, "transportVazio", e.target.checked, {
                         transportEquip1: "", transportEquip2: "", transportEquip3: "",
                         transportEquip1Custom: "", transportEquip2Custom: "", transportEquip3Custom: "",
                       })}
                       className="h-4 w-4 rounded border-border text-primary accent-primary"
                     />
                     <label htmlFor={`vazio-${entry.id}`} className="text-xs font-semibold text-muted-foreground uppercase tracking-wide cursor-pointer">
                       VAZIO (sem equipamento)
                     </label>
                   </div>

                   {!entry.transportVazio && (
                   <div className="space-y-3">
                     {([
                       { field: "transportEquip1" as keyof TimeEntry, label: "Equipamento 01", slotKey: `${entry.id}-1` },
                       { field: "transportEquip2" as keyof TimeEntry, label: "Equipamento 02", slotKey: `${entry.id}-2` },
                       { field: "transportEquip3" as keyof TimeEntry, label: "Equipamento 03", slotKey: `${entry.id}-3` },
                     ]).map(({ field, label, slotKey }) => {
                       const filtered = getFilteredFleets(slotKey);
                       return (
                         <div key={field} className="space-y-1">
                           <span className="text-[10px] font-semibold text-accent uppercase">{label}</span>
                           <div className="grid grid-cols-[1fr_1fr] gap-2">
                             <Select
                               value={equipTypeSlots[slotKey] || ""}
                               onValueChange={(v) => {
                                 setEquipTypeSlots((prev) => ({ ...prev, [slotKey]: v }));
                                 updateEntry(idx, field, "");
                               }}
                             >
                               <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                                 <SelectValue placeholder="Tipo..." />
                               </SelectTrigger>
                               <SelectContent>
                                 {equipmentTypeOptions.map((opt) => (
                                   <SelectItem key={opt.value} value={opt.value} className="text-xs">{opt.label}</SelectItem>
                                 ))}
                               </SelectContent>
                             </Select>
                             <Select
                               value={(entry[field] as string) || ""}
                               onValueChange={(v) => updateEntry(idx, field, v)}
                               disabled={!equipTypeSlots[slotKey]}
                             >
                               <SelectTrigger className={`bg-secondary border-border h-9 text-xs ${!equipTypeSlots[slotKey] ? "opacity-50" : ""}`}>
                                 <SelectValue placeholder={equipTypeSlots[slotKey] ? "Frota..." : "Tipo primeiro"} />
                               </SelectTrigger>
                               <SelectContent className="max-h-[300px]">
                                 {filtered.map((f) => (
                                   <SelectItem key={f.frota} value={f.frota} className="text-xs">
                                     {f.frota} — {f.nome}
                                   </SelectItem>
                                 ))}
                               </SelectContent>
                             </Select>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                   )}
                  {entry.origin && entry.destination && entry.origin === entry.destination && (
                    <div className="space-y-1 mt-2">
                      <span className="text-[10px] font-extrabold text-foreground uppercase tracking-wide">
                        Detalhes do Trecho (Mudança Interna) *
                      </span>
                      <Textarea
                        value={entry.transportInternalDetails || ""}
                        onChange={(e) => updateEntry(idx, "transportInternalDetails", e.target.value)}
                        placeholder="Ex: Mudança do KM 12 para o KM 45"
                        className="bg-secondary/50 border-border text-xs min-h-[60px] rounded-lg"
                        required
                      />
                    </div>
                  )}
                </>
              ) : (
                // Hide transport observations for Comboio — only show for other equipment types
                equipmentType.toLowerCase() !== "comboio" ? (
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">Observações do Transporte</span>
                    <Textarea
                      value={entry.transportObs || ""}
                      onChange={(e) => updateEntry(idx, "transportObs", e.target.value)}
                      placeholder="Detalhes do transporte..."
                      className="bg-secondary border-border text-xs min-h-[50px]"
                    />
                  </div>
                ) : null
              )}
            </div>
          )}
        </div>
      ))}

      <Button type="button" variant="outline" size="sm" className="w-full gap-1.5 text-xs border-dashed" onClick={addEntry}>
        <Plus className="w-3.5 h-3.5" /> Adicionar atividade
      </Button>
    </div>
  );
}
