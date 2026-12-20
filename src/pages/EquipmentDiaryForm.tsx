import { StorageImage } from "@/components/StorageMedia";
import { useEquipesOcultas } from "@/lib/equipesOcultas";
import { filtrarOperadoresDiario } from "@/lib/equipmentDiaryOperators";
import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useHorimetroAudit } from "@/hooks/useHorimetroAudit";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { saveDiaryOffline } from "@/hooks/useOfflineSync";
import { offlineDb } from "@/lib/offlineDb";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useOgsReference } from "@/hooks/useOgsReference";
import { useDiaryUnlock } from "@/hooks/useDiaryUnlock";
import { DiaryDeadlineDialog } from "@/components/DiaryDeadlineAlerts";
import { useEquipamentoTipos } from "@/hooks/useEquipamentoTipos";
import { useToast } from "@/hooks/use-toast";
import { currentCompanyId } from "@/config/company";
import { formatDiaryFleetLabel } from "@/lib/diaryFleetLabel";
import { loadComboioFuel } from "@/lib/diaryFuelSync";
import { assessMeter, suggestFleet, type MeterDiary } from "@/lib/equipmentDiaryAudit";
import { toSaoPauloISODate } from "@/lib/date-local";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const OGS_LOCAL_LIVRE = ["2509"]; // OGSs onde o Local deve ser digitável livremente
import { NumericInput } from "@/components/ui/numeric-input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertCircle, Send, Save, Plus, Trash2, Droplets, Fuel, Pencil, TriangleAlert, X, Camera, Upload, ImagePlus, CheckCircle2 } from "lucide-react";
import EquipmentHeader from "@/components/equipment/EquipmentHeader";
import TimeEntriesSection, { type TimeEntry, createDefaultTimeEntry } from "@/components/equipment/TimeEntriesSection";
import KmaCalibrationSection, {
  type CalibrationEntry,
  createEmptyCalibration,
} from "@/components/equipment/KmaCalibrationSection";
import ProductionAreasSection, { type ProductionArea, createEmptyArea } from "@/components/equipment/ProductionAreasSection";
import BitManagementSection, { type BitEntry, createEmptyBit } from "@/components/equipment/BitManagementSection";
import FuelingSection, { type FuelingData, createEmptyFueling } from "@/components/equipment/FuelingSection";
import ComboioRefuelingSection, {
  type ComboioRefuelEntry,
  createEmptyComboioRefuel,
} from "@/components/equipment/ComboioRefuelingSection";
import ChecklistSection, { type ChecklistResult } from "@/components/equipment/ChecklistSection";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Label } from "@/components/ui/label";
import { compressImage } from "@/lib/imageCompression";
import { generateKmaPdf } from "@/lib/generateKmaPdf";
import { generateComboioPdf } from "@/lib/generateComboioPdf";
import RegistrarFalhaModal from "@/components/manutencao/RegistrarFalhaModal";
import { buildComboioEmailReport, buildCarretaEmailReport } from "@/lib/buildEquipmentEmailReport";

const WORK_STATUSES = ["Disposição", "Trabalhando", "Folga", "Manutenção", "Cancelou", "Em Transporte"] as const;
const OGS_RODOVIA_KM_REQUIRED = "2539";
const KM_ORIGEM_TAG = "KM Origem:";
const KM_DESTINO_TAG = "KM Destino:";

function extractOgsNumberFromLocation(raw: string | null | undefined): string {
  const normalized = (raw || "").trim();
  if (!normalized) return "";
  if (normalized.toUpperCase().includes("BASE")) return "BASE";
  if (normalized.includes("|")) return normalized.split("|")[0]?.trim() || "";
  if (normalized.includes(" — ")) return normalized.split(" — ")[0]?.trim() || "";
  return normalized;
}

function extractLocationAddressFromRaw(raw: string | null | undefined): string {
  const normalized = (raw || "").trim();
  if (!normalized) return "";
  if (normalized.includes("|")) return normalized.split("|").slice(1).join("|").trim();
  if (normalized.includes(" — ")) return normalized.split(" — ").slice(1).join(" — ").trim();
  return "";
}

function composeLocationValue(numberValue: string | null | undefined, addressValue: string | null | undefined): string | null {
  const num = String(numberValue || "").trim();
  const addr = String(addressValue || "").trim();
  if (!num) return null;
  if (num === "__OUTROS__") return null;
  if (!addr || num.toUpperCase().includes("BASE")) return num;
  return `${num} | ${addr}`;
}

function requiresRodoviaKm(raw: string | null | undefined): boolean {
  return extractOgsNumberFromLocation(raw) === OGS_RODOVIA_KM_REQUIRED;
}

function extractTaggedValue(text: string | null | undefined, tag: string): string {
  if (!text) return "";
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(new RegExp(`${escaped}\\s*([^|]+)`, "i"));
  return match?.[1]?.trim() || "";
}

function parseAddressList(raw: string | null | undefined): string[] {
  return String(raw || "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

// Frotas removidas do hardcode — agora vêm de maquinas_frota (Painel de Controle)

const KMA_OPERATION_TYPES = ["Usinagem", "Limpeza", "Manutenção"] as const;

// Fallbacks legados (segurança): se não houver cadastro no Painel,
// KMA continua operando com as opções antigas sem quebrar fluxo.
const CAP_TYPES_FALLBACK = ["CAP 50/70", "CAP 30/45", "AMP 55/75", "AMP 60/85"];
const FILER_TYPES_FALLBACK = ["Calcário", "Cal Hidratada", "Cimento Portland"];
const SILO_MATERIALS_FALLBACK = ["Brita 0", "Brita 1", "Pedrisco", "Pó de Pedra", "Areia", "RAP"];
const AGUA_FORNECEDORES_FALLBACK = ["CLIENTE", "PRÓPRIO"];

interface KmaOperationData {
  operationType: string;
  capType: string;
  capSupplier: string;
  capQtyTon: string;
  capNfNumber: string;
  filerType: string;
  filerSupplier: string;
  filerQtyTon: string;
  silo1Material: string;
  silo1Qty: string;
  silo2Material: string;
  silo2Qty: string;
  waterLiters: string;
  waterSupplier: string;
  aggregatesSupplier: string;
  totalVolumeMachinedTon: string;
}

function createEmptyKmaOperation(): KmaOperationData {
  return {
    operationType: "",
    capType: "",
    capSupplier: "",
    capQtyTon: "",
    capNfNumber: "",
    filerType: "",
    filerSupplier: "",
    filerQtyTon: "",
    silo1Material: "",
    silo1Qty: "",
    silo2Material: "",
    silo2Qty: "",
    waterLiters: "",
    waterSupplier: "",
    aggregatesSupplier: "",
    totalVolumeMachinedTon: "",
  };
}

const ROLO_TYPES = ["Rolo Chapa", "Rolo Pneu", "Rolo Pé de Carneiro"] as const;
// ROLO_FLEETS removido — frotas vêm de maquinas_frota (Painel de Controle)

const ATTACHMENT_TYPES = ["Vassoura Mecânica", "Fresadora Cônica"] as const;
const RETRO_ATTACHMENT_TYPES = ["Concha", "Rompedor"] as const;

const LINHA_AMARELA_TIPOS = [
  "Retroescavadeira",
  "Escavadeira Hidráulica",
  "Pá Carregadeira",
  "Motoniveladora",
  "Trator de Esteira",
  "Mini Escavadeira",
] as const;

// ── Caminhão configs ──
const CAMINHAO_TIPOS = ["Pipa", "Carroceria", "Espargidor", "Basculante", "Comboio"] as const;
// PIPA_FLEETS removido — frotas vêm de maquinas_frota (Painel de Controle)
const PIPA_FORNECEDORES = ["Bica Amarildo", "Águas Barueri", "Olho D'agua"];

// ESPARGIDOR_FLEETS removido — frotas vêm de maquinas_frota (Painel de Controle)
const ESPARGIDOR_FORNECEDORES = ["CBAA", "Greca", "Betunel", "Disbral"];
const EMULSION_TYPES = ["RR-1C", "RR-2C", "RM-1C", "RM-2C", "CM-30"];

// CARROCERIA_FLEETS, COMBOIO_FLEETS, CARRETA_CM_FLEETS removidos — frotas vêm de maquinas_frota (Painel de Controle)

const VEICULO_TYPES = ["Micro-ônibus", "Van"] as const;
// VEICULO_FLEETS removido — frotas vêm de maquinas_frota (Painel de Controle)

// ── Truck tank supply ──
interface TankSupplyEntry {
  id: string;
  quantity: string;
  supplier: string;
  emulsionType?: string;
  materialType?: string;
}

function createEmptyTankSupply(): TankSupplyEntry {
  return { id: crypto.randomUUID(), quantity: "", supplier: "", emulsionType: "", materialType: "" };
}

function toText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function normTxt(v: string) {
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

function isRemoteUrl(value: string | null | undefined): boolean {
  return !!value && /^https?:\/\//i.test(value);
}

function getAttachmentIds(type: string): string[] {
  if (type === "Vassoura Mecânica") {
    return Array.from({ length: 30 }, (_, i) => `VM${70 + i}`);
  }
  if (type === "Fresadora Cônica") {
    return ["FC001", "FC002", "FC003", "FC004", "FC005"];
  }
  return [];
}

function formatDateBRShort(dateValue: string): string {
  if (!dateValue) return "--/--";
  const [year, month, day] = dateValue.split("-");
  if (!year || !month || !day) return "--/--";
  return `${day}/${month}`;
}

export default function EquipmentDiaryForm() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/meus-lancamentos");
  const [searchParams] = useSearchParams();
  const { session } = useAuth();
  const { profile } = useUserProfile();
  const { categorias } = useEquipamentoTipos();
  const { toast } = useToast();
  const isOnline = useOnlineStatus();
  const equipesOcultas = useEquipesOcultas();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // bloqueia double-submit antes do React re-renderizar
  const [loadingEditData, setLoadingEditData] = useState(false);
  const [isEditingDraft, setIsEditingDraft] = useState(false); // true quando edita rascunho salvo
  const [preserveManualClientLocation, setPreserveManualClientLocation] = useState(false);
  const loadedEditIdRef = useRef<string | null>(null);

  const editId = searchParams.get("edit");
  const fleetFromQuery = searchParams.get("frota") || "";
  const isEditMode = !!editId;

  const equipmentType = searchParams.get("tipo") || "Fresadora";
  const equipmentTypeNorm = normTxt(equipmentType);
  const isFresadora = equipmentType === "Fresadora";
  const isBobcat = equipmentType === "Bobcat";
  const isUsinaKma =
    equipmentTypeNorm === "USINA KMA" ||
    equipmentTypeNorm === "USINA MOVEL" ||
    equipmentTypeNorm.includes("KMA") ||
    equipmentTypeNorm.includes("USINA");
  const isRetro = equipmentType === "Retro";
  const isRolo = equipmentType === "Rolo";
  const isVibro = equipmentType === "Vibroacabadora";
  const isCaminhoes = equipmentTypeNorm === "CAMINHOES" || equipmentTypeNorm.includes("CAMINHAO");
  const isVeiculo = equipmentType === "Veículo";
  const isCarreta = equipmentType === "Carreta";

  // Caminhões sub-type state
  const [caminhaoTipo, setCaminhaoTipo] = useState("");
  const caminhaoTipoNorm = normTxt(caminhaoTipo);
  const isPipa = isCaminhoes && caminhaoTipoNorm.includes("PIPA");
  const isEspargidor = isCaminhoes && caminhaoTipoNorm.includes("ESPARGIDOR");
  const isCarroceria = isCaminhoes && caminhaoTipoNorm.includes("CARROCERIA");
  const isBasculante = isCaminhoes && caminhaoTipoNorm.includes("BASCULANTE");
  const isComboio = equipmentTypeNorm === "COMBOIO" || (isCaminhoes && caminhaoTipoNorm.includes("COMBOIO"));

  const isTruck = isCaminhoes || isComboio || isVeiculo || isCarreta;
  const usesOdometer = isTruck;
  const hasChecklist = isFresadora || isBobcat || isRetro || isRolo || isVibro || isUsinaKma || isCaminhoes || isVeiculo || isComboio || isCarreta;

  useEffect(() => {
    if (!isCaminhoes || caminhaoTipo) return;
    if (equipmentTypeNorm.includes("BASCULANTE")) { setCaminhaoTipo("Basculante"); return; }
    if (equipmentTypeNorm.includes("PIPA")) { setCaminhaoTipo("Pipa"); return; }
    if (equipmentTypeNorm.includes("ESPARGIDOR")) { setCaminhaoTipo("Espargidor"); return; }
    if (equipmentTypeNorm.includes("CARROCERIA")) { setCaminhaoTipo("Carroceria"); return; }
    if (equipmentTypeNorm.includes("COMBOIO")) { setCaminhaoTipo("Comboio"); }
  }, [isCaminhoes, caminhaoTipo, equipmentTypeNorm]);

  const { data: ogsData = [] } = useOgsReference();
  const ogsAddressesByNumber = useMemo(() => {
    const map: Record<string, string[]> = {};
    (ogsData || []).forEach((o: any) => {
      const num = String(o?.ogs_number || "").trim();
      if (!num) return;
      const list = parseAddressList(o?.location_address);
      if (!map[num]) map[num] = [];
      list.forEach((addr) => {
        if (!map[num].includes(addr)) map[num].push(addr);
      });
    });
    return map;
  }, [ogsData]);

  // Form state
  const [selectedFleet, setSelectedFleet] = useState("");
  const [date, setDate] = useState(() => {
    const fromQuery = searchParams.get("data");
    return fromQuery && /^\d{4}-\d{2}-\d{2}$/.test(fromQuery) ? fromQuery : toSaoPauloISODate();
  });
  const {
    isBlocked: isDateBlocked,
    isRetroactive,
    isLoading: isUnlockLoading,
    prazoLabel,
  } = useDiaryUnlock(date, "equipamento");
  const shouldBlockByDeadline = !isEditMode && !isUnlockLoading && isDateBlocked;
  const isRetroactiveEntry = !isEditMode && !isUnlockLoading && isRetroactive;
  const [retroJustification, setRetroJustification] = useState("");
  const [operator, setOperator] = useState("");
  const [operatorSolo, setOperatorSolo] = useState("");
  const [turno, setTurno] = useState<"diurno" | "noturno">("diurno");
  const [meterInitial, setMeterInitial] = useState("");
  const [meterFinal, setMeterFinal] = useState("");
  const [meterReason, setMeterReason] = useState("");
  const [fleetPhysicallyChecked, setFleetPhysicallyChecked] = useState(false);
  const [workStatus, setWorkStatus] = useState("");
  const [horimetroAlerta, setHorimetroAlerta] = useState<{ diff: number; ultimoValor: number; threshold: number } | null>(null);
  const [horimetroConfirmado, setHorimetroConfirmado] = useState(false);
  const { verificarInconsistencia, registrarAudit } = useHorimetroAudit(currentCompanyId());
  const isStatusManutencao = workStatus === "Manutenção";
  const isModoSimples = workStatus === "Folga" || workStatus === "Cancelou" || workStatus === "Disposição" || isStatusManutencao;
  const [cancelouMotivo, setCancellouMotivo] = useState("");
  const [ogsNumber, setOgsNumber] = useState("");
  const [falhaModalAberto, setFalhaModalAberto] = useState(false);
  const [ogsSugerida, setOgsSugerida] = useState<{ ogs: string; equipe: string; local: string | null; cliente: string | null } | null>(null);
  const [ogsSugeridaDismissed, setOgsSugeridaDismissed] = useState(false);
  const isPatioMode = ogsNumber === "BASE / PÁTIO CENTRAL";
  const PATIO_STATUSES = ["Disposição", "Manutenção", "Inoperante"] as const;
  const [motivoManutencao, setMotivoManutencao] = useState("");
  const [previsaoLiberacao, setPrevisaoLiberacao] = useState("");
  const [clientName, setClientName] = useState("");
  const [locationAddress, setLocationAddress] = useState("");
  const [observations, setObservations] = useState("");

  // Relatório fotográfico
  type FotoPerfil = { frente?: File|null; lado_direito?: File|null; traseira?: File|null; lado_esquerdo?: File|null };
  type FotoPerfilUrls = { frente?: string; lado_direito?: string; traseira?: string; lado_esquerdo?: string };
  const [fotosPerfil, setFotosPerfil] = useState<FotoPerfil>({});
  const [fotosPerfilUrls, setFotosPerfilUrls] = useState<FotoPerfilUrls>({});
  const fotoRefs = {
    frente:       useRef<HTMLInputElement>(null),
    lado_direito: useRef<HTMLInputElement>(null),
    traseira:     useRef<HTMLInputElement>(null),
    lado_esquerdo:useRef<HTMLInputElement>(null),
  };

  // Sub-sections
  const [timeEntries, setTimeEntries] = useState<TimeEntry[]>([createDefaultTimeEntry("diurno")]);
  const [kmaEntries, setKmaEntries] = useState<CalibrationEntry[]>([createEmptyCalibration(1)]);
  const [productionAreas, setProductionAreas] = useState<ProductionArea[]>([createEmptyArea()]);
  const [bits, setBits] = useState<BitEntry[]>([]);
  const [fueling, setFueling] = useState<FuelingData>(createEmptyFueling());
  const [fuelSyncedFromComboio, setFuelSyncedFromComboio] = useState(false);
  const [checklistResults, setChecklistResults] = useState<ChecklistResult[]>([]);
  const [checklistSubmittedAt, setChecklistSubmittedAt] = useState<string | null>(null);
  const [preopChecklistId, setPreopChecklistId] = useState<string | null>(null);
  const [savedDiaryId, setSavedDiaryId] = useState<string | null>(null);
  const [enviandoChecklist, setEnviandoChecklist] = useState(false);

  // Bobcat-specific
  const [attachmentType, setAttachmentType] = useState("");
  const [attachmentId, setAttachmentId] = useState("");
  const attachmentIds = useMemo(() => getAttachmentIds(attachmentType), [attachmentType]);

  // Rolo-specific
  const [roloType, setRoloType] = useState("");
  // roloFleets via banco — calculado em filteredFleet abaixo

  // Carreta-specific
  const [prancha, setPrancha] = useState("");

  // Truck tank supply (Pipa / Espargidor)
  const [tankSupplies, setTankSupplies] = useState<TankSupplyEntry[]>([createEmptyTankSupply()]);

  // Modal Reportar Ocorrência
  const [showOcorrenciaModal, setShowOcorrenciaModal] = useState(false);
  const [ocorrTitulo, setOcorrTitulo] = useState("");
  const [ocorrDescricao, setOcorrDescricao] = useState("");
  const [ocorrTipo, setOcorrTipo] = useState("OCORRÊNCIA");
  const [ocorrPrioridade, setOcorrPrioridade] = useState("NORMAL");
  const [ocorrFoto, setOcorrFoto] = useState<File | null>(null);
  const [salvandoOcorrencia, setSalvandoOcorrencia] = useState(false);
  const ocorrFileRef = useRef<HTMLInputElement>(null);
  const ocorrCameraRef = useRef<HTMLInputElement>(null);

  // Comboio state
  const [comboioRefuels, setComboioRefuels] = useState<ComboioRefuelEntry[]>([createEmptyComboioRefuel()]);
  const [comboioSaldoInicial, setComboioSaldoInicial] = useState("");
  const [comboioFornecedor, setComboioFornecedor] = useState("");
  

  // Veículo type
  const [veiculoType, setVeiculoType] = useState("");
  // veiculoFleets via banco — calculado em filteredFleet abaixo

  // KMA-specific
  const [operator2, setOperator2] = useState("");
  const [kmaOperation, setKmaOperation] = useState<KmaOperationData>(createEmptyKmaOperation());

  const tiposByCategoria = useMemo(() => {
    const map = new Map<string, string[]>();
    categorias.forEach((c) => {
      map.set(c.key, c.tipos.map((t) => t.label));
    });
    return map;
  }, [categorias]);

  const caminhaoTiposOptions = useMemo(() => {
    const labels = tiposByCategoria.get("CAMINHOES") || [];
    const found = new Set<string>();

    labels.forEach((label) => {
      const n = normTxt(label);
      if (n.includes("BASCULANTE")) found.add("Basculante");
      if (n.includes("CARROCERIA")) found.add("Carroceria");
      if (n.includes("ESPARGIDOR")) found.add("Espargidor");
      if (n.includes("PIPA")) found.add("Pipa");
      if (n.includes("COMBOIO")) found.add("Comboio");
    });

    const ordered = ["Pipa", "Carroceria", "Espargidor", "Basculante", "Comboio"].filter((t) => found.has(t));
    return ordered.length > 0 ? ordered : [...CAMINHAO_TIPOS];
  }, [tiposByCategoria]);

  const roloTypesOptions = useMemo(() => {
    const labels = tiposByCategoria.get("PAVIMENTACAO") || [];
    const found = new Set<string>();

    labels.forEach((label) => {
      const n = normTxt(label);
      if (n.includes("ROLO CHAPA")) found.add("Rolo Chapa");
      if (n.includes("ROLO PNEU")) found.add("Rolo Pneu");
      if (n.includes("PE DE CARNEIRO") || n.includes("PÉ DE CARNEIRO")) found.add("Rolo Pé de Carneiro");
    });

    const ordered = ["Rolo Chapa", "Rolo Pneu", "Rolo Pé de Carneiro"].filter((t) => found.has(t));
    return ordered.length > 0 ? ordered : [...ROLO_TYPES];
  }, [tiposByCategoria]);

  const veiculoTypesOptions = useMemo(() => {
    const labels = tiposByCategoria.get("VEICULOS") || [];
    const found = new Set<string>();

    labels.forEach((label) => {
      const n = normTxt(label);
      if (n.includes("MICRO")) found.add("Micro-ônibus");
      if (n.includes("VAN")) found.add("Van");
    });

    const ordered = ["Micro-ônibus", "Van"].filter((t) => found.has(t));
    return ordered.length > 0 ? ordered : [...VEICULO_TYPES];
  }, [tiposByCategoria]);

  const linhaAmarelaTiposOptions = useMemo(() => {
    const labels = tiposByCategoria.get("LINHA_AMARELA") || [];
    if (labels.length > 0) return labels;
    return [...LINHA_AMARELA_TIPOS];
  }, [tiposByCategoria]);

  useEffect(() => {
    if (isCaminhoes && caminhaoTipo && !caminhaoTiposOptions.includes(caminhaoTipo)) {
      setCaminhaoTipo("");
      setSelectedFleet("");
    }
  }, [isCaminhoes, caminhaoTipo, caminhaoTiposOptions]);

  useEffect(() => {
    if (isRolo && roloType && !roloTypesOptions.includes(roloType)) {
      setRoloType("");
      setSelectedFleet("");
    }
  }, [isRolo, roloType, roloTypesOptions]);

  useEffect(() => {
    if (isVeiculo && veiculoType && !veiculoTypesOptions.includes(veiculoType)) {
      setVeiculoType("");
      setSelectedFleet("");
    }
  }, [isVeiculo, veiculoType, veiculoTypesOptions]);

  useEffect(() => {
    if (isRetro && attachmentType && !linhaAmarelaTiposOptions.includes(attachmentType)) {
      setAttachmentType("");
      setSelectedFleet("");
    }
  }, [isRetro, attachmentType, linhaAmarelaTiposOptions]);

  // OGS auto-fill — collect ALL rows for the selected OGS number
  const selectedOgsEntries = useMemo(() => {
    if (!ogsNumber) return [];
    return ogsData.filter((o: any) => o.ogs_number === ogsNumber);
  }, [ogsNumber, ogsData]);

  const selectedOgs = selectedOgsEntries.length > 0 ? selectedOgsEntries[0] : null;

  const ogsAddressList = useMemo(() => {
    if (selectedOgsEntries.length === 0) return [];
    // Collect unique addresses from all rows for this OGS
    const allAddresses: string[] = [];
    selectedOgsEntries.forEach((entry: any) => {
      const raw = entry.location_address as string;
      if (!raw) return;
      if (raw.includes(";")) {
        raw.split(";").map((a: string) => a.trim()).filter(Boolean).forEach(a => {
          if (!allAddresses.includes(a)) allAddresses.push(a);
        });
      } else {
        const trimmed = raw.trim();
        if (trimmed && !allAddresses.includes(trimmed)) allAddresses.push(trimmed);
      }
    });
    return allAddresses;
  }, [selectedOgsEntries]);

  const hasMultipleAddresses = ogsAddressList.length > 1;
  const isLocalLivre = OGS_LOCAL_LIVRE.includes(ogsNumber);

  useEffect(() => {
    if (preserveManualClientLocation) return;
    if (selectedOgs) {
      setClientName(selectedOgs.client_name || "");
      // Se OGS de local livre, limpa o campo para o usuário digitar
      if (OGS_LOCAL_LIVRE.includes(ogsNumber)) {
        setLocationAddress("");
      } else if (!hasMultipleAddresses && ogsAddressList.length === 1) {
        setLocationAddress(ogsAddressList[0]);
      } else {
        setLocationAddress("");
      }
    } else {
      setClientName("");
      setLocationAddress("");
    }
  }, [selectedOgs, ogsAddressList, hasMultipleAddresses, preserveManualClientLocation, ogsNumber]);

  useEffect(() => {
    if (!isEditMode && fleetFromQuery) {
      setSelectedFleet(fleetFromQuery.toUpperCase());
    }
  }, [isEditMode, fleetFromQuery]);

  // Fase 3 — busca programação do dia para pré-preencher OGS
  const { data: programacaoDoDia } = useQuery({
    queryKey: ["programacao_do_dia_ogs", selectedFleet, date],
    queryFn: async () => {
      if (!selectedFleet || !date) return null;
      const { data, error } = await (supabase as any)
        .from("ci_programacoes")
        .select("id,ogs,equipe,local,cliente,equipamentos_designados,status_programacao")
        .eq("data", date)
        .neq("status_programacao", "CANCELADO")
        .contains("equipamentos_designados", [selectedFleet.trim().toUpperCase()]);
      if (error || !data || data.length === 0) return null;
      const prog = data[0];
      return {
        ogs: prog.ogs || "",
        equipe: prog.equipe || "",
        local: prog.local || null,
        cliente: prog.cliente || null,
      };
    },
    enabled: !isEditMode && !!selectedFleet && !!date,
    staleTime: 60000,
  });

  // Auto-preenche OGS quando programação encontrada
  useEffect(() => {
    if (!programacaoDoDia || isEditMode || ogsNumber || ogsSugeridaDismissed) return;
    if (programacaoDoDia.ogs) {
      setOgsSugerida(programacaoDoDia);
      setOgsNumber(programacaoDoDia.ogs);
    }
  }, [programacaoDoDia, isEditMode, ogsNumber, ogsSugeridaDismissed]);

  const uniqueOgs = useMemo(() => {
    const seen = new Set<string>();
    return ogsData.filter((o: any) => {
      if (!o.ogs_number || seen.has(o.ogs_number)) return false;
      seen.add(o.ogs_number);
      return true;
    });
  }, [ogsData]);

  const handleOgsChange = (value: string) => {
    setPreserveManualClientLocation(false);
    setOgsNumber(value);
  };

  // Fetch equipment list — usa cache offline quando sem internet
  const { data: equipamentos = [], isLoading: loadingEquipamentos } = useQuery({
    queryKey: ["equipamentos"],
    queryFn: async () => {
      if (!isOnline) {
        try {
          const cached = await offlineDb.cachedEquipamentos.toArray();
          return (cached || []).filter((e: any) => !!e);
        } catch (e) {
          return [];
        }
      }
      const { data, error } = await (supabase as any)
        .from("equipamentos")
        .select("*")
        .order("frota");
      if (error) throw error;
      return (data || []) as any[];
    },
  });

  const { data: funcionarios = [], isLoading: loadingFuncionarios } = useQuery({
    queryKey: ["funcionarios"],
    queryFn: async () => {
      if (!isOnline) {
        try {
          const cached = await offlineDb.cachedFuncionarios.orderBy("nome").toArray();
          return cached || [];
        } catch (e) {
          return [];
        }
      }
      const { data, error } = await (supabase as any)
        .from("employees")
        .select("id, matricula, name, role, equipe, status")
        .eq("status", "ativo")
        .order("name");
      if (error) throw error;
      // Mantém a equipe no objeto: habilitação explícita tem precedência sobre equipe oculta.
      return ((data || []) as any[]).map((f: any) => ({
        id: f.id,
        matricula: f.matricula ?? "",
        nome: f.name,
        funcao: f.role ?? "",
        equipe: f.equipe ?? "",
      }));
    },
    staleTime: 0,
  });

  // Se o usuário for SuperAdmin (não tem company_id), vamos pegar o ID da primeira empresa (Fremix)
  // para ele ver as listas filtradas igual aos usuários normais
  // Fallback para Fremix — garante que a query de operadores sempre executa
  // mesmo se o profile demorar a carregar ou falhar
  const effectiveCompanyId = profile?.company_id || currentCompanyId();

  const { data: enabledOperatorIds = [] } = useQuery({
    queryKey: ["equipment_type_operators_ids", effectiveCompanyId, equipmentType, isOnline],
    queryFn: async () => {
      if (!effectiveCompanyId || !equipmentType) return [];
      if (!isOnline) {
        // Offline: usa cache do IndexedDB com fallback de seguranca caso o Dexie nao tenha atualizado
        if (!offlineDb.cachedOperadoresHabilitados) return [];
        
        try {
          const cached = await offlineDb.cachedOperadoresHabilitados
            .where("company_id").equals(effectiveCompanyId)
            .toArray();
          return (cached || [])
            .filter((r: any) => r && r.equipment_type === equipmentType)
            .map((r: any) => r.funcionario_id)
            .filter(Boolean) as string[];
        } catch (e) {
          console.error("Erro ao ler cache de operadores:", e);
          return [];
        }
      }
      const { data, error } = await supabase
        .from("equipment_type_operators" as any)
        .select("funcionario_id")
        .eq("company_id", effectiveCompanyId)
        .eq("equipment_type", equipmentType);

      if (error) throw error;
      return (data || []).map((row: any) => row.funcionario_id).filter(Boolean) as string[];
    },
    enabled: !!effectiveCompanyId && !!equipmentType,
  });

  const funcionariosForType = useMemo(() => {
    if (!Array.isArray(funcionarios)) return [];
    return filtrarOperadoresDiario(funcionarios, equipesOcultas, enabledOperatorIds);
  }, [funcionarios, equipesOcultas, enabledOperatorIds]);

  // Fetch fornecedores from DB for supplier selects
  const { data: fornecedoresDb = [] } = useQuery({
    queryKey: ["fornecedores_equipamentos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fornecedores")
        .select("id, nome, vinculo_rdo, vinculos, tipo_insumo, tipo_insumos")
        .or("vinculo_rdo.eq.TODOS,vinculo_rdo.eq.COMBOIO,vinculo_rdo.eq.PIPA,vinculo_rdo.eq.ESPARGIDOR,vinculo_rdo.eq.KMA,vinculos.cs.{TODOS},vinculos.cs.{COMBOIO},vinculos.cs.{PIPA},vinculos.cs.{ESPARGIDOR},vinculos.cs.{KMA}")
        .order("nome");
      if (error) throw error;
      return (data || []) as any[];
    },
  });

  // Materiais KMA (centralizados no Painel de Controle > Materiais)
  const { data: materiaisKmaDb = [] } = useQuery({
    queryKey: ["materiais_kma_operacao"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("materiais")
        .select("nome, vinculo_rdo, vinculos, tipo_uso, tipos_uso")
        .or("vinculo_rdo.eq.KMA,vinculo_rdo.eq.KMA_CAP,vinculo_rdo.eq.KMA_FILER,vinculo_rdo.eq.KMA_SILO,vinculo_rdo.eq.KMA_AGUA,vinculo_rdo.eq.TODOS,vinculos.cs.{KMA},vinculos.cs.{KMA_CAP},vinculos.cs.{KMA_FILER},vinculos.cs.{KMA_SILO},vinculos.cs.{KMA_AGUA},vinculos.cs.{TODOS}")
        .order("nome");

      if (error) throw error;
      return data || [];
    },
  });

  const normalizeKey = (v: string) =>
    String(v || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toUpperCase();

  const kmaMaterialOptions = useMemo(() => {
    const buckets = {
      cap: new Set<string>(),
      filer: new Set<string>(),
      silo: new Set<string>(),
      agua: new Set<string>(),
    };

    const mapVinculoToBuckets: Record<string, Array<keyof typeof buckets>> = {
      KMA_CAP: ["cap"],
      KMA_FILER: ["filer"],
      KMA_SILO: ["silo"],
      KMA_AGUA: ["agua"],
      KMA: ["cap", "filer", "silo", "agua"],
      TODOS: ["cap", "filer", "silo", "agua"],
    };

    for (const row of materiaisKmaDb) {
      const nome = String(row?.nome || "").trim();
      if (!nome) continue;

      const scopes = Array.isArray(row?.vinculos) && row.vinculos.length > 0
        ? row.vinculos.map((v: string) => normalizeKey(v))
        : [normalizeKey(row?.vinculo_rdo || "TODOS")];

      const uniqueScopes = Array.from(new Set(scopes));
      const rowBuckets = new Set<keyof typeof buckets>();

      for (const scope of uniqueScopes) {
        const mapped = mapVinculoToBuckets[scope];
        if (!mapped) continue;
        mapped.forEach((b) => rowBuckets.add(b));
      }

      rowBuckets.forEach((b) => buckets[b].add(nome));
    }

    return {
      cap: buckets.cap.size > 0 ? Array.from(buckets.cap) : CAP_TYPES_FALLBACK,
      filer: buckets.filer.size > 0 ? Array.from(buckets.filer) : FILER_TYPES_FALLBACK,
      silo: buckets.silo.size > 0 ? Array.from(buckets.silo) : SILO_MATERIALS_FALLBACK,
      agua: buckets.agua.size > 0 ? Array.from(buckets.agua) : AGUA_FORNECEDORES_FALLBACK,
    };
  }, [materiaisKmaDb]);

  const withCurrentOption = (options: string[], currentValue: string) => {
    if (!currentValue) return options;
    return options.includes(currentValue) ? options : [currentValue, ...options];
  };

  // ── SINCRONIZAÇÃO AUTOMÁTICA DE COMBUSTÍVEL (WF Abastecimento → Diário) ──
  useEffect(() => {
    if (isEditMode || isComboio || !selectedFleet || !date || !effectiveCompanyId) {
      setFuelSyncedFromComboio(false);
      return;
    }

    let cancelled = false;
    const fetchComboioFuel = async () => {
      try {
        // O módulo de Abastecimento não preenche diary_id; usa a frota abastecida e o dia.
        const result = await loadComboioFuel(effectiveCompanyId, selectedFleet, date, usesOdometer);
        if (cancelled) return;
        if (result) {
          setFueling((prev) => ({
            ...prev,
            fuelType: prev.fuelType || "Diesel S10",
            liters: String(result.liters),
            fuelMeter: result.meter !== null ? String(result.meter) : prev.fuelMeter,
          }));
          setFuelSyncedFromComboio(true);
        } else {
          setFuelSyncedFromComboio(false);
        }
      } catch (err) {
        console.error("[FuelSync] Erro ao buscar combustível do Comboio:", err);
        if (!cancelled) setFuelSyncedFromComboio(false);
      }
    };

    void fetchComboioFuel();
    return () => { cancelled = true; };
  }, [selectedFleet, date, isComboio, isEditMode, effectiveCompanyId, usesOdometer]);

  // Helpers para checar arrays com fallback legado
  const hasVinculo = (f: any, v: string) =>
    f.vinculos?.includes(v) || f.vinculos?.includes("TODOS") || f.vinculo_rdo === v || f.vinculo_rdo === "TODOS";
  const hasInsumo = (f: any, t: string) =>
    f.tipo_insumos?.includes(t) || f.tipo_insumo === t;

  // Fornecedores específicos para KMA (CAP, Filer e Agregados)
  // Só aparecem: vínculo KMA ou TODOS — o vínculo já é suficientemente específico
  const fornecedoresKmaCap = fornecedoresDb.filter((f: any) =>
    (f.vinculos && (f.vinculos.includes("KMA") || f.vinculos.includes("TODOS"))) ||
    f.vinculo_rdo === "KMA" || f.vinculo_rdo === "TODOS"
  );

  const fornecedoresDiesel = fornecedoresDb.filter((f: any) =>
    hasVinculo(f, "COMBOIO") && (hasInsumo(f, "Diesel") || !f.tipo_insumos?.length)
  );
  const fornecedoresEmulsao = fornecedoresDb.filter((f: any) =>
    hasVinculo(f, "ESPARGIDOR") && (hasInsumo(f, "Emulsão") || !f.tipo_insumos?.length)
  );
  const fornecedoresAgua = fornecedoresDb.filter((f: any) =>
    hasVinculo(f, "PIPA") && (hasInsumo(f, "Água") || !f.tipo_insumos?.length)
  );

  // Log data arrival for debugging
  useEffect(() => {
    // funcionarios loaded
  }, [funcionarios]);

  // Filtered operators — matches actual DB values like "OP DE FRESADORA"
  const operadoresFresa = useMemo(() => {
    return funcionariosForType || [];
  }, [funcionariosForType]);

  const operadoresSolo = useMemo(() => {
    return funcionariosForType || [];
  }, [funcionariosForType]);

  // filteredFleet removido — substitudo por filteredFleetForType (fonte única)

  const operadoresBobcat = useMemo(() => {
    return funcionariosForType;
  }, [funcionariosForType]);

  const operadoresRetro = useMemo(() => {
    return funcionariosForType;
  }, [funcionariosForType]);

  const motoristas = useMemo(() => {
    return funcionariosForType;
  }, [funcionariosForType]);

  const meterLabel = usesOdometer ? "Odômetro" : "Horímetro";

  const fuelMeterValue = fuelSyncedFromComboio && fueling.fuelMeter ? Number(String(fueling.fuelMeter).replace(",", ".")) : null;

  const toNVal = (v: string) => Number((v || "").replace(",", ".")) || 0;

  // Limite máximo de horas/km por tipo de equipamento por turno
  const maxHorasLimite: number | null =
    isFresadora ? 12 :
    isRolo ? 14 :
    isBobcat || isRetro || isVibro ? 14 :
    isUsinaKma ? 24 :
    isCaminhoes || isComboio || isVeiculo ? null : // odômetro — sem limite de km por turno
    isCarreta ? null : // odômetro — sem limite de km por turno
    null;

  const horimeterError =
    meterInitial && meterFinal && toNVal(meterFinal) < toNVal(meterInitial)
      ? `${meterLabel} Final não pode ser menor que o Inicial`
      : meterFinal && fuelMeterValue && toNVal(meterFinal) < fuelMeterValue
        ? `Erro: O ${meterLabel.toLowerCase()} final não pode ser menor que o ${meterLabel.toLowerCase()} registrado no abastecimento (${fuelMeterValue})!`
        : maxHorasLimite !== null && meterInitial && meterFinal &&
          toNVal(meterFinal) >= toNVal(meterInitial) &&
          (toNVal(meterFinal) - toNVal(meterInitial)) > maxHorasLimite
          ? `${meterLabel} incoerente: diferença de ${(toNVal(meterFinal) - toNVal(meterInitial)).toFixed(1)}${usesOdometer ? " km" : "h"} excede o máximo permitido (${maxHorasLimite}${usesOdometer ? "km" : "h"} por turno)`
          : null;

  const horasTrabalhadas =
    meterInitial && meterFinal && toNVal(meterFinal) >= toNVal(meterInitial)
      ? (toNVal(meterFinal) - toNVal(meterInitial)).toFixed(1)
      : null;

  const handleTurnoChange = (value: "diurno" | "noturno") => {
    setTurno(value);
    if (timeEntries.length === 1 && !timeEntries[0].activity && !timeEntries[0].endTime) {
      setTimeEntries([createDefaultTimeEntry(value)]);
    }
  };

  // equipment_fleets removido — tabela descontinuada, fonte é equipamentos

  useEffect(() => {
    if (!editId) return;
    if (!session?.user?.id) return;
    if (loadedEditIdRef.current === editId) return;

    let cancelled = false;
    const loadDiaryForEdit = async () => {
      setLoadingEditData(true);
      try {
        const [
          { data: diary, error: diaryError },
          { data: timeRows },
          { data: kmaRows },
          { data: areaRows },
          { data: bitRows },
          { data: supplyRows },
          { data: comboioRows },
          { data: checklistRows },
          { data: kmaOperationRows },
          { data: abastRows },
        ] = await Promise.all([
          (supabase as any)
            .from("equipment_diaries")
            .select("*")
            .eq("id", editId)
            .single(),
          supabase.from("equipment_time_entries").select("*").eq("diary_id", editId),
          supabase
            .from("kma_calibration_entries")
            .select("*")
            .eq("equipment_diary_id", editId)
            .order("attempt_number"),
          supabase.from("equipment_production_areas").select("*").eq("diary_id", editId),
          supabase.from("bit_entries").select("*").eq("diary_id", editId),
          supabase.from("truck_tank_supplies").select("*").eq("diary_id", editId),
          Promise.resolve({ data: [] }), // comboio_equipment_refueling migrado para abastecimentos
          supabase.from("checklist_entries").select("*").eq("diary_id", editId),
          supabase.from("kma_operations").select("*").eq("diary_id", editId),
          (supabase as any).from("abastecimentos").select("*").eq("diary_id", editId),
        ]);

        if (diaryError) throw diaryError;
        if (!diary) throw new Error("Lançamento não encontrado.");
        // Permissão de edição é governada pela RLS no backend.
        // Não bloquear no frontend por user_id para evitar falsos negativos
        // em registros legados e em cenários de apontador/encarregado.
        if (cancelled) return;

        setPreserveManualClientLocation(true);
        setFuelSyncedFromComboio(false);

        setSelectedFleet((diary.equipment_fleet || fleetFromQuery || "").toUpperCase());
        setDate(diary.date || toSaoPauloISODate());
        setOperator(diary.operator_name || "");
        setTurno(diary.period === "noturno" ? "noturno" : "diurno");
        setWorkStatus(diary.work_status || "");
        // carrega motivo cancelamento se gravado em observations
        if (diary.work_status === "Cancelou" && diary.observations?.startsWith("[CANCELOU:")) {
          const m = diary.observations.match(/^\[CANCELOU:\s*(.*?)\]/);
          if (m) setCancellouMotivo(m[1].trim());
        }
        setIsEditingDraft(diary.status === "rascunho"); // controla visibilidade do botão Enviar
        setOgsNumber(diary.ogs_number || "");
        setClientName(diary.client_name || "");
        setLocationAddress(diary.location_address || "");
        setObservations(diary.observations || "");
        if ((diary as any).fotos_perfil) setFotosPerfilUrls((diary as any).fotos_perfil as FotoPerfilUrls);
        setFueling({
          fuelType: diary.fuel_type || "",
          liters: toText(diary.fuel_liters),
          fuelMeter: toText(diary.fuel_meter),
        });

        if (usesOdometer) {
          setMeterInitial(toText(diary.odometer_initial));
          setMeterFinal(toText(diary.odometer_final));
        } else {
          setMeterInitial(toText(diary.meter_initial));
          setMeterFinal(toText(diary.meter_final));
        }

        if (isCaminhoes) setCaminhaoTipo(diary.fresagem_type || "");
        if (isRolo) setRoloType(diary.fresagem_type || "");
        if (isVeiculo) setVeiculoType(diary.fresagem_type || "");

        if (isCarreta) {
          setPrancha(diary.attachment_type || "");
        } else if (isBobcat) {
          const rawAttachment = diary.attachment_type || "";
          const [type, id] = rawAttachment.split("—").map((v: string) => v.trim());
          setAttachmentType(type || rawAttachment);
          setAttachmentId(id || "");
        } else if (isRetro) {
          setAttachmentType(diary.attachment_type || "");
        }

        setOperatorSolo((isFresadora || isUsinaKma) && diary.operator_solo ? diary.operator_solo : "");
        setOperator2(isUsinaKma ? (diary.operator_solo || "") : "");

        const loadedTurno = diary.period === "noturno" ? "noturno" : "diurno";
        const mappedTimeEntries = ((timeRows || []) as any[])
          .sort((a, b) => String(a.start_time || "").localeCompare(String(b.start_time || "")))
          .map((row: any) => ({
            id: row.id || crypto.randomUUID(),
            startTime: row.start_time || "",
            endTime: row.end_time || "",
            activity: row.activity || "",
            isParada: ["Refeições", "À Disposição", "Manutenção"].includes(row.activity || ""),
            maintenanceDetails: row.activity === "Manutenção" ? row.description || "" : "",
            origin: row.origin && !String(row.origin).includes("|") && !String(row.origin).includes(" — ") && !/^[0-9]+$/.test(String(row.origin).trim()) && !String(row.origin).toUpperCase().includes("BASE")
              ? "__OUTROS__"
              : (extractOgsNumberFromLocation(row.origin) || row.origin || ""),
            originCustom: row.origin && !String(row.origin).includes("|") && !String(row.origin).includes(" — ") && !/^[0-9]+$/.test(String(row.origin).trim()) && !String(row.origin).toUpperCase().includes("BASE") ? row.origin : "",
            originAddress: extractLocationAddressFromRaw(row.origin),
            originKm: extractTaggedValue(row.description, KM_ORIGEM_TAG),
            destination: row.destination && !String(row.destination).includes("|") && !String(row.destination).includes(" — ") && !/^[0-9]+$/.test(String(row.destination).trim()) && !String(row.destination).toUpperCase().includes("BASE")
              ? "__OUTROS__"
              : (extractOgsNumberFromLocation(row.destination) || row.destination || ""),
            destinationCustom: row.destination && !String(row.destination).includes("|") && !String(row.destination).includes(" — ") && !/^[0-9]+$/.test(String(row.destination).trim()) && !String(row.destination).toUpperCase().includes("BASE") ? row.destination : "",
            destinationAddress: extractLocationAddressFromRaw(row.destination),
            destinationKm: extractTaggedValue(row.description, KM_DESTINO_TAG),
            transportObs: row.activity === "Transporte" && !isCarreta ? row.description || "" : "",
            transportOgs: row.ogs_destination || "",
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
            transportVazio: String(row.description || "").toUpperCase().includes("VAZIO"),
          }));
        setTimeEntries(
          mappedTimeEntries.length > 0 ? mappedTimeEntries : [createDefaultTimeEntry(loadedTurno)],
        );

        const mappedAreas = ((areaRows || []) as any[]).map((row: any) => ({
          id: row.id || crypto.randomUUID(),
          comp: toText(row.length_m),
          larg: toText(row.width_m),
          esp: toText(row.thickness_cm),
        }));
        setProductionAreas(mappedAreas.length > 0 ? mappedAreas : [createEmptyArea()]);

        const mappedBits = ((bitRows || []) as any[]).map((row: any) => ({
          id: row.id || crypto.randomUUID(),
          brand: row.brand || "",
          quantity: toText(row.quantity),
          status: row.status || "Novo",
          horimeter: row.horimeter || "",
        }));
        setBits(mappedBits);

        const mappedKmaEntries = ((kmaRows || []) as any[]).map((row: any, index: number) => ({
          tentativa: row.attempt_number || index + 1,
          tara: toText(row.truck_tara),
          pesoNominal: toText(row.nominal_weight_usina),
          pesoReal: toText(row.real_weight_reference),
          fator: toText(row.adjustment_factor),
          ticketPhotoFile: null,
          ticketPhotoPreview: row.ticket_photo_url || null,
        }));
        setKmaEntries(mappedKmaEntries.length > 0 ? mappedKmaEntries : [createEmptyCalibration(1)]);

        const firstKmaOperation = ((kmaOperationRows || []) as any[])[0];
        if (firstKmaOperation) {
          setKmaOperation({
            operationType: firstKmaOperation.operation_type || "",
            capType: firstKmaOperation.cap_type || "",
            capSupplier: firstKmaOperation.cap_supplier || "",
            capQtyTon: toText(firstKmaOperation.cap_qty_ton),
            capNfNumber: firstKmaOperation.cap_nf_number || "",
            filerType: firstKmaOperation.filer_type || "",
            filerSupplier: firstKmaOperation.filer_supplier || "",
            filerQtyTon: toText(firstKmaOperation.filer_qty_ton),
            silo1Material: firstKmaOperation.silo1_material || "",
            silo1Qty: toText(firstKmaOperation.silo1_qty),
            silo2Material: firstKmaOperation.silo2_material || "",
            silo2Qty: toText(firstKmaOperation.silo2_qty),
            waterLiters: toText(firstKmaOperation.water_liters),
            waterSupplier: firstKmaOperation.water_supplier || "",
            aggregatesSupplier: firstKmaOperation.aggregates_supplier || "",
            totalVolumeMachinedTon: toText(firstKmaOperation.total_volume_machined_ton),
          });
        } else {
          setKmaOperation(createEmptyKmaOperation());
        }

        const tankRows = ((supplyRows || []) as any[]).map((row: any) => ({
          id: row.id || crypto.randomUUID(),
          quantity: toText(row.quantity),
          supplier: row.supplier || "",
          emulsionType: row.emulsion_type || "",
          materialType: row.material_type || "",
        }));
        const dieselSupply = tankRows.find((row) => row.materialType === "Diesel");
        setComboioSaldoInicial(dieselSupply?.quantity || "");
        setComboioFornecedor(dieselSupply?.supplier || "");
        const onlyPipaEspargidorSupplies = tankRows.filter((row) => row.materialType !== "Diesel");
        setTankSupplies(
          onlyPipaEspargidorSupplies.length > 0
            ? onlyPipaEspargidorSupplies
            : [createEmptyTankSupply()],
        );

        // Migrado: comboioRows sempre vazio, carregar abastecimentos direto da tabela unificada
        const mappedComboioEntries = ((abastRows || []) as any[]).map((row: any) => {
          let tipoEquipamento = row.equipment_type || "";
// fallback equipment_fleets removido — registros sem equipment_type mantêm string vazia
          return {
            id: row.id || crypto.randomUUID(),
            hora: row.hora || "",
            tipoEquipamento,
            fleetFueled: row.equipment_fleet || "",
            equipmentMeter: toText(row.horimetro),
            litersFueled: toText(row.litros),
            ogsDestination: row.ogs || "",
            isLubricated: !!row.lubrificado,
            isWashed: !!row.lavado,
          };
        });
        setComboioRefuels(
          mappedComboioEntries.length > 0 ? mappedComboioEntries : [createEmptyComboioRefuel()],
        );

        const mappedChecklist = ((checklistRows || []) as any[]).map((row: any) => ({
          itemId: row.item_id,
          itemName: "",
          status: row.status,
          observation: row.observation || "",
          photoFile: null,
          photoPreview: row.photo_url || null,
        }));
        setChecklistResults(mappedChecklist);
        setChecklistSubmittedAt((diary as any).checklist_submitted_at || null);

        // Se existir checklist pré-op separado já vinculado ao diário, guardar o vínculo no estado
        try {
          const { data: preop } = await (supabase as any)
            .from("equipment_preop_checklists")
            .select("id, submitted_at")
            .eq("diary_id", editId)
            .is("anulado_em", null)
            .order("submitted_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (preop?.id) {
            setPreopChecklistId(preop.id);
            setChecklistSubmittedAt((prev) => prev || preop.submitted_at || null);
          }
        } catch {
          // tabela pode não existir antes da migration — não bloquear edição
        }

        loadedEditIdRef.current = editId;
      } catch (err: any) {
        if (!cancelled) {
          toast({
            title: "Erro ao carregar lançamento",
            description: err?.message || "Não foi possível carregar os dados para edição.",
            variant: "destructive",
          });
          goBack();
        }
      } finally {
        if (!cancelled) {
          setLoadingEditData(false);
        }
      }
    };

    loadDiaryForEdit();
    return () => {
      cancelled = true;
    };
  }, [
    editId,
    session?.user?.id,
    usesOdometer,
    isCaminhoes,
    isRolo,
    isVeiculo,
    isCarreta,
    isBobcat,
    isRetro,
    isFresadora,
    isUsinaKma,
    fleetFromQuery,
    goBack,
    toast,
  ]);

  // Toda frota vem de maquinas_frota (Painel de Controle) — sem hardcode
  // Mapeamento equipmentType → categorias/tipos na tabela
  // Helper: verifica se um equipamento tem vínculo com um tipo específico
  // Usa campo vinculos (array) como fonte primária; cai no tipo/categoria como fallback para dados legados
  const hasVinculoTipo = (e: any, vinculoKey: string, fallbackCheck: (e: any) => boolean) => {
    const vinculos: string[] = e.vinculos || [];
    if (vinculos.includes("TODOS")) return fallbackCheck(e); // legado: TODOS = usa fallback por tipo
    if (vinculos.includes(vinculoKey)) return true;
    if (vinculos.length === 0) return fallbackCheck(e); // sem vinculos = usa fallback
    return false;
  };

  const filteredFleetForType = useMemo(() => {
    if (!equipamentos || equipamentos.length === 0) return [];
    const eq = equipamentos as any[];

    if (isFresadora) {
      return eq.filter(e => hasVinculoTipo(e, "FRESADORA", x =>
        x.tipo?.toLowerCase().includes("fresadora") ||
        x.categoria === "FRESAGEM" || x.categoria === "FRESA/BOB" ||
        x.frota?.startsWith("FA")
      ));
    }
    if (isBobcat) {
      return eq.filter(e => hasVinculoTipo(e, "BOBCAT", x =>
        x.tipo?.toLowerCase().includes("bobcat") ||
        x.tipo?.toLowerCase().includes("minitrator") ||
        x.frota?.startsWith("BC")
      ));
    }
    if (isRetro) {
      const linhaVinculo = attachmentType === "Retroescavadeira" ? "LINHA_AMARELA_RETRO"
        : attachmentType === "Escavadeira Hidráulica" ? "LINHA_AMARELA_ESCAVADEIRA"
        : attachmentType === "Pá Carregadeira" ? "LINHA_AMARELA_PA"
        : attachmentType === "Motoniveladora" ? "LINHA_AMARELA_MOTO"
        : attachmentType === "Trator de Esteira" ? "LINHA_AMARELA_TRATOR"
        : attachmentType === "Mini Escavadeira" ? "LINHA_AMARELA_MINI"
        : "LINHA_AMARELA";
      const isLinhaTipo = (x: any) =>
        x.categoria === "LINHA AMARELA" ||
        x.tipo?.toLowerCase().includes("retroescavadeira") ||
        x.tipo?.toLowerCase().includes("escavadeira") ||
        x.tipo?.toLowerCase().includes("pá carregadeira") ||
        x.tipo?.toLowerCase().includes("motoniveladora") ||
        x.tipo?.toLowerCase().includes("trator") ||
        x.tipo?.toLowerCase().includes("mini escavadeira") ||
        x.tipo?.toLowerCase().includes("perfuratriz") ||
        x.tipo?.toLowerCase().includes("guindaste");
      return eq.filter(e =>
        hasVinculoTipo(e, linhaVinculo, isLinhaTipo) ||
        (linhaVinculo !== "LINHA_AMARELA" && hasVinculoTipo(e, "LINHA_AMARELA", isLinhaTipo))
      ).filter(e => attachmentType ? normTxt(e.tipo || "").includes(normTxt(attachmentType)) : true);
    }
    if (isVibro) {
      return eq.filter(e => hasVinculoTipo(e, "VIBRO", x =>
        x.tipo?.toLowerCase().includes("vibro") ||
        x.tipo?.toLowerCase().includes("acabadora") ||
        x.categoria === "PAVIMENTAÇÃO" || x.categoria === "VIBRO/ROLO" ||
        x.frota?.startsWith("VA")
      ));
    }
    if (isRolo) {
      const roloVinculo = roloType === "Rolo Chapa" ? "ROLO_CHAPA"
        : roloType === "Rolo Pneu" ? "ROLO_PNEU"
        : roloType === "Rolo Pé de Carneiro" ? "ROLO_PE_CARNEIRO"
        : "ROLO";
      return eq.filter(e =>
        hasVinculoTipo(e, roloVinculo, x =>
          x.tipo?.toUpperCase().includes("ROLO") ||
          x.frota?.startsWith("CH") || x.frota?.startsWith("PN") || x.frota?.startsWith("PC")
        ) || (roloVinculo !== "ROLO" && hasVinculoTipo(e, "ROLO", x =>
          x.tipo?.toUpperCase().includes("ROLO")
        ))
      ).filter(e => roloType ? e.tipo?.toLowerCase().includes(roloType.toLowerCase()) : true);
    }
    if (isUsinaKma) {
      return eq.filter(e => hasVinculoTipo(e, "KMA", x =>
        x.categoria === "USINAGEM" ||
        x.tipo?.toLowerCase().includes("kma") ||
        x.tipo?.toLowerCase().includes("usina") ||
        x.frota?.startsWith("KMA")
      ));
    }
    if (isPipa) {
      const isPipaFleet = (x: any) => x.tipo?.toUpperCase().includes("PIPA") || x.frota?.startsWith("CP");
      return eq.filter(e =>
        hasVinculoTipo(e, "CAMINHAO_PIPA", isPipaFleet) ||
        (hasVinculoTipo(e, "CAMINHOES", isPipaFleet) && isPipaFleet(e))
      );
    }
    if (isEspargidor) {
      const isEspargidorFleet = (x: any) => x.tipo?.toUpperCase().includes("ESPARGIDOR") || x.frota?.startsWith("CE");
      return eq.filter(e =>
        hasVinculoTipo(e, "CAMINHAO_ESPARGIDOR", isEspargidorFleet) ||
        (hasVinculoTipo(e, "CAMINHOES", isEspargidorFleet) && isEspargidorFleet(e))
      );
    }
    if (isCarroceria) {
      const isCarroceriaFleet = (x: any) => x.tipo?.toUpperCase().includes("CARROCERIA") || x.frota?.startsWith("CC");
      return eq.filter(e =>
        hasVinculoTipo(e, "CAMINHAO_CARROCERIA", isCarroceriaFleet) ||
        (hasVinculoTipo(e, "CAMINHOES", isCarroceriaFleet) && isCarroceriaFleet(e))
      );
    }
    if (isBasculante) {
      const isBasculanteFleet = (x: any) => x.tipo?.toUpperCase().includes("BASCULANTE") || x.frota?.startsWith("CB");
      return eq.filter(e =>
        hasVinculoTipo(e, "CAMINHAO_BASCULANTE", isBasculanteFleet) ||
        (hasVinculoTipo(e, "CAMINHOES", isBasculanteFleet) && isBasculanteFleet(e))
      );
    }
    if (isComboio) {
      return eq.filter(e => hasVinculoTipo(e, "COMBOIO", x =>
        x.tipo?.toLowerCase().includes("comboio") || /^(CO\d|COMB)/i.test(x.frota || "")
      ));
    }
    if (isCarreta) {
      return eq.filter((e: any) => {
        const tipo = normTxt(e?.tipo || "");
        const frota = normTxt(e?.frota || "");
        const vinculos = Array.isArray(e?.vinculos)
          ? e.vinculos.map((v: any) => normTxt(String(v)))
          : [];

        const isCavaloOuPrancha =
          tipo.includes("CARRETA") ||
          tipo.includes("CAVALO") ||
          tipo.includes("PRANCHA") ||
          tipo.includes("REBOQUE") ||
          frota.startsWith("CM") ||
          frota.startsWith("PR");

        const hasVinculoCarreta = vinculos.some((v: string) => v.includes("CARRETA"));
        return isCavaloOuPrancha || hasVinculoCarreta;
      });
    }
    if (isVeiculo) {
      const veicVinculo = veiculoType === "Van" ? "VEICULO_VAN"
        : veiculoType === "Micro-ônibus" ? "VEICULO_MICROONIBUS"
        : "VEICULO";
      return eq.filter(e =>
        hasVinculoTipo(e, veicVinculo, x =>
          x.tipo?.toUpperCase().includes("VAN") ||
          x.tipo?.toUpperCase().includes("MICRO") ||
          x.tipo?.toUpperCase().includes("VEÍCULO")
        ) || (veicVinculo !== "VEICULO" && hasVinculoTipo(e, "VEICULO", x =>
          x.tipo?.toUpperCase().includes("VAN") || x.tipo?.toUpperCase().includes("MICRO")
        ))
      ).filter(e => {
        if (!veiculoType) return true;
        const tipo = e.tipo?.toLowerCase() ?? "";
        if (veiculoType === "Micro-ônibus") return tipo.includes("micro");
        if (veiculoType === "Van") return tipo === "van" || (tipo.includes("van") && !tipo.includes("micro"));
        return tipo.includes(veiculoType.toLowerCase());
      });
    }
    return eq;
  }, [equipamentos, equipmentType, isFresadora, isBobcat, isRetro, isVibro, isRolo, isUsinaKma,
      isPipa, isEspargidor, isCarroceria, isComboio, isCarreta, isVeiculo,
      attachmentType, roloType, veiculoType]);

  const carretaCavalos = useMemo(() => {
    if (!isCarreta) return [];
    return (filteredFleetForType || []).filter((e: any) => {
      const tipo = normTxt(e?.tipo || "");
      const frota = normTxt(e?.frota || "");
      return frota.startsWith("CM") || tipo.includes("CAVALO");
    });
  }, [filteredFleetForType, isCarreta]);

  const carretaPranchas = useMemo(() => {
    if (!isCarreta) return [];
    return (filteredFleetForType || []).filter((e: any) => {
      const tipo = normTxt(e?.tipo || "");
      const frota = normTxt(e?.frota || "");
      return frota.startsWith("PR") || tipo.includes("PRANCHA") || tipo.includes("REBOQUE");
    });
  }, [filteredFleetForType, isCarreta]);

  // Guarda final anti-vazamento no UI: reforça filtro de frota por subtipo de caminhão
  const fleetOptionsStrict = useMemo(() => {
    const base = (isCarreta ? carretaCavalos : filteredFleetForType) || [];
    if (!isCaminhoes) return base;

    const subtipo = caminhaoTipoNorm || equipmentTypeNorm;
    const matches = (e: any, tipoKey: string, prefixo: string) => {
      const tipo = normTxt(e?.tipo || "");
      const frota = normTxt(e?.frota || "");
      return tipo.includes(tipoKey) || frota.startsWith(prefixo);
    };

    if (subtipo.includes("BASCULANTE")) return base.filter((e: any) => matches(e, "BASCULANTE", "CB"));
    if (subtipo.includes("PIPA")) return base.filter((e: any) => matches(e, "PIPA", "CP"));
    if (subtipo.includes("ESPARGIDOR")) return base.filter((e: any) => matches(e, "ESPARGIDOR", "CE"));
    if (subtipo.includes("CARROCERIA")) return base.filter((e: any) => matches(e, "CARROCERIA", "CC"));
    if (subtipo.includes("COMBOIO")) return base.filter((e: any) => matches(e, "COMBOIO", "CO"));

    return base;
  }, [isCarreta, carretaCavalos, filteredFleetForType, isCaminhoes, caminhaoTipoNorm, equipmentTypeNorm]);

  // Referência por frota e data de trabalho. Não usar o último envio global: um diário atrasado
  // deve ser confrontado também com o lançamento posterior.
  const { data: meterHistory = [], isFetching: loadingMeterHistory, isError: meterHistoryError, refetch: refreshMeterHistory } = useQuery<MeterDiary[]>({
    queryKey: ["diary-meter-history", effectiveCompanyId, selectedFleet, date, isOnline],
    enabled: isOnline && !!selectedFleet && !!date && !!effectiveCompanyId,
    queryFn: async () => {
      const select = "id,equipment_fleet,date,period,created_at,status,is_auto,meter_initial,meter_final,odometer_initial,odometer_final";
      const base = () => (supabase as any).from("equipment_diaries").select(select)
        .eq("company_id", effectiveCompanyId).eq("equipment_fleet", selectedFleet).eq("status", "enviado");
      const [before, after] = await Promise.all([
        base().lte("date", date).order("date", { ascending: false }).order("created_at", { ascending: false }).limit(60),
        base().gte("date", date).order("date", { ascending: true }).order("created_at", { ascending: true }).limit(60),
      ]);
      if (before.error || after.error) throw before.error || after.error;
      return [...new Map([...(before.data || []), ...(after.data || [])].map((r: MeterDiary) => [r.id, r])).values()] as MeterDiary[];
    },
    staleTime: 0,
  });
  const parseMeter = (value: string): number | null => value.trim() ? Number(value.replace(",", ".")) : null;
  const meterAssessment = selectedFleet && date ? assessMeter(meterHistory, {
    fleet: selectedFleet, date, period: turno, kind: usesOdometer ? "odometer" : "hourmeter",
    initial: parseMeter(meterInitial), final: parseMeter(meterFinal), excludeId: editId || undefined,
    created_at: meterHistory.find(r => r.id === editId)?.created_at,
  }) : null;
  useEffect(() => {
    if (!isEditMode && isOnline && !meterInitial && !loadingMeterHistory && !meterHistoryError && meterAssessment?.previous) {
      setMeterInitial(String(meterAssessment.previous.final));
    }
  }, [selectedFleet, date, turno, isEditMode, isOnline, loadingMeterHistory, meterHistoryError, meterAssessment?.previous?.final]);
  useEffect(() => {
    if (!isEditMode && isModoSimples && meterInitial && !meterFinal) setMeterFinal(meterInitial);
  }, [isEditMode, isModoSimples, meterInitial, meterFinal]);
  const changeMeterInitial = (value: string) => {
    if (isModoSimples && (!meterFinal || meterFinal === meterInitial)) setMeterFinal(value);
    setMeterInitial(value);
    setFleetPhysicallyChecked(false);
  };
  const { data: candidateRows = [] } = useQuery<MeterDiary[]>({
    queryKey: ["diary-meter-candidates", effectiveCompanyId, date, selectedFleet, meterInitial, usesOdometer],
    enabled: isOnline && !!effectiveCompanyId && !!date && !!selectedFleet && !!meterAssessment?.issue && !!meterInitial,
    queryFn: async () => {
      const fleets = fleetOptionsStrict.map((e: any) => e.frota).filter(Boolean);
      if (!fleets.length) return [];
      const { data, error } = await (supabase as any).from("equipment_diaries")
        .select("id,equipment_fleet,date,period,created_at,status,is_auto,meter_initial,meter_final,odometer_initial,odometer_final")
        .eq("company_id", effectiveCompanyId).eq("status", "enviado")
        .in("equipment_fleet", fleets).lte("date", date)
        .order("date", { ascending: false }).limit(500);
      if (error) throw error;
      return data || [];
    },
  });
  const fleetSuggestions = meterAssessment?.issue && meterInitial ? suggestFleet(candidateRows, {
    fleet: selectedFleet, date, period: turno, kind: usesOdometer ? "odometer" : "hourmeter",
    initial: parseMeter(meterInitial),
  }, fleetOptionsStrict.map((e: any) => e.frota)) : [];
  const selectedEquipment = (equipamentos as any[]).find(e => e.frota === selectedFleet && e.company_id === effectiveCompanyId);
  const meterNotice = selectedFleet && (
    <div className="rounded-lg border border-border bg-card p-3 text-sm space-y-2" role="status">
      <p className="font-medium">Conferência de {usesOdometer ? "odômetro" : "horímetro"} — {selectedFleet}{selectedEquipment?.placa ? ` · Placa ${selectedEquipment.placa}` : " · confira o código físico da frota"}</p>
      {!isOnline ? <p>Offline: confira a frota e a leitura física. A sequência será conferida após a sincronização.</p> :
      loadingMeterHistory ? <p>Buscando a última leitura...</p> : meterHistoryError ?
        <p className="text-destructive">Não foi possível conferir a leitura. Tente novamente com conexão.</p> :
        <p>Último final conhecido: <strong>{meterAssessment?.previous?.final ?? "sem histórico"}</strong>{meterAssessment?.previous && ` em ${meterAssessment.previous.date} (${meterAssessment.previous.period || "sem turno"})`}. Confirme no painel do equipamento.</p>}
      {meterAssessment?.issue && !loadingMeterHistory && isOnline && <>
        <p className="text-amber-700 font-medium">⚠️ Leitura divergente: esperado {meterAssessment.issue.expected ?? "—"}; informado {meterAssessment.issue.actual ?? "—"}. Confira frota, placa e leitura física.</p>
        {fleetSuggestions.length > 0 && <p>Frota(s) com leitura compatível (apenas sugestão): {fleetSuggestions.map(f =>
          <button key={f} type="button" className="underline mr-2 font-semibold" onClick={() => { setSelectedFleet(f); setMeterReason(""); setFleetPhysicallyChecked(false); }}>{f}</button>
        )}</p>}
        <label className="flex items-center gap-2"><Checkbox checked={fleetPhysicallyChecked} onCheckedChange={checked => setFleetPhysicallyChecked(checked === true)} />Conferi o código/placa no equipamento e a leitura no painel</label>
        <Field label="Justificativa para enviar com divergência *">
          <Textarea value={meterReason} onChange={e => setMeterReason(e.target.value)} placeholder="Confira o painel e explique o motivo da diferença" />
        </Field>
      </>}
    </div>
  );

  // staticFleetList e useStaticFleet removidos — fonte única agora é filteredFleetForType

  const getOperatorList = () => {
    const list = (() => {
      if (isFresadora) return operadoresFresa;
      if (isBobcat) return operadoresBobcat?.length > 0 ? operadoresBobcat : funcionariosForType;
      if (isRetro) return operadoresRetro?.length > 0 ? operadoresRetro : funcionariosForType;
      if (isUsinaKma) return funcionariosForType;
      if (isTruck) return motoristas?.length > 0 ? motoristas : funcionariosForType;
      return funcionariosForType;
    })();
    return list || [];
  };

  const resolvePreopChecklistByKey = async () => {
    if (isEditMode) return null;
    if (!selectedFleet || !date || !turno) return null;
    const companyId = profile?.company_id;
    if (!companyId) return null;

    try {
      const normalizedFleet = selectedFleet.trim().toUpperCase();

      // HOTFIX OPERACIONAL:
      // Vincular APENAS por chave exata (empresa + frota + data + período)
      // para evitar associação indevida entre dias diferentes.
      const { data: exact } = await (supabase as any)
        .from("equipment_preop_checklists")
        .select("id, submitted_at, date, period, diary_id")
        .eq("company_id", companyId)
        .eq("equipment_fleet", normalizedFleet)
        .eq("date", date)
        .eq("period", turno)
        .is("anulado_em", null)
        .order("submitted_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      return exact || null;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadExistingPreopChecklist = async () => {
      if (isEditMode) return;
      if (!selectedFleet || !date) return;

      const preop = await resolvePreopChecklistByKey();
      if (!preop || cancelled) {
        if (!cancelled) {
          setPreopChecklistId(null);
          setChecklistSubmittedAt(null);
        }
        return;
      }

      setPreopChecklistId(preop.id);
      setChecklistSubmittedAt(preop.submitted_at || null);

      // Se ainda não há respostas carregadas, buscar itens do checklist pré-op para manter round-trip
      if ((checklistResults || []).length === 0) {
        try {
          const { data: preopRows } = await (supabase as any)
            .from("equipment_preop_checklist_entries")
            .select("item_id, status, observation, photo_url")
            .eq("preop_checklist_id", preop.id);

          if (!cancelled && Array.isArray(preopRows) && preopRows.length > 0) {
            const mapped = preopRows.map((row: any) => ({
              itemId: row.item_id,
              itemName: "",
              status: row.status,
              observation: row.observation || "",
              photoFile: null,
              photoPreview: row.photo_url || null,
            }));
            setChecklistResults(mapped);
          }
        } catch {
          // Sem impacto de fluxo se não conseguir carregar os itens
        }
      }
    };

    loadExistingPreopChecklist();
    return () => {
      cancelled = true;
    };
  }, [isEditMode, selectedFleet, date, turno, profile?.company_id]);

  const materializePreopChecklistOnDiary = async (
    diaryId: string,
    companyId: string | null,
    preopId: string,
    fallbackSubmittedAt?: string | null,
  ) => {
    const { data: preopRows, error: preopRowsErr } = await (supabase as any)
      .from("equipment_preop_checklist_entries")
      .select("item_id, status, observation, photo_url")
      .eq("preop_checklist_id", preopId);

    if (preopRowsErr) throw preopRowsErr;

    if (Array.isArray(preopRows) && preopRows.length > 0) {
      await supabase.from("checklist_entries").delete().eq("diary_id", diaryId);
      const rows = preopRows.map((r: any) => ({
        diary_id: diaryId,
        item_id: r.item_id,
        status: r.status,
        observation: r.observation || null,
        photo_url: r.photo_url || null,
        company_id: companyId,
      }));
      const dedupedRows = Array.from(
        new Map(rows.map((row: any) => [String(row.item_id), row])).values(),
      );
      const { error: insertErr } = await (supabase as any)
        .from("checklist_entries")
        .upsert(dedupedRows, { onConflict: "diary_id,item_id" });
      if (insertErr) throw insertErr;
    }

    const submittedAt = fallbackSubmittedAt || checklistSubmittedAt || new Date().toISOString();

    await Promise.all([
      (supabase as any)
        .from("equipment_preop_checklists")
        .update({ diary_id: diaryId })
        .eq("id", preopId),
      (supabase as any)
        .from("equipment_diaries")
        .update({ checklist_submitted_at: submittedAt, preop_checklist_id: preopId })
        .eq("id", diaryId),
    ]);

    setChecklistSubmittedAt(submittedAt);
  };

  const handleSave = async (isDraft = false) => {
    // Proteção contra double-submit (cliques rápidos antes do React re-renderizar)
    if (savingRef.current) return;
    savingRef.current = true;
    const cancelSave = () => { savingRef.current = false; };

    // === VALIDAÇÕES OBRIGATÓRIAS ===

    // 1. Data e Frota
    if (!selectedFleet || !date) {
      toast({ title: "Campos obrigatórios", description: "Selecione o equipamento e data.", variant: "destructive" });
      return cancelSave();
    }

    // 2. Status obrigatório
    if (!workStatus && !isDraft) {
      toast({ title: "⚠️ Status obrigatório", description: "Selecione o status do equipamento (Trabalhando, Folga, etc.).", variant: "destructive" });
      return cancelSave();
    }

    // 3. OGS obrigatório (exceto Base/Pátio Central, Comboio e Carreta — atendem múltiplas obras)
    if (!isPatioMode && !isComboio && !isCarreta && !isModoSimples && !ogsNumber && !isDraft) {
      toast({ title: "⚠️ OGS obrigatória", description: "Selecione a OGS (obra) antes de enviar.", variant: "destructive" });
      return cancelSave();
    }

    // 4. Checklist para Caminhão Basculante: obrigatório para controle,
    // mas NÃO pode bloquear o envio do diário (apenas alerta).
    if (isBasculante && !isDraft && !checklistSubmittedAt) {
      toast({
        title: "⚠️ Checklist pendente",
        description: "Diário será enviado sem checklist pré-op vinculado. Faça o checklist para regularizar e permitir cobrança no relatório.",
      });
    }

    // 5. Horímetro/Odômetro obrigatório em qualquer lançamento
    if (!isDraft) {
      const iniRaw = String(meterInitial || "").trim();
      const fimRaw = String(meterFinal || "").trim();
      if (!iniRaw) {
        toast({ title: `⚠️ ${meterLabel} obrigatório`, description: `Informe o ${meterLabel} Inicial antes de enviar.`, variant: "destructive" });
        return cancelSave();
      }
      if (!fimRaw) {
        toast({ title: `⚠️ ${meterLabel} obrigatório`, description: `Informe o ${meterLabel} Final antes de enviar.`, variant: "destructive" });
        return cancelSave();
      }
      const initialNumber = Number(iniRaw.replace(",", "."));
      const finalNumber = Number(fimRaw.replace(",", "."));
      if (!Number.isFinite(initialNumber) || !Number.isFinite(finalNumber) || initialNumber < 0 || finalNumber < initialNumber) {
        toast({ title: `⚠️ ${meterLabel} inválido`, description: "Use números não negativos; o final não pode ser menor que o inicial.", variant: "destructive" });
        return cancelSave();
      }
    }

    // Lançamento retroativo (fora das 72h): justificativa obrigatória, nunca bloqueia o lançamento
    if (isRetroactiveEntry && !isDraft && retroJustification.trim().length < 10) {
      toast({ title: "⚠️ Justificativa do retroativo", description: "Informe o motivo do lançamento fora do prazo (mín. 10 caracteres).", variant: "destructive" });
      return cancelSave();
    }

    // 6. Status Manutenção exige apenas observação (medidores opcionais)
    if (isStatusManutencao && !isPatioMode && !isDraft) {
      if (!observations.trim()) {
        toast({ title: "⚠️ Observação obrigatória", description: "Para status Manutenção, descreva o problema em Observações.", variant: "destructive" });
        return cancelSave();
      }
    }

    // 6. Coerência: horímetro final não pode ser menor que inicial
    if (horimeterError && !isDraft) {
      toast({ title: `${meterLabel} inválido`, description: horimeterError, variant: "destructive" });
      return cancelSave();
    }

    // 6. Apontamentos obrigatórios quando horímetro avançou
    const hasHorProgress = meterInitial && meterFinal && toNVal(meterFinal) > toNVal(meterInitial);
    const hasTimeEntriesType = isFresadora || isRolo || isBobcat || isRetro || isVibro || isUsinaKma || isCaminhoes || isComboio || isVeiculo;
    if (hasTimeEntriesType && !isDraft && workStatus === "Trabalhando") {
      const firstEntry = timeEntries[0];
      if (!firstEntry || firstEntry.activity !== "Check e Preparação") {
        toast({
          title: "⚠️ Ordem obrigatória do apontamento",
          description: "A 1ª atividade do turno deve ser 'Check e Preparação'.",
          variant: "destructive",
        });
        return cancelSave();
      }
    }
    if (hasHorProgress && hasTimeEntriesType && !isDraft && workStatus === "Trabalhando") {
      const validEntries = timeEntries.filter(t => t.startTime && t.activity);
      const partialEntries = timeEntries.filter(t => (t.startTime || t.activity) && !(t.startTime && t.activity));
      if (validEntries.length === 0) {
        toast({ title: "⚠️ Apontamentos obrigatórios", description: `Horímetro avançou ${horasTrabalhadas}h — preencha pelo menos 1 apontamento de horas antes de enviar.`, variant: "destructive" });
        return cancelSave();
      }
      // Avisar se há apontamentos incompletos que serão ignorados
      if (partialEntries.length > 0) {
        const confirmSave = window.confirm(
          `⚠️ Atenção: ${partialEntries.length} apontamento(s) estão incompletos (sem horário ou sem atividade) e serão DESCARTADOS.\n\nDeseja continuar mesmo assim?`
        );
        if (!confirmSave) return cancelSave();
      }
    }
    // Carreta: exige pelo menos 1 apontamento de transporte
    if (isCarreta && !isDraft) {
      const validEntries = timeEntries.filter(t => t.startTime && t.activity);
      const partialEntries = timeEntries.filter(t => (t.startTime || t.activity) && !(t.startTime && t.activity));
      if (validEntries.length === 0) {
        toast({ title: "⚠️ Apontamentos obrigatórios", description: "Preencha pelo menos 1 apontamento de transporte com horário e atividade antes de enviar.", variant: "destructive" });
        return cancelSave();
      }
      // Avisar se há apontamentos incompletos que serão ignorados
      if (partialEntries.length > 0) {
        const confirmSave = window.confirm(
          `⚠️ Atenção: ${partialEntries.length} apontamento(s) estão incompletos (sem horário ou sem atividade) e serão DESCARTADOS.\n\nDeseja continuar mesmo assim?`
        );
        if (!confirmSave) return cancelSave();
      }
    }
    // Fresadora: área de produção obrigatória quando Trabalhando
    if (isFresadora && !isDraft && workStatus === "Trabalhando") {
      const validAreas = productionAreas.filter(a => a.comp || a.larg);
      if (validAreas.length === 0) {
        toast({ title: "⚠️ Produção obrigatória", description: "Preencha pelo menos 1 área de fresagem (comprimento e largura) antes de enviar.", variant: "destructive" });
        return cancelSave();
      }
    }
    // Fresadora: espessura em CENTÍMETROS. Zero/vazia não vale; abaixo de 1 cm só em microfresagem (regra do Anderson, 11/12/2026)
    if (isFresadora && !isDraft) {
      const espDe = (a: ProductionArea) => Number(String(a.esp || "").replace(",", "."));
      const frentes = productionAreas.filter(a => a.comp || a.larg);
      if (frentes.some(a => !(espDe(a) > 0))) {
        toast({ title: "⚠️ Espessura obrigatória", description: "Informe a espessura fresada em CENTÍMETROS em todas as frentes (ex.: 5 para 5 cm).", variant: "destructive" });
        return cancelSave();
      }
      const finas = frentes.filter(a => espDe(a) < 1).map(a => String(a.esp).replace(".", ","));
      if (finas.length > 0) {
        const ehMicro = window.confirm(
          `⚠️ Espessura abaixo de 1 cm: ${finas.join(" / ")} cm.\n\nA espessura é em CENTÍMETROS: 5 cm se escreve 5 (não 0,05).\n\nAbaixo de 1 cm só existe em MICROFRESAGEM. Este lançamento é microfresagem?\n\nOK = sim, é microfresagem · Cancelar = vou corrigir`
        );
        if (!ehMicro) return cancelSave();
      }
    }
    if (!session?.user?.id) {
      toast({ title: "Sessão expirada", description: "Faça login novamente.", variant: "destructive" });
      navigate("/");
      return cancelSave();
    }

    const normalizedSelectedFleet = selectedFleet.trim().toUpperCase();

    // Evita salvar com um histórico que mudou enquanto o operador preenchia a tela.
    let saveMeterIssue = meterAssessment?.issue || null;
    if (isOnline && !isDraft) {
      const latest = await refreshMeterHistory();
      if (latest.error || !latest.data) {
        toast({ title: "Conferência indisponível", description: "Não foi possível consultar o último medidor. Tente novamente.", variant: "destructive" });
        return cancelSave();
      }
      const check = assessMeter(latest.data, {
        fleet: normalizedSelectedFleet, date, period: turno, kind: usesOdometer ? "odometer" : "hourmeter",
        initial: parseMeter(meterInitial), final: parseMeter(meterFinal), excludeId: editId || undefined,
        created_at: latest.data.find(r => r.id === editId)?.created_at,
      });
      saveMeterIssue = check.issue;
      if (check.issue?.type === "invalid") {
        toast({ title: "Medidor inválido", description: "Informe valores numéricos válidos e final maior ou igual ao inicial.", variant: "destructive" });
        return cancelSave();
      }
      if (check.issue && meterReason.trim().length < 10) {
        toast({ title: "Leitura divergente", description: "Confira a frota e informe uma justificativa de pelo menos 10 caracteres.", variant: "destructive" });
        return cancelSave();
      }
      if (check.issue && !fleetPhysicallyChecked) {
        toast({ title: "Confirme a frota", description: "Confira o código ou placa no equipamento antes de enviar uma leitura divergente.", variant: "destructive" });
        return cancelSave();
      }
    }

    let linkedPreopChecklistId = preopChecklistId;

    // Segurança operacional: nunca vincular checklist de data/período/frota diferentes.
    if (!isDraft && linkedPreopChecklistId) {
      try {
        const { data: preopHeader } = await (supabase as any)
          .from("equipment_preop_checklists")
          .select("id, equipment_fleet, date, period")
          .eq("id", linkedPreopChecklistId)
          .maybeSingle();

        const isSameKey = Boolean(
          preopHeader?.id &&
          String(preopHeader.equipment_fleet || "").trim().toUpperCase() === normalizedSelectedFleet &&
          preopHeader.date === date &&
          preopHeader.period === turno,
        );

        if (!isSameKey) {
          linkedPreopChecklistId = null;
          setPreopChecklistId(null);
          setChecklistSubmittedAt(null);
          toast({
            title: "Checklist não vinculado automaticamente",
            description: "Foi detectado checklist de outra data/período. O diário seguirá sem vínculo para não travar a operação.",
          });
        }
      } catch {
        linkedPreopChecklistId = null;
      }
    }

    if (!isDraft && !linkedPreopChecklistId) {
      const foundPreop = await resolvePreopChecklistByKey();
      if (foundPreop?.id) {
        linkedPreopChecklistId = foundPreop.id;
        setPreopChecklistId(foundPreop.id);
        if (foundPreop.submitted_at) setChecklistSubmittedAt((prev) => prev || foundPreop.submitted_at);
      }
    }

    const diaryPayload: any = {
      equipment_fleet: normalizedSelectedFleet,
      equipment_type: equipmentType,
      date,
      operator_name: operator || null,
      operator_solo: isFresadora ? (operatorSolo || null) : (isUsinaKma ? (operator2 || null) : null),
      period: turno,
      fuel_liters: fueling.liters ? Number(String(fueling.liters).replace(",", ".")) : null,
      fuel_type: fueling.fuelType || null,
      fuel_meter: fueling.fuelMeter ? Number(String(fueling.fuelMeter).replace(",", ".")) : null,
      work_status: workStatus || null,
      ogs_number: isCarreta ? null : (ogsNumber === "BASE / PÁTIO CENTRAL" ? null : (ogsNumber || null)),
      client_name: isCarreta ? null : (clientName || null),
      observations: isPatioMode && workStatus === "Manutenção"
        ? `[MANUTENÇÃO] ${motivoManutencao}${previsaoLiberacao ? ` | Previsão: ${previsaoLiberacao}` : ""}`.trim()
        : workStatus === "Cancelou" && cancelouMotivo.trim()
        ? `[CANCELOU: ${cancelouMotivo.trim()}]`
        : (observations || null),
      location_address: isPatioMode ? "BASE / PÁTIO CENTRAL" : (isCarreta ? null : (locationAddress || null)),
      // effectiveCompanyId tem fallback da Fremix — evita company_id null corrompendo o registro
      company_id: effectiveCompanyId || null,
      user_id: session.user.id,
      created_by: session.user.id,
      fresagem_type: isRolo ? roloType : (isVeiculo ? veiculoType : (isCaminhoes ? caminhaoTipo : null)),
      attachment_type: isCarreta ? (prancha || null) : (attachmentType || null),
      status: isDraft ? "rascunho" : "enviado",
      fotos_perfil: Object.keys(fotosPerfilUrls).length > 0 ? fotosPerfilUrls : null,
      ...(linkedPreopChecklistId ? { preop_checklist_id: linkedPreopChecklistId } : {}),
      // Preservar checklist_submitted_at se já foi enviado
      ...(checklistSubmittedAt ? { checklist_submitted_at: checklistSubmittedAt } : {}),
    };
    if (!isDraft && isRetroactiveEntry && retroJustification.trim()) {
      diaryPayload.observations = `${diaryPayload.observations || ""}\n[RETROATIVO: ${retroJustification.trim()}]`.trim();
    }
    if (!isDraft && saveMeterIssue && meterReason.trim()) {
      diaryPayload.observations = `${diaryPayload.observations || ""}\n[Conferência do medidor: ${meterReason.trim()}]`.trim();
    }

    if (usesOdometer) {
      const toNDB = (v: string) => v ? Number(v.replace(",", ".")) : null;
      diaryPayload.odometer_initial = toNDB(meterInitial);
      diaryPayload.odometer_final = toNDB(meterFinal);
    } else {
      const toNDB = (v: string) => v ? Number(v.replace(",", ".")) : null;
      diaryPayload.meter_initial = toNDB(meterInitial);
      diaryPayload.meter_final = toNDB(meterFinal);
    }

    const transportesCarreta = timeEntries.filter((t) => t.activity === "Transporte");
    const idxKmOrigemPendente = isCarreta
      ? transportesCarreta.findIndex((t) => requiresRodoviaKm(t.origin) && !String(t.originKm || "").trim())
      : -1;
    if (idxKmOrigemPendente >= 0) {
      toast({
        title: "⚠️ KM da origem obrigatório",
        description: `No apontamento de transporte #${idxKmOrigemPendente + 1}, preencha o KM da origem para a OGS ${OGS_RODOVIA_KM_REQUIRED}.`,
        variant: "destructive",
      });
      return cancelSave();
    }

    const idxKmDestinoPendente = isCarreta
      ? transportesCarreta.findIndex((t) => requiresRodoviaKm(t.destination) && !String(t.destinationKm || "").trim())
      : -1;
    if (idxKmDestinoPendente >= 0) {
      toast({
        title: "⚠️ KM do destino obrigatório",
        description: `No apontamento de transporte #${idxKmDestinoPendente + 1}, preencha o KM do destino para a OGS ${OGS_RODOVIA_KM_REQUIRED}.`,
        variant: "destructive",
      });
      return cancelSave();
    }

    const idxOrigemEnderecoPendente = isCarreta
      ? transportesCarreta.findIndex((t) => {
          const num = extractOgsNumberFromLocation(t.origin);
          if (!num || num === "BASE" || t.origin === "__OUTROS__") return false;
          const options = ogsAddressesByNumber[num] || [];
          return options.length > 1 && !String(t.originAddress || "").trim();
        })
      : -1;
    if (idxOrigemEnderecoPendente >= 0) {
      toast({
        title: "⚠️ Endereço da origem obrigatório",
        description: `No apontamento de transporte #${idxOrigemEnderecoPendente + 1}, selecione a rodovia/endereço da origem.`,
        variant: "destructive",
      });
      return cancelSave();
    }

    const idxDestinoEnderecoPendente = isCarreta
      ? transportesCarreta.findIndex((t) => {
          const num = extractOgsNumberFromLocation(t.destination);
          if (!num || num === "BASE" || t.destination === "__OUTROS__") return false;
          const options = ogsAddressesByNumber[num] || [];
          return options.length > 1 && !String(t.destinationAddress || "").trim();
        })
      : -1;
    if (idxDestinoEnderecoPendente >= 0) {
      toast({
        title: "⚠️ Endereço do destino obrigatório",
        description: `No apontamento de transporte #${idxDestinoEnderecoPendente + 1}, selecione a rodovia/endereço do destino.`,
        variant: "destructive",
      });
      return cancelSave();
    }

    if (!isOnline) {
      if (isEditMode) {
        toast({
          title: "Edição offline indisponível",
          description: "Conecte-se à internet para editar um lançamento existente.",
          variant: "destructive",
        });
        return cancelSave();
      }

      await saveDiaryOffline(
        {
          diaryPayload,
          selectedFleet: normalizedSelectedFleet,
          attachmentType,
          attachmentId,
          date,
          normalizedSelectedFleet,
          timeEntries,
          kmaEntries,
          kmaOperation,
          productionAreas,
          bits,
          checklistResults,
          tankSupplies,
          comboioSaldoInicial,
          comboioFornecedor,
          comboioRefuels,
          meta: {
            isDraft,
            isComboio,
            isCarreta,
            isPipa,
            isEspargidor,
            isBobcat,
            isRetro,
            isFresadora,
            isUsinaKma,
            hasChecklist,
          },
        },
        equipmentType,
      );

      toast({
        title: "Lançamento salvo offline ✅",
        description: "Será sincronizado quando a internet voltar.",
      });
      goBack();
      return cancelSave();
    }

    setSaving(true);
    try {

      let diary: any = null;
      let error: any = null;

      if (isEditMode && editId) {
        // Permissão de edição governada pela RLS no backend.
        // Frontend não deve restringir por user_id para evitar bloqueio indevido
        // em registros legados e lançamentos vinculados ao encarregado/responsável.
        const { data: updatedDiary, error: updateError } = await (supabase as any)
          .from("equipment_diaries")
          .update(diaryPayload)
          .eq("id", editId)
          .select("id,date,user_id,created_by")
          .maybeSingle();

        diary = updatedDiary;
        error = updateError;

        // Evita falso positivo de "enviado com sucesso" quando nenhuma linha foi atualizada.
        if (!diary && !error) {
          throw new Error("Você não tem permissão para editar este lançamento.");
        }
      } else if (savedDiaryId) {
        // Checklist já criou um diário temporário — atualizar ele com o payload completo
        const { data: updatedDiary, error: updateError } = await (supabase as any)
          .from("equipment_diaries")
          .update(diaryPayload)
          .eq("id", savedDiaryId)
          .select()
          .maybeSingle();
        diary = updatedDiary || { id: savedDiaryId };
        error = updateError;
      } else {
        const duplicateQuery = (supabase as any)
          .from("equipment_diaries")
          .select("id")
          .eq("equipment_fleet", normalizedSelectedFleet)
          .eq("date", date)
          .eq("period", turno)
          .limit(1);

        if (diaryPayload.company_id) {
          duplicateQuery.eq("company_id", diaryPayload.company_id);
        } else {
          duplicateQuery.is("company_id", null);
        }

        const { data: existingDiaries, error: duplicateError } = await duplicateQuery;
        if (duplicateError) throw duplicateError;

        if ((existingDiaries || []).length > 0) {
          const [year, month, day] = date.split("-");
          const dateLabel = year && month && day ? `${day}/${month}/${year}` : date;
          const periodLabel = turno === "diurno" ? "diurno" : "noturno";
          const confirmDuplicate = window.confirm(
            `Já existe um lançamento para ${normalizedSelectedFleet} em ${dateLabel} (${periodLabel}). Deseja continuar e criar um segundo lançamento?`
          );
          if (!confirmDuplicate) return cancelSave();
        }

        const { data: insertedDiary, error: insertError } = await supabase
          .from("equipment_diaries")
          .insert(diaryPayload)
          .select()
          .single();
        diary = insertedDiary;
        error = insertError;
      }

      if (error) throw error;
      if (!diary?.id) throw new Error("Não foi possível salvar o diário.");

      // Vincular checklist pré-op separado (médio prazo) e materializar no modelo legado
      if (!isDraft && linkedPreopChecklistId) {
        await materializePreopChecklistOnDiary(
          diary.id,
          effectiveCompanyId || null,
          linkedPreopChecklistId,
          checklistSubmittedAt,
        );
      }

      // Upload fotos de perfil (só as que foram selecionadas como File)
      const slots = ["frente", "lado_direito", "traseira", "lado_esquerdo"] as const;
      const novasUrls: FotoPerfilUrls = { ...fotosPerfilUrls };
      const uploadFotos = slots
        .filter(s => fotosPerfil[s] instanceof File)
        .map(async (s) => {
          const url = await uploadFotoPerfil(fotosPerfil[s] as File, s, diary.id);
          if (url) novasUrls[s] = url;
        });
      if (uploadFotos.length > 0) {
        await Promise.all(uploadFotos);
        await (supabase as any).from("equipment_diaries").update({ fotos_perfil: novasUrls }).eq("id", diary.id);
        setFotosPerfilUrls(novasUrls);
        setFotosPerfil({});
      }

      if (isEditMode) {
        await Promise.all([
          supabase.from("equipment_time_entries").delete().eq("diary_id", diary.id),
          supabase.from("kma_calibration_entries").delete().eq("equipment_diary_id", diary.id),
          supabase.from("kma_operations").delete().eq("diary_id", diary.id),
          supabase.from("equipment_production_areas").delete().eq("diary_id", diary.id),
          supabase.from("bit_entries").delete().eq("diary_id", diary.id),
          supabase.from("checklist_entries").delete().eq("diary_id", diary.id),
          supabase.from("truck_tank_supplies").delete().eq("diary_id", diary.id),
          // comboio_equipment_refueling removido — fonte única: abastecimentos
          (supabase as any).from("abastecimentos").delete().eq("diary_id", diary.id),
        ]);
      }

      // Save time entries
      const validTimeEntries = timeEntries.filter((t) => t.startTime && t.activity);
      if (validTimeEntries.length > 0 && diary) {
        const rows = validTimeEntries.map((t) => {
          let description = null;
          if (t.activity === "Manutenção") description = t.maintenanceDetails || null;
          else if (t.activity === "Transporte" && isCarreta) {
            const parts: string[] = [];
            if (t.transportVazio) {
              parts.push("VAZIO");
            } else {
              const equips = [
                t.transportEquip1 === "Outro" ? t.transportEquip1Custom : t.transportEquip1,
                t.transportEquip2 === "Outro" ? t.transportEquip2Custom : t.transportEquip2,
                t.transportEquip3 === "Outro" ? t.transportEquip3Custom : t.transportEquip3,
              ].filter(Boolean);
              if (equips.length > 0) parts.push(equips.join(", "));
            }
            if (t.origin && t.destination && t.origin === t.destination && t.transportInternalDetails) {
              parts.push(`Trecho: ${t.transportInternalDetails}`);
            }
            if (requiresRodoviaKm(t.origin) && String(t.originKm || "").trim()) {
              parts.push(`${KM_ORIGEM_TAG} ${String(t.originKm).trim()}`);
            }
            if (requiresRodoviaKm(t.destination) && String(t.destinationKm || "").trim()) {
              parts.push(`${KM_DESTINO_TAG} ${String(t.destinationKm).trim()}`);
            }
            if (t.destination === "BASE / PÁTIO CENTRAL" && t.returnReason) {
              parts.push(`Retorno: ${t.returnReason}`);
              if (t.returnReason === "Manutenção / Oficina" && t.returnDetails) {
                parts.push(`Detalhe: ${t.returnDetails}`);
              }
            }
            description = parts.length > 0 ? parts.join(" | ") : null;
          } else if (t.activity === "Transporte") {
            const parts: string[] = [];
            if (t.transportObs) parts.push(t.transportObs);
            if (t.destination === "BASE / PÁTIO CENTRAL" && t.returnReason) {
              parts.push(`Retorno: ${t.returnReason}`);
              if (t.returnReason === "Manutenção / Oficina" && t.returnDetails) {
                parts.push(`Detalhe: ${t.returnDetails}`);
              }
            }
            description = parts.length > 0 ? parts.join(" | ") : null;
          }

          return {
            diary_id: diary.id,
            start_time: t.startTime,
            end_time: t.endTime || null,
            activity: t.activity,
            description,
            origin: t.origin === "__OUTROS__"
              ? (t.originCustom || null)
              : composeLocationValue(t.origin, t.originAddress),
            destination: t.destination === "__OUTROS__"
              ? (t.destinationCustom || null)
              : composeLocationValue(t.destination, t.destinationAddress),
            ogs_destination: t.transportOgs || null,
          };
        });
        const { error: entriesErr } = await supabase.from("equipment_time_entries").insert(rows);
        if (entriesErr) {
          console.error("[Apontamentos] Erro ao salvar:", entriesErr);
          throw new Error(`Erro ao salvar apontamentos de horas: ${entriesErr.message}`);
        }

        // FRENTE 2 — Rastreamento de equipamentos transportados por carretas
        // Quando é uma carreta, registrar cada trecho de transporte com equipamento informado
        // na tabela equipamento_transportes para rastreabilidade completa
        if (isCarreta && diary) {
          const transportRows = validTimeEntries.filter(
            (t) => t.activity === "Transporte" && !t.transportVazio && t.origin && t.destination
          );
          for (const t of transportRows) {
            const equipsList = [
              t.transportEquip1 === "Outro" ? t.transportEquip1Custom : t.transportEquip1,
              t.transportEquip2 === "Outro" ? t.transportEquip2Custom : t.transportEquip2,
              t.transportEquip3 === "Outro" ? t.transportEquip3Custom : t.transportEquip3,
            ].filter(Boolean) as string[];

            // Buscar meter/odômetro do diário que está sendo salvo
            const lastMeter = typeof meterFinal === "string"
              ? parseFloat(meterFinal.replace(",", ".")) || null
              : (meterFinal as number | null) ?? null;
            const lastOdom = usesOdometer ? lastMeter : null;
            const lastHorimetro = !usesOdometer ? lastMeter : null;

            const origemDesc = t.origin === "__OUTROS__"
              ? (t.originCustom || t.origin)
              : composeLocationValue(t.origin, t.originAddress);
            const destinoDesc = t.destination === "__OUTROS__"
              ? (t.destinationCustom || t.destination)
              : composeLocationValue(t.destination, t.destinationAddress);

            if (equipsList.length === 0) {
              // Carreta andou vazia ou sem equipamento informado — registra o trecho mesmo assim
              await (supabase as any).from("equipamento_transportes").insert({
                company_id: effectiveCompanyId,
                equipment_fleet: normalizedSelectedFleet,
                equipment_type: equipmentType,
                data: date,
                origem_ogs: t.origin || "000",
                origem_descricao: origemDesc || "",
                destino_ogs: t.destination || "000",
                destino_descricao: destinoDesc || "",
                tipo_transportador: "PROPRIO",
                transportador_nome: normalizedSelectedFleet,
                meter_no_transporte: lastMeter,
                odometer_no_transporte: lastOdom,
                observacoes: "Carreta sem equipamento informado",
                diary_id: diary.id,
                created_by: session.user.id,
              });
            } else {
              // Um registro por equipamento transportado — permite rastrear cada um individualmente
              for (const equipFrota of equipsList) {
                // Buscar id do equipamento pelo frota para manter FK
                const equipRef = equipamentos?.find((e: any) => e.frota === equipFrota || e.frota?.toUpperCase() === equipFrota.toUpperCase());
                await (supabase as any).from("equipamento_transportes").insert({
                  company_id: effectiveCompanyId,
                  equipment_id: equipRef?.id ?? null,
                  equipment_fleet: equipFrota,
                  equipment_type: equipRef?.tipo ?? "",
                  data: date,
                  origem_ogs: t.origin || "000",
                  origem_descricao: origemDesc || "",
                  destino_ogs: t.destination || "000",
                  destino_descricao: destinoDesc || "",
                  tipo_transportador: "PROPRIO",
                  transportador_nome: normalizedSelectedFleet,
                  meter_no_transporte: lastMeter,
                  odometer_no_transporte: lastOdom,
                  observacoes: null,
                  diary_id: diary.id,
                  created_by: session.user.id,
                });
              }
            }
          }
        }
      }

      // Save KMA calibration
      if (isUsinaKma && diary) {
        const validKma = kmaEntries.filter((e) => e.pesoNominal || e.pesoReal);
        for (const entry of validKma) {
          let ticketUrl: string | null = isRemoteUrl(entry.ticketPhotoPreview)
            ? entry.ticketPhotoPreview
            : null;
          if (entry.ticketPhotoFile) {
            const path = `kma-tickets/${diary.id}/tentativa_${entry.tentativa}_${Date.now()}.jpg`;
            const { error: uploadErr } = await supabase.storage
              .from("notas_fiscais")
              .upload(path, entry.ticketPhotoFile, { contentType: "image/jpeg", upsert: true });
            if (!uploadErr) {
              const { data: urlData } = supabase.storage.from("notas_fiscais").getPublicUrl(path);
              ticketUrl = urlData.publicUrl;
            }
          }
          const { error: kmaCalErr } = await supabase.from("kma_calibration_entries").insert({
            company_id: effectiveCompanyId,
            equipment_diary_id: diary.id,
            attempt_number: entry.tentativa,
            nominal_weight_usina: entry.pesoNominal ? Number(String(entry.pesoNominal).replace(",", ".")) : null,
            real_weight_reference: entry.pesoReal ? Number(String(entry.pesoReal).replace(",", ".")) : null,
            truck_tara: entry.tara ? Number(String(entry.tara).replace(",", ".")) : null,
            adjustment_factor: entry.fator ? Number(String(entry.fator).replace(",", ".")) : null,
            ticket_photo_url: ticketUrl,
          });
          if (kmaCalErr) {
            console.error("[KMA] Erro ao salvar calibração:", kmaCalErr);
            throw new Error(`Erro ao salvar calibração KMA: ${kmaCalErr.message}`);
          }
        }
        // Save KMA operations
        const hasKmaOperationData = Boolean(
          kmaOperation.operationType ||
          kmaOperation.capType ||
          kmaOperation.capSupplier ||
          kmaOperation.capQtyTon ||
          kmaOperation.capNfNumber ||
          kmaOperation.filerType ||
          kmaOperation.filerSupplier ||
          kmaOperation.filerQtyTon ||
          kmaOperation.silo1Material ||
          kmaOperation.silo1Qty ||
          kmaOperation.silo2Material ||
          kmaOperation.silo2Qty ||
          kmaOperation.waterLiters ||
          kmaOperation.waterSupplier ||
          kmaOperation.aggregatesSupplier ||
          kmaOperation.totalVolumeMachinedTon
        );
        if (isUsinaKma && diary && hasKmaOperationData) {
          const { error: kmaOpErr } = await supabase.from("kma_operations").insert({
            company_id: effectiveCompanyId,
            diary_id: diary.id,
            operation_type: kmaOperation.operationType,
            cap_type: kmaOperation.capType || null,
            cap_supplier: kmaOperation.capSupplier || null,
            cap_qty_ton: kmaOperation.capQtyTon ? Number(String(kmaOperation.capQtyTon).replace(",", ".")) : null,
            cap_nf_number: kmaOperation.capNfNumber || null,
            filer_type: kmaOperation.filerType || null,
            filer_supplier: kmaOperation.filerSupplier || null,
            filer_qty_ton: kmaOperation.filerQtyTon ? Number(String(kmaOperation.filerQtyTon).replace(",", ".")) : null,
            silo1_material: kmaOperation.silo1Material || null,
            silo1_qty: kmaOperation.silo1Qty ? Number(String(kmaOperation.silo1Qty).replace(",", ".")) : null,
            silo2_material: kmaOperation.silo2Material || null,
            silo2_qty: kmaOperation.silo2Qty ? Number(String(kmaOperation.silo2Qty).replace(",", ".")) : null,
            water_liters: kmaOperation.waterLiters ? Number(String(kmaOperation.waterLiters).replace(",", ".")) : null,
            water_supplier: kmaOperation.waterSupplier || null,
            aggregates_supplier: kmaOperation.aggregatesSupplier || null,
            total_volume_machined_ton: kmaOperation.totalVolumeMachinedTon ? Number(String(kmaOperation.totalVolumeMachinedTon).replace(",", ".")) : null,
          });
          if (kmaOpErr) {
            console.error("[KMA] Erro ao salvar operação:", kmaOpErr);
            throw new Error(`Erro ao salvar operação KMA: ${kmaOpErr.message}`);
          }
        }
      }

      // Save production areas (Fresadora)
      if (isFresadora && diary) {
        const validAreas = productionAreas.filter((a) => a.comp || a.larg);
        if (validAreas.length > 0) {
          const toN = (v: string) => Number((v || "").replace(",", ".")) || 0;
          const rows = validAreas.map((a) => {
            const c = toN(a.comp);
            const l = toN(a.larg);
            const e = toN(a.esp);
            return {
              diary_id: diary.id,
              length_m: a.comp ? c : null,
              width_m: a.larg ? l : null,
              thickness_cm: a.esp ? e : null,
              // m2 e m3 são generated columns — calculadas automaticamente pelo banco
            };
          });
          const { error: areasErr } = await supabase.from("equipment_production_areas").insert(rows);
          if (areasErr) {
            console.error("[Produção] Erro ao salvar áreas:", areasErr);
            throw new Error(`Erro ao salvar áreas de fresagem: ${areasErr.message}`);
          }
        }
      }

      // Save bits (Fresadora)
      if (isFresadora && diary && bits.length > 0) {
        const validBits = bits.filter((b) => b.brand);
        if (validBits.length > 0) {
          const rows = validBits.map((b) => ({
            diary_id: diary.id,
            brand: b.brand,
            quantity: Number(b.quantity) || 0,
            status: b.status,
            horimeter: b.horimeter || null,
          }));
          const { error: bitsErr } = await supabase.from("bit_entries").insert(rows);
          if (bitsErr) console.error("[Bits] Erro ao salvar:", bitsErr);
        }
      }

      // Save Bobcat/Retro attachment
      if ((isBobcat || isRetro) && diary && attachmentType) {
        const attachValue = isBobcat && attachmentId ? `${attachmentType} — ${attachmentId}` : attachmentType;
        await supabase.from("equipment_attachments" as any).insert({
          fleet_id: selectedFleet,
          type: attachValue,
        });
      }

      // Save checklist results (batch insert for stability)
      // Quando há checklist pré-op separado vinculado, os itens já foram materializados no bloco acima
      if (hasChecklist && diary && checklistResults.length > 0 && !linkedPreopChecklistId) {
        const checklistRows: any[] = [];
        for (const cr of checklistResults) {
          let photoUrl: string | null = isRemoteUrl(cr.photoPreview) ? cr.photoPreview : null;
          if (cr.photoFile) {
            try {
              const path = `checklist/${diary.id}/${cr.itemId}_${Date.now()}.jpg`;
              const { error: upErr } = await supabase.storage
                .from("checklist-fotos")
                .upload(path, cr.photoFile, { contentType: "image/jpeg", upsert: true });
              if (!upErr) {
                const { data: urlData } = supabase.storage.from("checklist-fotos").getPublicUrl(path);
                photoUrl = urlData.publicUrl;
              }
            } catch (photoErr) {
              console.warn("[Checklist] Falha no upload da foto, salvando sem foto:", photoErr);
            }
          }
          checklistRows.push({
            diary_id: diary.id,
            item_id: cr.itemId,
            status: cr.status as any,
            observation: cr.observation || null,
            photo_url: photoUrl,
          });
        }
        const dedupedChecklistRows = Array.from(
          new Map(checklistRows.map((row: any) => [String(row.item_id), row])).values(),
        );
        const { error: checklistErr } = await (supabase as any)
          .from("checklist_entries")
          .upsert(dedupedChecklistRows, { onConflict: "diary_id,item_id" });
        if (checklistErr) {
          console.error("[Checklist] Erro ao salvar checklist:", checklistErr);
        }
      }

      // Save truck tank supplies (Pipa / Espargidor)
      if ((isPipa || isEspargidor) && diary) {
        const validSupplies = tankSupplies.filter((s) => s.quantity || s.supplier);
        if (validSupplies.length > 0) {
          const rows = validSupplies.map((s) => ({
            diary_id: diary.id,
            quantity: s.quantity ? Number(s.quantity) : null,
            supplier: s.supplier || null,
            emulsion_type: s.emulsionType || null,
            material_type: isPipa ? "Água" : "Emulsão",
          }));
          await supabase.from("truck_tank_supplies").insert(rows);
        }
      }

      if (isComboio && diary) {
        // Save comboio tank supply info
        if (comboioSaldoInicial || comboioFornecedor) {
          await supabase.from("truck_tank_supplies").insert({
            diary_id: diary.id,
            quantity: comboioSaldoInicial ? Number(comboioSaldoInicial) : null,
            supplier: comboioFornecedor || null,
            material_type: "Diesel",
          });
        }

        // Save comboio refueling entries
        const validRefuels = comboioRefuels.filter((r) => r.fleetFueled || r.litersFueled);
        // Fonte única: salva apenas em abastecimentos (comboio_equipment_refueling foi removido)
        if (validRefuels.length > 0 && !isDraft) {
          const abastRows = validRefuels
            .filter(r => r.fleetFueled && r.litersFueled)
            .map(r => ({
              equipment_fleet: r.fleetFueled,
              equipment_type: r.tipoEquipamento || null,
              data: date,
              hora: r.hora || null,
              litros: Number(r.litersFueled),
              horimetro: r.equipmentMeter ? Number(r.equipmentMeter) : null,
              fonte: "comboio",
              comboio_fleet: normalizedSelectedFleet,
              lubrificado: r.isLubricated,
              lavado: r.isWashed,
              ogs: r.ogsDestination || null,
              diary_id: diary.id,
              company_id: (profile as any)?.company_id || null,
            }));
          if (abastRows.length > 0) {
            await (supabase as any).from("abastecimentos").insert(abastRows);
          }
        }
      }

      // ── Send email for Comboio / Carreta (non-draft only) ──
      if (!isDraft && diary) {
        try {
          let htmlReport: string | null = null;

          if (isComboio) {
            htmlReport = buildComboioEmailReport({
              fleet: normalizedSelectedFleet,
              date,
              operator,
              turno,
              odometerInitial: meterInitial,
              odometerFinal: meterFinal,
              saldoInicial: comboioSaldoInicial,
              fornecedor: comboioFornecedor,
              entries: comboioRefuels,
              observations,
              ogsData,
            });
          } else if (isCarreta) {
            htmlReport = buildCarretaEmailReport({
              fleet: normalizedSelectedFleet,
              prancha: prancha || "",
              date,
              operator,
              turno,
              odometerInitial: meterInitial,
              odometerFinal: meterFinal,
              timeEntries,
              observations,
              ogsData,
            });
          }

          if (htmlReport) {
            const fmtDateEmail = (d: string) => { const [y,m,day] = d.split("-"); return `${day}/${m}/${y}`; };
            const emailSubject = isComboio
              ? `Abastecimento de Equipamentos - ${normalizedSelectedFleet} - ${fmtDateEmail(date)}`
              : `Transporte de Equipamentos - ${normalizedSelectedFleet} - ${fmtDateEmail(date)}`;
            // Sending email
            const { error: emailError } = await supabase.functions.invoke("send-rdo-email", {
              body: { rdo_id: diary.id, html_report: htmlReport, subject: emailSubject },
            });
            if (emailError) {
              console.error("❌ Erro ao enviar e-mail:", emailError);
            } else {
              // Email sent ok
            }
          }
        } catch (emailErr) {
          console.error("❌ Erro ao enviar e-mail:", emailErr);
          // Don't block the flow — email failure shouldn't prevent navigation
        }
      }

      if (!isDraft && diary) {
        const fmtDatePush = (d: string) => {
          const [y, m, day] = d.split("-");
          return `${day}/${m}/${y}`;
        };

        const sendPushByPreference = async (
          preferenceColumn: "notify_diario_carreta" | "notify_diario_equipamento",
          title: string,
          body: string,
        ) => {
          try {
            const { data: { user: currentUser } } = await supabase.auth.getUser();
            if (!currentUser) return;
            const { data: myProfile } = await supabase
              .from("profiles")
              .select("company_id")
              .eq("user_id", currentUser.id)
              .maybeSingle();
            const myCompanyId = (myProfile as any)?.company_id;

            if (!myCompanyId) return;

            const { data: prefs } = await (supabase as any)
              .from("notification_prefs")
              .select("user_id")
              .eq("company_id", myCompanyId)
              .eq(preferenceColumn, true)
              .neq("user_id", currentUser.id);

            const eventType = preferenceColumn === "notify_diario_carreta"
              ? "diario_carreta"
              : "diario_equipamento";

            const { data: targets } = await (supabase as any)
              .from("notification_targets")
              .select("target_user_id")
              .eq("source_user_id", currentUser.id)
              .eq("company_id", myCompanyId)
              .eq("event_type", eventType);

            const allTargetIds = new Set<string>([
              ...((prefs || []).map((p: any) => p.user_id).filter(Boolean)),
              ...((targets || []).map((t: any) => t.target_user_id).filter(Boolean)),
            ]);
            allTargetIds.delete(currentUser.id);

            const pushUrl = diary?.id ? `/visualizar-lancamento/${diary.id}` : "/meus-lancamentos";

            for (const userId of allTargetIds) {
              supabase.functions.invoke("send-push", {
                body: {
                  user_id: userId,
                  title,
                  body,
                  url: pushUrl,
                },
              }).catch(() => {});
            }
          } catch {}
        };

        if (isCarreta) {
          await sendPushByPreference(
            "notify_diario_carreta",
            "🚛 Diário de Carreta enviado",
            `${normalizedSelectedFleet} — ${fmtDatePush(date)}`,
          );
        } else if (isComboio) {
          await sendPushByPreference(
            "notify_diario_equipamento",
            "⛽ Diário de Comboio enviado",
            `${normalizedSelectedFleet} — ${fmtDatePush(date)}`,
          );
        } else {
          await sendPushByPreference(
            "notify_diario_equipamento",
            "🛠️ Diário de Equipamento enviado",
            `${normalizedSelectedFleet} — ${fmtDatePush(date)}`,
          );
        }
      }

      // Se era rascunho e agora foi enviado, atualiza estado
      if (isEditingDraft && !isDraft) setIsEditingDraft(false);

      toast({
        title: isDraft
          ? "📝 Rascunho salvo!"
          : "✅ Diário enviado!",
        description: `Diário para ${normalizedSelectedFleet} ${isDraft ? "salvo como rascunho" : "enviado com sucesso"}.`,
      });

      if (!isDraft && !isEditMode) {
        // Push de confirmação para o próprio operador
        try {
          const { data: { user: currentUser } } = await supabase.auth.getUser();
          if (currentUser) {
            const diaryId = diary?.id;
            const pushUrl = diaryId ? `/visualizar-lancamento/${diaryId}` : "/meus-lancamentos";
            supabase.functions.invoke("send-push", {
              body: {
                user_id: currentUser.id,
                title: "✅ Diário enviado com sucesso",
                body: `${normalizedSelectedFleet} — ${date}`,
                url: pushUrl,
              },
            }).catch(() => {});
          }
        } catch {}
      }

      if (isEditMode) {
        goBack();
      } else {
        navigate("/equipamentos");
      }
    } catch (err: any) {
      const msg = err?.message || "Erro desconhecido";
      if (msg.includes("row-level security") || msg.includes("policy")) {
        toast({ title: "Sem permissão", description: "Contate o administrador.", variant: "destructive" });
      } else {
        toast({ title: "Erro ao salvar", description: msg, variant: "destructive" });
      }
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  const handleGeneratePdf = async () => {
    await generateKmaPdf({ fleet: selectedFleet, date, operator, entries: kmaEntries });
  };

  // Comprime imagem para ~800KB max antes do upload
  async function comprimirImagem(file: File, maxKB = 800): Promise<File> {
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let { width, height } = img;
        // Reduz dimensões se muito grande
        const MAX_DIM = 1920;
        if (width > MAX_DIM || height > MAX_DIM) {
          if (width > height) { height = Math.round(height * MAX_DIM / width); width = MAX_DIM; }
          else { width = Math.round(width * MAX_DIM / height); height = MAX_DIM; }
        }
        canvas.width = width; canvas.height = height;
        canvas.getContext("2d")!.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);
        let quality = 0.82;
        const tryCompress = () => {
          canvas.toBlob((blob) => {
            if (!blob) { resolve(file); return; }
            if (blob.size <= maxKB * 1024 || quality <= 0.4) {
              resolve(new File([blob], file.name, { type: "image/jpeg" }));
            } else {
              quality -= 0.08;
              tryCompress();
            }
          }, "image/jpeg", quality);
        };
        tryCompress();
      };
      img.src = url;
    });
  }

  async function uploadFotoPerfil(file: File, slot: string, diaryId: string): Promise<string | null> {
    const compressed = await comprimirImagem(file);
    const path = `equipamentos/perfil/${diaryId}/${slot}.jpg`;
    const { error } = await supabase.storage.from("sst-fotos").upload(path, compressed, { upsert: true });
    if (error) return null;
    return supabase.storage.from("sst-fotos").getPublicUrl(path).data.publicUrl;
  }

  async function uploadOcorrenciaFoto(file: File): Promise<string | null> {
    const path = `equipamentos/ocorrencias/${Date.now()}.jpg`;
    const { error } = await supabase.storage.from("sst-fotos").upload(path, file, { upsert: true });
    if (error) return null;
    return supabase.storage.from("sst-fotos").getPublicUrl(path).data.publicUrl;
  }

  async function salvarOcorrencia() {
    if (!ocorrTitulo.trim()) {
      toast({ title: "Informe o que aconteceu", variant: "destructive" });
      return;
    }
    if (!selectedFleet) {
      toast({ title: "Selecione o equipamento primeiro", variant: "destructive" });
      return;
    }
    setSalvandoOcorrencia(true);
    try {
      // Buscar o equipamento_id a partir da frota
      const { data: equip } = await (supabase as any)
        .from("equipamentos")
        .select("id, frota, nome, tipo")
        .eq("frota", selectedFleet.trim().toUpperCase())
        .eq("company_id", profile?.company_id || currentCompanyId())
        .maybeSingle();

      let fotoUrl = null;
      if (ocorrFoto) fotoUrl = await uploadOcorrenciaFoto(ocorrFoto);

      const { error } = await (supabase as any).from("equipamentos_ocorrencias").insert({
        equipamento_id: equip?.id || null,
        company_id: profile?.company_id || null,
        frota: selectedFleet.trim().toUpperCase(),
        titulo: ocorrTitulo.trim(),
        descricao: ocorrDescricao.trim() || null,
        tipo: ocorrTipo,
        prioridade: ocorrPrioridade,
        status: "ABERTA",
        origem: "diario",
        solicitante_nome: profile?.nome_completo || profile?.email || "",
        solicitante_perfil: profile?.perfil || "",
        foto_url: fotoUrl,
        created_by: profile?.user_id,
      });

      if (!error) {
        toast({ title: "Ocorrência registrada!", description: "A equipe de manutenção foi notificada." });
        setShowOcorrenciaModal(false);
        setOcorrTitulo(""); setOcorrDescricao(""); setOcorrTipo("OCORRÊNCIA"); setOcorrPrioridade("NORMAL"); setOcorrFoto(null);
      } else {
        toast({ title: "Erro ao registrar ocorrência", description: error.message, variant: "destructive" });
      }
    } finally {
      setSalvandoOcorrencia(false);
    }
  }

  // Enviar checklist:
  // - Se diário já existe: marca submitted_at e persiste itens no checklist_entries (fluxo legado)
  // - Se diário não existe ainda: salva checklist pré-op separado para vincular depois
  const handleEnviarChecklistDoDiario = async () => {
    setEnviandoChecklist(true);
    try {
      if (!selectedFleet || !date) {
        alert("Selecione a frota e a data antes de enviar o checklist.");
        return;
      }

      const now = new Date().toISOString();
      const normalizedFleet = selectedFleet.trim().toUpperCase();
      const targetDiaryId = editId || savedDiaryId;
      const validResults = checklistResults.filter(
        (cr) => cr.status != null && ["ok", "nao_ok", "na"].includes(cr.status),
      );

      if (validResults.length === 0) {
        alert("Não é possível enviar checklist vazio. Marque os itens (C/NC/NA) antes de enviar.");
        return;
      }

      const naoOkSemFoto = validResults.filter(
        (cr) => cr.status === "nao_ok" && !cr.photoFile && !isRemoteUrl(cr.photoPreview),
      );
      if (naoOkSemFoto.length > 0) {
        alert(`Todo item NÃO CONFORME exige foto. ${naoOkSemFoto.length} item(ns) está(ão) sem foto.`);
        return;
      }

      if (targetDiaryId) {
        // Diário já existe — mantém compatibilidade total
        if (preopChecklistId) {
          await materializePreopChecklistOnDiary(
            targetDiaryId,
            profile?.company_id || null,
            preopChecklistId,
            now,
          );
        } else {
          await supabase.from("checklist_entries").delete().eq("diary_id", targetDiaryId);

          if (validResults.length > 0) {
            const rows: any[] = [];
            for (const cr of validResults) {
              let photoUrl: string | null = isRemoteUrl(cr.photoPreview) ? cr.photoPreview : null;
              if (cr.photoFile) {
                try {
                  const path = `checklist/${targetDiaryId}/${cr.itemId}_${Date.now()}.jpg`;
                  const { error: upErr } = await supabase.storage
                    .from("checklist-fotos")
                    .upload(path, cr.photoFile, { contentType: "image/jpeg", upsert: true });
                  if (!upErr) {
                    const { data: urlData } = supabase.storage.from("checklist-fotos").getPublicUrl(path);
                    photoUrl = urlData.publicUrl;
                  }
                } catch {}
              }

              rows.push({
                diary_id: targetDiaryId,
                item_id: cr.itemId,
                status: cr.status,
                observation: cr.observation || null,
                photo_url: photoUrl,
                company_id: profile?.company_id || null,
              });
            }

            const dedupedRows = Array.from(
              new Map(rows.map((row: any) => [String(row.item_id), row])).values(),
            );
            const { error: entriesErr } = await (supabase as any)
              .from("checklist_entries")
              .upsert(dedupedRows, { onConflict: "diary_id,item_id" });
            if (entriesErr) throw new Error("Falha ao salvar itens do checklist: " + entriesErr.message);
          }

          await (supabase as any)
            .from("equipment_diaries")
            .update({ checklist_submitted_at: now })
            .eq("id", targetDiaryId);
        }

        setChecklistSubmittedAt(now);
        return;
      }

      // Sem diário: persistir checklist pré-op separado (médio prazo)
      if (!session?.user?.id) {
        throw new Error("Sessão expirada. Faça login novamente.");
      }
      if (!profile?.company_id) {
        throw new Error("Company ID não encontrado para salvar checklist pré-op.");
      }

      const preopPayload = {
        company_id: profile.company_id,
        equipment_fleet: normalizedFleet,
        equipment_type: equipmentType,
        truck_type: isCaminhoes ? (caminhaoTipo || null) : null,
        date,
        period: turno,
        operator_name: operator || null,
        created_by: session.user.id,
        submitted_at: now,
      };

      const { data: preopHeader, error: preopErr } = await (supabase as any)
        .from("equipment_preop_checklists")
        .upsert(preopPayload, { onConflict: "company_id,equipment_fleet,date,period" })
        .select("id")
        .single();
      if (preopErr) throw preopErr;

      const targetPreopId = preopHeader.id as string;

      // Regrava itens para manter round-trip fiel da última versão enviada
      await (supabase as any)
        .from("equipment_preop_checklist_entries")
        .delete()
        .eq("preop_checklist_id", targetPreopId);

      if (validResults.length > 0) {
        const preopRows: any[] = [];
        for (const cr of validResults) {
          let photoUrl: string | null = isRemoteUrl(cr.photoPreview) ? cr.photoPreview : null;
          if (cr.photoFile) {
            try {
              const path = `checklist/preop/${targetPreopId}/${cr.itemId}_${Date.now()}.jpg`;
              const { error: upErr } = await supabase.storage
                .from("checklist-fotos")
                .upload(path, cr.photoFile, { contentType: "image/jpeg", upsert: true });
              if (!upErr) {
                const { data: urlData } = supabase.storage.from("checklist-fotos").getPublicUrl(path);
                photoUrl = urlData.publicUrl;
              }
            } catch {}
          }

          preopRows.push({
            preop_checklist_id: targetPreopId,
            item_id: cr.itemId,
            status: cr.status,
            observation: cr.observation || null,
            photo_url: photoUrl,
          });
        }

        const dedupedPreopRows = Array.from(
          new Map(preopRows.map((row: any) => [String(row.item_id), row])).values(),
        );
        const { error: preopItemsErr } = await (supabase as any)
          .from("equipment_preop_checklist_entries")
          .upsert(dedupedPreopRows, { onConflict: "preop_checklist_id,item_id" });
        if (preopItemsErr) throw preopItemsErr;
      }

      setPreopChecklistId(targetPreopId);
      setChecklistSubmittedAt(now);
      toast({ title: "Checklist pré-op enviado", description: "Agora você pode concluir o diário e o sistema fará o vínculo automaticamente." });
    } catch (err: any) {
      console.error("[EnviarChecklist]", err);
      alert("Erro ao enviar checklist: " + (err.message || "Tente novamente"));
    } finally {
      setEnviandoChecklist(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <EquipmentHeader
        title={isCaminhoes && caminhaoTipo ? `Caminhão ${caminhaoTipo}` : isVeiculo ? "Veículo de Transporte" : (equipmentType || "Novo Diário")}
        backTo={isEditMode ? "/meus-lancamentos" : "/equipamentos"}
      />

      <div className="flex-1 p-4 space-y-5 max-w-lg mx-auto w-full">
        {isEditMode && (
          <div className={`border rounded-xl px-4 py-3 flex items-center gap-2 ${isEditingDraft ? "bg-blue-500/15 border-blue-500/40" : "bg-amber-500/15 border-amber-500/40"}`}>
            <Pencil className={`w-4 h-4 flex-shrink-0 ${isEditingDraft ? "text-blue-400" : "text-amber-400"}`} />
            <div>
              <p className={`text-sm font-bold ${isEditingDraft ? "text-blue-300" : "text-amber-300"}`}>
                {isEditingDraft ? "📝 Rascunho — continue preenchendo" : "Modo Edição"}
              </p>
              <p className={`text-xs ${isEditingDraft ? "text-blue-200/80" : "text-amber-200/80"}`}>
                {isEditingDraft
                  ? "Este rascunho ainda não foi enviado. Preencha e clique em Enviar Diário quando concluir."
                  : "Você está editando um lançamento existente. As alterações substituirão os dados originais."}
              </p>
            </div>
          </div>
        )}

        {/* INFORMAÇÕES GERAIS */}
        <Section title="INFORMAÇÕES GERAIS">
          {/* Rolo: Tipo de Rolo */}
          {isRolo && (
            <Field label="Tipo de Rolo">
              <Select value={roloType} onValueChange={(v) => { setRoloType(v); setSelectedFleet(""); }}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder="Selecione o tipo..." />
                </SelectTrigger>
                <SelectContent>
                  {roloTypesOptions.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          {/* Caminhões: Tipo de Caminhão */}
          {isCaminhoes && (
            <Field label="Tipo de Caminhão">
              <Select value={caminhaoTipo} onValueChange={(v) => { setCaminhaoTipo(v); setSelectedFleet(""); }}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder="Selecione o tipo..." />
                </SelectTrigger>
                <SelectContent>
                  {caminhaoTiposOptions.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t === "Pipa" ? "💧 Pipa" : t === "Espargidor" ? "🛢️ Espargidor" : t === "Carroceria" ? "📦 Carroceria" : t === "Comboio" ? "⛽ Comboio" : "🚛 Basculante"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          {/* Veículo: Tipo */}
          {isVeiculo && (
            <Field label="Tipo de Veículo">
              <Select value={veiculoType} onValueChange={(v) => { setVeiculoType(v); setSelectedFleet(""); }}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder="Micro-ônibus ou Van..." />
                </SelectTrigger>
                <SelectContent>
                  {veiculoTypesOptions.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          {/* Linha Amarela: Tipo de Equipamento — antes da Frota */}
          {isRetro && (
            <Field label="Tipo de Equipamento">
              <Select value={attachmentType} onValueChange={(v) => { setAttachmentType(v); setSelectedFleet(""); setAttachmentId(""); }}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder="Selecione o tipo..." />
                </SelectTrigger>
                <SelectContent>
                  {linhaAmarelaTiposOptions.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <FieldRow>
            <Field label="Frota">
              {/* Fonte única: maquinas_frota filtrado por tipo de equipamento (Painel de Controle) */}
              {(isCaminhoes && !caminhaoTipo) || (isRolo && !roloType) || (isVeiculo && !veiculoType) || (isRetro && !attachmentType) ? (
                <Select disabled>
                  <SelectTrigger className="bg-secondary border-border">
                    <SelectValue placeholder="Escolha o tipo primeiro" />
                  </SelectTrigger>
                  <SelectContent />
                </Select>
              ) : (
                <Select value={selectedFleet} onValueChange={value => { setSelectedFleet(value); setMeterInitial(""); setMeterFinal(""); setMeterReason(""); setFleetPhysicallyChecked(false); }} disabled={loadingEquipamentos}>
                  <SelectTrigger className="bg-secondary border-border">
                    <SelectValue placeholder={loadingEquipamentos ? "Carregando frotas..." : fleetOptionsStrict.length === 0 ? "Nenhuma frota cadastrada" : "Selecione..."} />
                  </SelectTrigger>
                  <SelectContent>
                    {fleetOptionsStrict.filter((eq: any) => eq && eq.frota).map((eq: any) => (
                      <SelectItem key={eq.id} value={eq.frota}>
                        {formatDiaryFleetLabel(eq, isTruck)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Data">
              <Input type="date" value={date} onChange={(e) => { setDate(e.target.value); setFleetPhysicallyChecked(false); if (!isEditMode) { setMeterInitial(""); setMeterFinal(""); setMeterReason(""); } }} className="bg-secondary border-border" />
            </Field>
          </FieldRow>
          {meterNotice}

          {/* Carreta: Prancha */}
          {isCarreta && (
            <Field label="Prancha">
              <Select value={prancha} onValueChange={setPrancha}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder={carretaPranchas.length === 0 ? "Nenhuma prancha cadastrada" : "Selecione a prancha..."} />
                </SelectTrigger>
                <SelectContent>
                  {carretaPranchas.filter((t: any) => t.frota).map((t: any) => (
                    <SelectItem key={t.id} value={t.frota}>{t.frota} — {t.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <Field label={isTruck ? "Motorista" : "Operador"}>
            <Select value={operator} onValueChange={setOperator} disabled={loadingFuncionarios}>
              <SelectTrigger className="bg-secondary border-border">
                <SelectValue placeholder={loadingFuncionarios ? "Carregando..." : (isTruck ? "Selecione o motorista..." : "Selecione o operador...")} />
              </SelectTrigger>
              <SelectContent>
                {(getOperatorList() || []).filter((f: any) => f && f.nome).map((f: any) => (
                  <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {/* Bobcat: Acoplamento */}
          {isBobcat && (
            <FieldRow>
              <Field label="Tipo de Acoplamento">
                <Select value={attachmentType} onValueChange={(v) => { setAttachmentType(v); setAttachmentId(""); }}>
                  <SelectTrigger className="bg-secondary border-border">
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    {ATTACHMENT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="ID do Acoplamento">
                <Select value={attachmentId} onValueChange={setAttachmentId} disabled={!attachmentType}>
                  <SelectTrigger className="bg-secondary border-border">
                    <SelectValue placeholder={attachmentType ? "Selecione..." : "Escolha o tipo primeiro"} />
                  </SelectTrigger>
                  <SelectContent>
                    {attachmentIds.map((id) => (
                      <SelectItem key={id} value={id}>{id}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </FieldRow>
          )}

          {isFresadora && (
            <Field label="Operador Solo">
              <Select value={operatorSolo} onValueChange={setOperatorSolo} disabled={loadingFuncionarios}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder={loadingFuncionarios ? "Carregando..." : "Selecione o operador solo..."} />
                </SelectTrigger>
                <SelectContent>
                  {(operadoresSolo || []).filter((f: any) => f && f.nome).map((f: any) => (
                    <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          {/* KMA: Operador 02 */}
          {isUsinaKma && (
            <Field label="Operador 02">
              <Select value={operator2} onValueChange={setOperator2} disabled={loadingFuncionarios}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder={loadingFuncionarios ? "Carregando..." : "Selecione o operador 02..."} />
                </SelectTrigger>
                <SelectContent>
                  {funcionariosForType.map((f: any) => (
                    <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          {!isCarreta && !isComboio && (
            <FieldRow>
              <Field label="OGS">
                {ogsSugerida && !ogsSugeridaDismissed && (
                  <div className="mb-2 flex items-start gap-2 rounded-lg border border-green-500/40 bg-green-500/10 px-3 py-2 text-xs text-green-400">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-400" />
                    <div className="flex-1 min-w-0">
                      <span className="font-semibold">OGS sugerida pela programação do dia</span>
                      {ogsSugerida.equipe && <span className="ml-1 text-green-300">· Equipe {ogsSugerida.equipe}</span>}
                      {ogsSugerida.cliente && <div className="text-green-300/80 truncate">{ogsSugerida.cliente}{ogsSugerida.local ? ` — ${ogsSugerida.local}` : ""}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => { setOgsSugeridaDismissed(true); setOgsSugerida(null); setOgsNumber(""); }}
                      className="ml-1 shrink-0 text-green-400/60 hover:text-green-400"
                      aria-label="Remover sugestão"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}
                <Select value={ogsNumber} onValueChange={handleOgsChange}>
                  <SelectTrigger className="bg-secondary border-border">
                    <SelectValue placeholder={uniqueOgs.length === 0 ? "Carregando OGS..." : "Selecione OGS..."} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BASE / PÁTIO CENTRAL">
                      🏠 BASE / PÁTIO CENTRAL
                    </SelectItem>
                    {uniqueOgs.filter((o: any) => o.ogs_number).map((o: any) => (
                      <SelectItem key={o.id} value={o.ogs_number}>
                        {o.ogs_number} — {o.client_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </FieldRow>
          )}

          {!isCarreta && !isComboio && (clientName || locationAddress || hasMultipleAddresses || isLocalLivre) && (
            <div className="bg-secondary/50 border border-border rounded-lg p-3 space-y-2">
              {clientName && (
                <p className="text-xs text-muted-foreground">
                  Cliente: <span className="text-foreground font-medium">{clientName}</span>
                </p>
              )}
              {isLocalLivre ? (
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-accent uppercase tracking-wide">Local da Obra</span>
                  <Input
                    value={locationAddress}
                    onChange={e => setLocationAddress(e.target.value)}
                    placeholder="Digite a rua exata do retrabalho..."
                    className="bg-secondary border-border"
                  />
                </div>
              ) : hasMultipleAddresses ? (
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-accent uppercase tracking-wide">Local da Obra</span>
                  <Select value={locationAddress} onValueChange={setLocationAddress}>
                    <SelectTrigger className="bg-secondary border-border">
                      <SelectValue placeholder="Selecione o local..." />
                    </SelectTrigger>
                    <SelectContent>
                      {ogsAddressList.map((addr: string, idx: number) => (
                        <SelectItem key={idx} value={addr}>{addr}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : locationAddress ? (
                <p className="text-xs text-muted-foreground">
                  Local: <span className="text-foreground font-medium">{locationAddress}</span>
                </p>
              ) : null}
            </div>
          )}
        </Section>

        <DiaryDeadlineDialog enabled={!isEditMode} />

        {isUnlockLoading && !isEditMode && (
          <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
            Verificando prazo de lançamento...
          </div>
        )}

        {isRetroactiveEntry && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
            <p className="text-sm font-bold text-amber-900">Lançamento retroativo — {formatDateBRShort(date)}</p>
            <p className="text-xs text-amber-900/80">
              Este dia está fora do prazo de 72h. Você pode lançar normalmente; o diário fica marcado como retroativo para conferência do administrador.
              Se o equipamento não trabalhou, lance como Folga/Disposição.
            </p>
            <Textarea
              value={retroJustification}
              onChange={(e) => setRetroJustification(e.target.value)}
              placeholder="Motivo do lançamento fora do prazo (obrigatório)"
              className="bg-white border-amber-300 min-h-[64px]"
            />
          </div>
        )}

        {shouldBlockByDeadline ? (
          <PrazoExpiradoCard
            date={date}
            prazoLabel={prazoLabel}
            onBack={goBack}
          />
        ) : (
          <>
        {/* MODO PÁTIO CENTRAL — formulário simplificado */}
        {isPatioMode && (
          <>
            <Section title="STATUS NO PÁTIO">
              <Field label="Status">
                <Select value={workStatus} onValueChange={v => { setWorkStatus(v); if (v !== "Manutenção") { setMotivoManutencao(""); setPrevisaoLiberacao(""); } }}>
                  <SelectTrigger className="bg-secondary border-border">
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    {PATIO_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              {workStatus === "Manutenção" && (
                <>
                  <Field label="Motivo da Manutenção *">
                    <textarea
                      value={motivoManutencao}
                      onChange={e => setMotivoManutencao(e.target.value)}
                      placeholder="Descreva o problema e o serviço a ser realizado..."
                      className="w-full min-h-[80px] rounded-xl border border-border bg-secondary px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </Field>
                  <Field label="Previsão de Liberação">
                    <Input
                      type="date"
                      value={previsaoLiberacao}
                      onChange={e => setPrevisaoLiberacao(e.target.value)}
                      className="bg-secondary border-border"
                    />
                  </Field>
                </>
              )}
              <Field label={`${meterLabel} Inicial`}>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={meterInitial}
                  onChange={e => changeMeterInitial(e.target.value)}
                  placeholder="0.0"
                  className="bg-secondary border-border"
                  onBlur={async () => {
                    const val = parseFloat(meterInitial);
                    if (!isNaN(val) && val > 0 && selectedFleet && !isEditMode) {
                      const tipo = usesOdometer ? "odometro" : "horimetro";
                      const result = await verificarInconsistencia(selectedFleet, val, tipo);
                      if (result.inconsistente && !horimetroConfirmado) {
                        setHorimetroAlerta({ diff: result.diff, ultimoValor: result.ultimoValor!, threshold: result.threshold });
                      } else {
                        setHorimetroAlerta(null);
                      }
                    }
                  }}
                />
                {horimetroAlerta && !horimetroConfirmado && (
                  <div className="mt-2 bg-orange-50 border border-orange-200 rounded-xl p-3 space-y-2">
                    <p className="text-xs font-bold text-orange-700">⚠️ {meterLabel} com diferença acima do esperado</p>
                    <p className="text-xs text-orange-600">
                      Último registrado: <strong>{horimetroAlerta.ultimoValor}</strong> &mdash; Informado agora: <strong>{meterInitial}</strong> &mdash; Diferença: <strong>+{horimetroAlerta.diff.toFixed(1)}{usesOdometer ? " km" : "h"}</strong>
                    </p>
                    <p className="text-xs text-orange-600">O equipamento ficou no pátio. Essa diferença pode indicar uso sem diário registrado.</p>
                    <div className="flex gap-2">
                      <button
                        onClick={async () => {
                          setHorimetroConfirmado(true);
                          setHorimetroAlerta(null);
                          const { data: { user } } = await supabase.auth.getUser();
                          await registrarAudit({
                            equipmentFleet: selectedFleet,
                            diaryDate: date,
                            ultimoValor: horimetroAlerta.ultimoValor,
                            valorInformado: parseFloat(meterInitial),
                            diff: horimetroAlerta.diff,
                            threshold: horimetroAlerta.threshold,
                            confirmado: true,
                            userId: user?.id ?? "",
                          });
                        }}
                        className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-orange-500 text-white"
                      >
                        Sim, está correto
                      </button>
                      <button
                        onClick={() => { setMeterInitial(""); setHorimetroAlerta(null); }}
                        className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-white border border-orange-300 text-orange-700"
                      >
                        Corrigir valor
                      </button>
                    </div>
                  </div>
                )}
              </Field>
              <Field label={`${meterLabel} Final`}>
                <Input type="text" inputMode="decimal" value={meterFinal} onChange={e => setMeterFinal(e.target.value)} placeholder="0.0" className={`bg-secondary border-border ${horimeterError ? "border-destructive" : ""}`} />
              </Field>
              {horimeterError && <p className="text-xs text-destructive">{horimeterError}</p>}
              {horasTrabalhadas && (
                <p className="text-xs text-muted-foreground">{usesOdometer ? "Km" : "Horas"}: <span className="font-semibold text-foreground">{horasTrabalhadas}{usesOdometer ? " km" : "h"}</span></p>
              )}
            </Section>
          </>
        )}

        {/* CHECKLIST PRÉ-OPERAÇÃO — agora é feito no WF Checklist, antes de operar. Aqui só o status (nunca bloqueia o diário). */}
        {!isPatioMode && hasChecklist && (
          <div className="rounded-lg border border-border bg-secondary/30 px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground uppercase tracking-wide">✔️ Checklist pré-operação</p>
              {checklistSubmittedAt ? (
                <p className="text-xs text-emerald-600 font-semibold">
                  Feito em {new Date(checklistSubmittedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                </p>
              ) : (
                <p className="text-xs text-amber-600 font-semibold">Pendente — faça no WF Checklist antes de operar</p>
              )}
            </div>
            {!checklistSubmittedAt && (
              <Button type="button" size="sm" variant="outline" onClick={() => window.open("/checklist", "_blank")}>Abrir WF Checklist</Button>
            )}
          </div>
        )}

        {/* PERÍODO — oculto no modo pátio */}
        {!isPatioMode && <Section title="PERÍODO">
          <div className="flex gap-2">
            <Button
              type="button"
              variant={turno === "diurno" ? "default" : "outline"}
              className={`flex-1 ${turno === "diurno" ? "bg-primary" : ""}`}
              onClick={() => handleTurnoChange("diurno")}
            >
              ☀️ Diurno
            </Button>
            <Button
              type="button"
              variant={turno === "noturno" ? "default" : "outline"}
              className={`flex-1 ${turno === "noturno" ? "bg-primary" : ""}`}
              onClick={() => handleTurnoChange("noturno")}
            >
              🌙 Noturno
            </Button>
          </div>
        </Section>}

        {/* STATUS OPERACIONAL + METER INITIAL — oculto no modo pátio (tem própria seção) */}
        {!isPatioMode && <Section title="STATUS OPERACIONAL">
          <Field label="Status">
            <Select value={workStatus} onValueChange={v => { setWorkStatus(v); if (v !== "Cancelou") setCancellouMotivo(""); }}>
              <SelectTrigger className="bg-secondary border-border">
                <SelectValue placeholder="Selecione..." />
              </SelectTrigger>
              <SelectContent>
                {WORK_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {selectedFleet && (
            <div>
              <Button type="button" variant="outline" size="sm" onClick={() => setFalhaModalAberto(true)}>
                ⚠️ Registrar falha deste equipamento
              </Button>
              <p className="text-[11px] text-muted-foreground mt-1">Use quando o equipamento parou por quebra. Informe o horário da parada e do retorno.</p>
              {falhaModalAberto && (
                <RegistrarFalhaModal
                  open
                  onClose={() => setFalhaModalAberto(false)}
                  onSaved={() => undefined}
                  defaults={{ frota: selectedFleet, ogs: (ogsNumber || "").split(/[|—]/)[0].trim(), diaryId: editId || undefined }}
                />
              )}
            </div>
          )}

          {/* Motivo do cancelamento — aparece só quando Cancelou */}
          {workStatus === "Cancelou" && (
            <Field label="Motivo do Cancelamento">
              <Input
                type="text"
                value={cancelouMotivo}
                onChange={e => {
                  // limita a 3 palavras
                  const words = e.target.value.trimStart().split(/\s+/);
                  if (words.length <= 3) setCancellouMotivo(e.target.value.trimStart());
                }}
                placeholder="Ex: Chuva forte obra"
                maxLength={40}
                className="bg-secondary border-border"
              />
              <p className="text-[11px] text-muted-foreground mt-1">Máximo 3 palavras</p>
            </Field>
          )}

          <Field label={`${meterLabel} Inicial`}>
            <Input
              type="text"
              inputMode="decimal"
              value={meterInitial}
              onChange={(e) => changeMeterInitial(e.target.value)}
              placeholder="0.0"
              className="bg-secondary border-border"
            />
          </Field>

          {/* Horímetro/Odômetro Final — visível quando Folga, Cancelou ou Manutenção */}
          {isModoSimples && (
            <Field label={`${meterLabel} Final`}>
              <Input
                type="text"
                inputMode="decimal"
                value={meterFinal}
                onChange={e => setMeterFinal(e.target.value)}
                placeholder="0.0"
                className="bg-secondary border-border"
              />
            </Field>
          )}
        </Section>}

        {/* CAMPOS COMPLETOS — ocultos no modo pátio */}
        {/* CAMPOS COLAPSADOS quando Folga, Cancelou ou Manutenção */}
        {!isPatioMode && !isModoSimples && (<>

        {/* APONTAMENTO DE HORAS */}
        {workStatus === "Trabalhando" && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
            Inicie o turno com a atividade <strong>“Check e Preparação”</strong> no primeiro apontamento.
          </div>
        )}
        <TimeEntriesSection
          entries={timeEntries}
          onChange={setTimeEntries}
          turno={turno}
          showTransportOgs={false}
          showTransportPassengers={isVeiculo}
          ogsData={ogsData}
          isCarreta={isCarreta}
          allFleets={equipamentos}
          equipmentType={equipmentType}
        />

        {/* FRESADORA: Produção + Bits */}
        {isFresadora && (
          <>
            <ProductionAreasSection
              areas={productionAreas}
              onChange={setProductionAreas}
              frota={selectedFleet || undefined}
              date={date || undefined}
            />
            <BitManagementSection bits={bits} onChange={setBits} meterInitial={meterInitial} />

            {(() => {
              const totalM3 = productionAreas.reduce((s, a) => {
                const toN2 = (v: string) => Number((v || "").replace(",", ".")) || 0;
              const c = toN2(a.comp), l = toN2(a.larg), e = toN2(a.esp);
                if (!c || !l || !e) return s;
                return s + c * l * (e / 100);
              }, 0);
              const totalBits = bits.reduce((s, b) => s + (Number(b.quantity) || 0), 0);
              const rendimento = totalBits > 0 ? totalM3 / totalBits : null;

              return (totalM3 > 0 || totalBits > 0) ? (
                <div className="space-y-3">
                  <h3 className="text-[1.0625rem] font-bold text-foreground tracking-tight border-b border-border pb-2">
                    Desempenho do turno
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 [overflow-wrap:anywhere]">
                    <div className="bg-operational/10 border border-operational/30 rounded-lg p-3 text-center">
                      <p className="text-[10px] text-muted-foreground uppercase">Total M³</p>
                      <p className="text-xl font-bold text-operational">{totalM3.toFixed(2)}</p>
                    </div>
                    <div className="bg-operational/10 border border-operational/30 rounded-lg p-3 text-center">
                      <p className="text-[10px] text-muted-foreground uppercase">Total Bits</p>
                      <p className="text-xl font-bold text-operational">{totalBits}</p>
                    </div>
                    <div className="bg-accent/10 border border-accent/30 rounded-lg p-3 text-center">
                      <p className="text-[10px] text-muted-foreground uppercase">Rendimento</p>
                      <p className="text-xl font-bold text-accent">
                        {rendimento !== null ? rendimento.toFixed(2) : "—"}
                      </p>
                      <p className="text-[10px] text-accent/70">m³/bit</p>
                    </div>
                  </div>
                </div>
              ) : null;
            })()}
          </>
        )}

        {/* KMA CALIBRATION */}
        {isUsinaKma && (
          <KmaCalibrationSection
            entries={kmaEntries}
            onChange={setKmaEntries}
            onGeneratePdf={handleGeneratePdf}
          />
        )}

        {/* KMA: Tipo de Operação + Insumos */}
        {isUsinaKma && (
          <Section title="⚙️ TIPO DE OPERAÇÃO">
            <Field label="Operação">
              <Select value={kmaOperation.operationType} onValueChange={(v) => setKmaOperation({ ...kmaOperation, operationType: v })}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder="Selecione..." />
                </SelectTrigger>
                <SelectContent>
                  {KMA_OPERATION_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {kmaOperation.operationType === "Usinagem" && (
              <div className="space-y-4 pt-2">
                {/* CAP */}
                <div className="border border-border rounded-lg p-3 space-y-2">
                  <h4 className="text-xs font-display font-extrabold text-primary uppercase tracking-wide">🛢️ CAP (Cimento Asfáltico)</h4>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Tipo</span>
                      <Select value={kmaOperation.capType} onValueChange={(v) => setKmaOperation({ ...kmaOperation, capType: v })}>
                        <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                          <SelectValue placeholder="Tipo..." />
                        </SelectTrigger>
                        <SelectContent>
                          {withCurrentOption(kmaMaterialOptions.cap, kmaOperation.capType).map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Fornecedor</span>
                      <Select value={kmaOperation.capSupplier} onValueChange={(v) => setKmaOperation({ ...kmaOperation, capSupplier: v })}>
                        <SelectTrigger className="bg-secondary border-border h-9 text-xs"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                        <SelectContent>{fornecedoresKmaCap.map((f: any) => <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Quantidade (ton)</span>
                      <NumericInput value={kmaOperation.capQtyTon} onChange={(e) => setKmaOperation({ ...kmaOperation, capQtyTon: e.target.value })} placeholder="0" className="bg-secondary border-border text-xs h-9" />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Nº NF</span>
                      <Input inputMode="numeric" value={kmaOperation.capNfNumber} onChange={(e) => setKmaOperation({ ...kmaOperation, capNfNumber: e.target.value })} placeholder="NF..." className="bg-secondary border-border text-xs h-9" />
                    </div>
                  </div>
                </div>

                {/* Filer */}
                <div className="border border-border rounded-lg p-3 space-y-2">
                  <h4 className="text-xs font-display font-extrabold text-primary uppercase tracking-wide">Filer (Material Fino)</h4>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Tipo</span>
                      <Select value={kmaOperation.filerType} onValueChange={(v) => setKmaOperation({ ...kmaOperation, filerType: v })}>
                        <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                          <SelectValue placeholder="Tipo..." />
                        </SelectTrigger>
                        <SelectContent>
                          {withCurrentOption(kmaMaterialOptions.filer, kmaOperation.filerType).map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Fornecedor</span>
                      <Select value={kmaOperation.filerSupplier} onValueChange={(v) => setKmaOperation({ ...kmaOperation, filerSupplier: v })}>
                        <SelectTrigger className="bg-secondary border-border h-9 text-xs"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                        <SelectContent>{fornecedoresKmaCap.map((f: any) => <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Qtd (ton)</span>
                      <NumericInput value={kmaOperation.filerQtyTon} onChange={(e) => setKmaOperation({ ...kmaOperation, filerQtyTon: e.target.value })} placeholder="0" className="bg-secondary border-border text-xs h-9" />
                    </div>
                  </div>
                </div>

                {/* Silos */}
                <div className="border border-border rounded-lg p-3 space-y-2">
                  <h4 className="text-xs font-display font-extrabold text-primary uppercase tracking-wide">🏗️ Silos de Agregados</h4>
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">Fornecedor de Agregados</span>
                    <Select value={kmaOperation.aggregatesSupplier} onValueChange={(v) => setKmaOperation({ ...kmaOperation, aggregatesSupplier: v })}>
                      <SelectTrigger className="bg-secondary border-border h-9 text-xs"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                      <SelectContent>{fornecedoresKmaCap.map((f: any) => <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Silo 1 — Material</span>
                      <Select value={kmaOperation.silo1Material} onValueChange={(v) => setKmaOperation({ ...kmaOperation, silo1Material: v })}>
                        <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                          <SelectValue placeholder="Material..." />
                        </SelectTrigger>
                        <SelectContent>
                          {withCurrentOption(kmaMaterialOptions.silo, kmaOperation.silo1Material).map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Silo 1 — Qtd (ton)</span>
                      <NumericInput value={kmaOperation.silo1Qty} onChange={(e) => setKmaOperation({ ...kmaOperation, silo1Qty: e.target.value })} placeholder="0" className="bg-secondary border-border text-xs h-9" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Silo 2 — Material</span>
                      <Select value={kmaOperation.silo2Material} onValueChange={(v) => setKmaOperation({ ...kmaOperation, silo2Material: v })}>
                        <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                          <SelectValue placeholder="Material..." />
                        </SelectTrigger>
                        <SelectContent>
                          {withCurrentOption(kmaMaterialOptions.silo, kmaOperation.silo2Material).map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Silo 2 — Qtd (ton)</span>
                      <NumericInput value={kmaOperation.silo2Qty} onChange={(e) => setKmaOperation({ ...kmaOperation, silo2Qty: e.target.value })} placeholder="0" className="bg-secondary border-border text-xs h-9" />
                    </div>
                  </div>
                </div>

                {/* Água */}
                <div className="border border-border rounded-lg p-3 space-y-2">
                  <h4 className="text-xs font-display font-extrabold text-primary uppercase tracking-wide">💧 Água</h4>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold text-accent uppercase">Litros</span>
                      <NumericInput value={kmaOperation.waterLiters} onChange={(e) => setKmaOperation({ ...kmaOperation, waterLiters: e.target.value })} placeholder="0" className="bg-secondary border-border text-xs h-9" />
                    </div>
                    <div className="space-y-1">
                       <span className="text-[10px] font-semibold text-accent uppercase">Fornecedor</span>
                      <Select value={kmaOperation.waterSupplier} onValueChange={(v) => setKmaOperation({ ...kmaOperation, waterSupplier: v })}>
                         <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                           <SelectValue placeholder="Selecione..." />
                         </SelectTrigger>
                         <SelectContent>
                           {withCurrentOption(kmaMaterialOptions.agua, kmaOperation.waterSupplier).map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                         </SelectContent>
                       </Select>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Volume Usinado (sempre visível para Usina KMA) */}
            <div className="border border-primary/30 rounded-lg p-3 bg-primary/5 mt-3">
              <div className="space-y-1">
                <span className="text-[10px] font-display font-extrabold text-primary uppercase tracking-wide">📊 Volume Total Usinado (ton)</span>
                <NumericInput value={kmaOperation.totalVolumeMachinedTon} onChange={(e) => setKmaOperation({ ...kmaOperation, totalVolumeMachinedTon: e.target.value })} placeholder="0" className="bg-secondary border-border" />
              </div>
            </div>
          </Section>
        )}

        {isPipa && (
          <Section title="💧 ABASTECIMENTO DE TANQUE">
            {tankSupplies.map((supply, idx) => (
              <div key={supply.id} className="border border-border rounded-lg p-3 space-y-2">
                <div className="flex gap-2 items-end">
                  <div className="flex-1 space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">Quantidade (L)</span>
                    <NumericInput
                      value={supply.quantity}
                      onChange={(e) => {
                        const u = [...tankSupplies];
                        u[idx] = { ...u[idx], quantity: e.target.value };
                        setTankSupplies(u);
                      }}
                      placeholder="0"
                      className="bg-secondary border-border text-xs h-9"
                    />
                  </div>
                   <div className="flex-1 space-y-1">
                     <span className="text-[10px] font-semibold text-accent uppercase">Fornecedor</span>
                     <Select
                       value={supply.supplier}
                       onValueChange={(v) => {
                         const u = [...tankSupplies];
                         u[idx] = { ...u[idx], supplier: v };
                         setTankSupplies(u);
                       }}
                     >
                       <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                         <SelectValue placeholder="Selecione..." />
                       </SelectTrigger>
                       <SelectContent>
                         {fornecedoresAgua.map((f: any) => (
                           <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>
                         ))}
                       </SelectContent>
                     </Select>
                  </div>
                  {tankSupplies.length > 1 && (
                    <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" onClick={() => setTankSupplies(tankSupplies.filter((_, i) => i !== idx))}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="w-full gap-1.5 text-xs border-dashed" onClick={() => setTankSupplies([...tankSupplies, createEmptyTankSupply()])}>
              <Plus className="w-3.5 h-3.5" /> Adicionar carga
            </Button>
          </Section>
        )}

        {/* ── ESPARGIDOR: Carga de Emulsão ── */}
        {isEspargidor && (
          <Section title="🛢️ CARGA DE EMULSÃO">
            {tankSupplies.map((supply, idx) => (
              <div key={supply.id} className="border border-border rounded-lg p-3 space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">Quantidade (L)</span>
                    <NumericInput
                      value={supply.quantity}
                      onChange={(e) => {
                        const u = [...tankSupplies];
                        u[idx] = { ...u[idx], quantity: e.target.value };
                        setTankSupplies(u);
                      }}
                      placeholder="0"
                      className="bg-secondary border-border text-xs h-9"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">Tipo Emulsão</span>
                    <Select
                      value={supply.emulsionType || ""}
                      onValueChange={(v) => {
                        const u = [...tankSupplies];
                        u[idx] = { ...u[idx], emulsionType: v };
                        setTankSupplies(u);
                      }}
                    >
                      <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                        <SelectValue placeholder="Tipo..." />
                      </SelectTrigger>
                      <SelectContent>
                        {EMULSION_TYPES.map((t) => (
                          <SelectItem key={t} value={t}>{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-accent uppercase">Fornecedor</span>
                    <Select
                      value={supply.supplier}
                      onValueChange={(v) => {
                        const u = [...tankSupplies];
                        u[idx] = { ...u[idx], supplier: v };
                        setTankSupplies(u);
                      }}
                    >
                      <SelectTrigger className="bg-secondary border-border h-9 text-xs">
                        <SelectValue placeholder="Selecione..." />
                      </SelectTrigger>
                      <SelectContent>
                        {fornecedoresEmulsao.map((f: any) => (
                          <SelectItem key={f.id} value={f.nome}>{f.nome}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {tankSupplies.length > 1 && (
                  <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive text-xs" onClick={() => setTankSupplies(tankSupplies.filter((_, i) => i !== idx))}>
                    <Trash2 className="w-3 h-3 mr-1" /> Remover
                  </Button>
                )}
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="w-full gap-1.5 text-xs border-dashed" onClick={() => setTankSupplies([...tankSupplies, createEmptyTankSupply()])}>
              <Plus className="w-3.5 h-3.5" /> Adicionar carga
            </Button>
          </Section>
        )}

        {/* ── COMBOIO MODULE ── */}
        {isComboio && (
          <div className="rdo-card border-l-4 border-l-blue-500 bg-blue-50/50">
            <div className="flex items-center gap-2 mb-3">
              <span className="text-2xl">⛽</span>
              <div>
                <p className="font-display font-bold text-sm text-blue-800">Lançamentos de Abastecimento</p>
                <p className="text-xs text-blue-600">Os abastecimentos de frota deste Comboio são registrados no módulo WF Abastecimento</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.location.href = "/abastecimento"}
              className="w-full py-2 px-4 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              Ir para WF Abastecimento →
            </button>
          </div>
        )}

        {/* ABASTECIMENTO DO COMBOIO (informativo) */}
        {!isComboio && selectedFleet && date && (
          <ComboioAbastInfo fleet={selectedFleet} date={date} />
        )}

        {/* ABASTECIMENTO + METER FINAL */}
        {!isComboio && (
          <FuelingSection data={fueling} onChange={setFueling} meterLabel={meterLabel} syncedFromComboio={fuelSyncedFromComboio} />
        )}

        <Section title={`${meterLabel} FINAL`}>
          {meterInitial && (
            <p className="text-[10px] text-muted-foreground">
              Inicial (Ref): <span className="font-medium">{meterInitial}</span>
              {fuelSyncedFromComboio && fueling.fuelMeter && (
                <span className="ml-2">| Abastecimento: <span className="font-medium">{fueling.fuelMeter}</span></span>
              )}
            </p>
          )}
          <Field label={`${meterLabel} Final`}>
            <Input
              type="text"
              inputMode="decimal"
              value={meterFinal}
              onChange={(e) => setMeterFinal(e.target.value)}
              placeholder="0.0"
              className={`bg-secondary border-border ${horimeterError ? "border-destructive" : ""}`}
            />
          </Field>
          {horimeterError && (
            <div className="flex items-center gap-2 text-destructive text-xs font-medium">
              <AlertCircle className="w-3.5 h-3.5" />
              {horimeterError}
            </div>
          )}
          {horasTrabalhadas && (
            <p className="text-xs text-muted-foreground">
              {usesOdometer ? "Km rodados" : "Horas trabalhadas"}: <span className="font-semibold text-foreground">{horasTrabalhadas}{usesOdometer ? " km" : "h"}</span>
            </p>
          )}
        </Section>

        {/* FIM CAMPOS COLAPSÁVEIS */}
        </>)}

        {/* RELATÓRIO FOTOGRÁFICO DE PERFIL */}
        {!isPatioMode && (
        <Section title="RELATÓRIO FOTOGRÁFICO">
          <p className="text-xs text-muted-foreground mb-3">Registre o estado do equipamento antes de iniciar. Até 4 fotos.</p>
          <div className="grid grid-cols-2 gap-3">
            {([
              { key: "frente",        label: "Frente" },
              { key: "lado_direito",  label: "Lado Direito" },
              { key: "traseira",      label: "Traseira" },
              { key: "lado_esquerdo", label: "Lado Esquerdo" },
            ] as { key: keyof FotoPerfil; label: string }[]).map(({ key, label }) => {
              const file = fotosPerfil[key];
              const url  = fotosPerfilUrls[key as keyof FotoPerfilUrls];
              const preview = file ? URL.createObjectURL(file) : url;
              return (
                <div key={key} className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">{label}</p>
                  <button
                    type="button"
                    onClick={() => fotoRefs[key].current?.click()}
                    className={`w-full h-24 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1 transition-colors overflow-hidden relative ${
                      preview ? "border-green-400 bg-green-50" : "border-border bg-secondary hover:bg-muted"
                    }`}
                  >
                    {preview ? (
                      <>
                        <StorageImage src={preview} alt={label} className="absolute inset-0 w-full h-full object-cover rounded-xl opacity-80" />
                        <div className="relative z-10 bg-green-500/80 rounded-full p-0.5">
                          <CheckCircle2 className="w-4 h-4 text-white" />
                        </div>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="w-5 h-5 text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">Adicionar</span>
                      </>
                    )}
                  </button>
                  <input
                    ref={fotoRefs[key]}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) setFotosPerfil(prev => ({ ...prev, [key]: f }));
                    }}
                  />
                </div>
              );
            })}
          </div>
        </Section>
        )}

        {/* OBSERVAÇÕES — visível somente fora do modo pátio (pátio usa campo proprio de manutenção) */}
        {!isPatioMode && (<>
        <Section title="OBSERVAÇÕES">
          <Textarea
            value={observations}
            onChange={(e) => setObservations(e.target.value)}
            placeholder="Observações gerais..."
            className="bg-secondary border-border min-h-[80px]"
          />
        </Section>
        </>)}

        {/* Modal Ocorrência */}
        {showOcorrenciaModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={() => setShowOcorrenciaModal(false)}>
            <div className="w-full max-w-lg bg-background rounded-t-3xl p-5 space-y-4 max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TriangleAlert className="w-5 h-5 text-orange-500" />
                  <h3 className="font-display font-bold text-base">Reportar Problema</h3>
                </div>
                <button onClick={() => setShowOcorrenciaModal(false)} className="p-1 rounded-lg hover:bg-secondary">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-muted-foreground">Equipamento: <span className="font-bold text-foreground">{selectedFleet}</span></p>

              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">O que aconteceu? *</Label>
                <input
                  value={ocorrTitulo}
                  onChange={e => setOcorrTitulo(e.target.value)}
                  className="w-full h-11 rounded-xl border border-border bg-secondary px-3 text-sm"
                  placeholder="Ex: Motor fazendo barulho, vaza óleo..."
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Descrição (opcional)</Label>
                <textarea
                  value={ocorrDescricao}
                  onChange={e => setOcorrDescricao(e.target.value)}
                  className="w-full rounded-xl border border-border bg-secondary px-3 py-2 text-sm min-h-[70px] resize-none"
                  placeholder="Descreva melhor o problema..."
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Tipo</Label>
                  <select value={ocorrTipo} onChange={e => setOcorrTipo(e.target.value)}
                    className="w-full h-10 rounded-xl border border-border bg-secondary px-2 text-sm">
                    {["OCORRÊNCIA","FALHA MECÂNICA","PNEU","ELÉTRICA","VAZAMENTO","RUÍDO ANORMAL","MANUTENÇÃO PREVENTIVA","OUTRO"].map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Prioridade</Label>
                  <select value={ocorrPrioridade} onChange={e => setOcorrPrioridade(e.target.value)}
                    className="w-full h-10 rounded-xl border border-border bg-secondary px-2 text-sm">
                    <option value="BAIXA">Baixa</option>
                    <option value="NORMAL">Normal</option>
                    <option value="ALTA">Alta</option>
                    <option value="URGENTE">Urgente</option>
                  </select>
                </div>
              </div>

              {/* Foto */}
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Foto (opcional)</Label>
                <div className="flex gap-2">
                  <button type="button"
                    onClick={() => ocorrCameraRef.current?.click()}
                    className="flex-1 h-10 rounded-xl border border-border bg-secondary flex items-center justify-center gap-2 text-sm text-muted-foreground hover:bg-muted">
                    <Camera className="w-4 h-4" /> Câmera
                  </button>
                  <button type="button"
                    onClick={() => ocorrFileRef.current?.click()}
                    className="flex-1 h-10 rounded-xl border border-border bg-secondary flex items-center justify-center gap-2 text-sm text-muted-foreground hover:bg-muted">
                    <Upload className="w-4 h-4" /> Galeria
                  </button>
                </div>
                {ocorrFoto && <p className="text-xs text-green-600">📎 {ocorrFoto.name}</p>}
                <input ref={ocorrCameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => setOcorrFoto(e.target.files?.[0] || null)} />
                <input ref={ocorrFileRef} type="file" accept="image/*" className="hidden" onChange={e => setOcorrFoto(e.target.files?.[0] || null)} />
              </div>

              <Button
                onClick={salvarOcorrencia}
                disabled={salvandoOcorrencia || !ocorrTitulo.trim()}
                className="w-full font-bold py-5 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white"
              >
                {salvandoOcorrencia ? "Registrando..." : "Registrar Ocorrência"}
              </Button>
            </div>
          </div>
        )}

        {/* Ações no fluxo do formulário */}
        <div className="field-footer pt-4 pb-[env(safe-area-inset-bottom,0px)] border-t border-border">
          <div className="max-w-lg mx-auto space-y-2">
            <button
              type="button"
              onClick={() => setShowOcorrenciaModal(true)}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-2xl border-2 border-dashed border-[#d2953b] bg-[#fff9ef] text-[#8a4600] font-bold text-sm hover:bg-orange-100 transition-colors"
            >
              <TriangleAlert className="w-4 h-4" />
              Reportar Problema no Equipamento
            </button>
            <Button
              onClick={() => handleSave(false)}
              disabled={saving}
              className="w-full min-h-12 h-auto whitespace-normal font-extrabold text-base py-3 rounded-2xl bg-header-gradient hover:opacity-90 shadow-lg glow-primary"
            >
              <Send className="w-5 h-5 mr-2" />
              {saving
                ? "Enviando..."
                : isEditMode && !isEditingDraft
                  ? "Salvar Edição"
                  : "Enviar Diário"}
            </Button>
            {/* Salvar Rascunho: disponível em novo lançamento OU ao editar rascunho */}
            {(!isEditMode || isEditingDraft) && (
              <Button
                onClick={() => handleSave(true)}
                disabled={saving}
                variant="outline"
                className="w-full min-h-11 h-auto whitespace-normal text-sm py-3"
              >
                <Save className="w-4 h-4 mr-2" />
                Salvar Rascunho
              </Button>
            )}
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ── Styled sub-components ── */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 bg-card border border-border rounded-2xl p-4 shadow-card">
      {title && (
        <h3 className="text-sm font-display font-extrabold text-foreground uppercase tracking-wide border-b border-border pb-2">
          {title}
        </h3>
      )}
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5 flex-1 min-w-0">
      <label className="text-xs font-display font-bold text-primary uppercase tracking-wide">{label}</label>
      {children}
    </div>
  );
}

function FieldRow({ children }: { children: React.ReactNode }) {
  return <div className="flex gap-3">{children}</div>;
}

function PrazoExpiradoCard({
  date,
  prazoLabel,
  onBack,
}: {
  date: string;
  prazoLabel: string;
  onBack: () => void;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-3 shadow-card">
      <h3 className="text-base font-display font-bold text-foreground">⏰ Prazo expirado</h3>
      <p className="text-sm text-muted-foreground">
        O prazo para lançar o diário do dia {formatDateBRShort(date)} foi encerrado.
      </p>
      <p className="text-xs text-muted-foreground">
        Prazo permitido: {prazoLabel}. Entre em contato com o administrador para liberar este lançamento.
      </p>
      <Button variant="outline" className="w-full" onClick={onBack}>
        Voltar
      </Button>
    </div>
  );
}

function ComboioAbastInfo({ fleet, date }: { fleet: string; date: string }) {
  const [abast, setAbast] = useState<any[]>([]);

  useEffect(() => {
    if (!fleet || !date) return;
    supabase
      .from("abastecimentos")
      .select("*")
      .eq("equipment_fleet", fleet)
      .eq("data", date)
      .in("fonte", ["comboio", "tanque"])
      .then(({ data }) => { if (data && data.length > 0) setAbast(data); });
  }, [fleet, date]);

  if (abast.length === 0) return null;

  const totalLitros = abast.reduce((s, a) => s + (a.litros || 0), 0);

  return (
    <div className="mx-4 bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-1">
      <p className="text-xs font-bold text-blue-700">🚛 Abastecido pelo Comboio hoje</p>
      {abast.map((a, i) => (
        <div key={i} className="text-xs text-blue-600 flex gap-3">
          <span>{a.litros.toFixed(1)} L</span>
          {a.comboio_fleet && <span>Comboio: {a.comboio_fleet}</span>}
          {a.hora && <span>{a.hora}</span>}
          {a.lubrificado && <span>🔧 Lubrificado</span>}
        </div>
      ))}
      <p className="text-xs font-bold text-blue-700 border-t border-blue-200 pt-1">Total: {totalLitros.toFixed(1)} L</p>
    </div>
  );
}
