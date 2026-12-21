import { useNavState } from "@/hooks/useNavState";
import { buildSaidaTerceirosComboioRow } from "@/lib/tanqueAbastecimento";
import { useState, useEffect, useMemo } from "react";
import { fmtNum } from "@/lib/fmt";
import { loadIsFuelGestor } from "@/lib/fuelGestor";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArrowLeft, Plus, Fuel, Loader2, Filter, Trash2, Clock, Truck, Droplets, ChevronDown, Pencil } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { supabase } from "@/integrations/supabase/client";
import ProgramacoesDoDia from "@/components/ProgramacoesDoDia";
import { useEquipamentoTipos } from "@/hooks/useEquipamentoTipos";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useDesktopWorkspace } from "@/hooks/useDesktopWorkspace";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import { loadFuelEquipment, loadFuelOperatorNames } from "@/lib/abastecimentoCatalog";
import { toast } from "sonner";

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

const VEHICLE_PREFIXES = ["CM", "CC", "CP", "CE", "CB", "VT", "MCO", "BUS"];
const MACARICO_TYPE_VALUE = "MACARICO";
const GALAO_TYPE_VALUE = "GALAO";
const VEICULOS_TYPE_VALUE = "VEICULOS";
const COMBOIO_GRU_DESTINO = "COMBOIO GRU";
const GALAO_LIMPEZA_DESTINO = "GALÃO LIMPEZA";

function isVehicleFleet(frota: string) {
  return VEHICLE_PREFIXES.some(p => frota.toUpperCase().startsWith(p));
}

function normalizeTypeValue(v: string) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

function isMacaricoType(tipo: string) {
  return normalizeTypeValue(tipo) === MACARICO_TYPE_VALUE;
}

function isGalaoType(tipo: string) {
  return normalizeTypeValue(tipo) === GALAO_TYPE_VALUE;
}

function isVeiculosType(tipo: string) {
  return normalizeTypeValue(tipo) === VEICULOS_TYPE_VALUE;
}

function buildExtraVehicleDestinations() {
  return [{
    id: "destino-comboio-gru",
    frota: COMBOIO_GRU_DESTINO,
    nome: COMBOIO_GRU_DESTINO,
    categoria_rdo: "VEÍCULOS",
  }];
}

function buildGalaoDestinations() {
  return [{
    id: "destino-galao-limpeza",
    frota: GALAO_LIMPEZA_DESTINO,
    nome: GALAO_LIMPEZA_DESTINO,
    categoria_rdo: "GALÃO",
  }];
}

interface EntradaAbastecimento {
  id: string;
  hora: string;
  tipoEquipamento: string;
  subtipoEquipamento: string;
  frota: string;
  medicao: string;
  litros: string;
  ogs: string;
  lubrificado: boolean;
  lavado: boolean;
}

function novaEntrada(): EntradaAbastecimento {
  return {
    id: crypto.randomUUID(),
    hora: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    tipoEquipamento: "",
    subtipoEquipamento: "",
    frota: "",
    medicao: "",
    litros: "",
    ogs: "",
    lubrificado: false,
    lavado: false,
  };
}

interface AbastecimentoRow {
  id: string;
  equipment_fleet: string;
  equipment_type: string;
  data: string;
  hora: string;
  litros: number;
  horimetro: number;
  km_odometro: number;
  fonte: string;
  comboio_fleet: string;
  motorista_comboio: string;
  lubrificador: string;
  fornecedor: string;
  lubrificado: boolean;
  lavado: boolean;
  ogs: string;
  observacao: string;
  saldo_inicial: number;
  created_by?: string;
}

interface ReposicaoRow {
  id: string;
  company_id: string;
  comboio_fleet: string;
  litros: number;
  data: string;
  hora?: string | null;
  fornecedor?: string | null;
  lubrificador?: string | null;
  observacao?: string | null;
  created_by?: string | null;
  created_at?: string | null;
}

interface LancamentoVisual {
  id: string;
  tipo: "saida" | "entrada";
  data: string;
  hora: string;
  litros: number;
  createdBy?: string | null;
  // Saída
  equipment_fleet?: string;
  equipment_type?: string;
  comboio_fleet?: string;
  ogs?: string;
  lubrificado?: boolean;
  lavado?: boolean;
  horimetro?: number;
  km_odometro?: number;
  fonte?: string;
  observacao?: string;
  rawAbastecimento?: AbastecimentoRow;
  // Entrada
  fornecedor?: string | null;
  lubrificador?: string | null;
  rawReposicao?: ReposicaoRow;
}

interface ExtratoReservatorioRow {
  id: string;
  timestamp: string;
  data: string;
  hora: string;
  tipo: "entrada" | "saida";
  litros: number;
  fornecedor?: string | null;
  lubrificador?: string | null;
  equipamento?: string | null;
  ogs?: string | null;
  saldoApos: number;
}

const FONTE_CONFIG: Record<string, { label: string; color: string; emoji: string }> = {
  comboio: { label: "Comboio",  color: "bg-blue-50 text-blue-700 border-blue-200",   emoji: "🚛" },
  posto:   { label: "Posto",    color: "bg-green-50 text-green-700 border-green-200", emoji: "⛽" },
  shelbox: { label: "Shelbox",  color: "bg-purple-50 text-purple-700 border-purple-200", emoji: "💳" },
  manual:  { label: "Manual",   color: "bg-gray-50 text-gray-600 border-gray-200",    emoji: "📝" },
  tanque:  { label: "Tanque",   color: "bg-amber-50 text-amber-700 border-amber-200", emoji: "🛢️" },
  terceiros: { label: "Terceiros", color: "bg-pink-50 text-pink-700 border-pink-200", emoji: "🤝" },
};

function fmtDate(d: string) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function buildOgsOptions(ogsData: any[]) {
  const options: { value: string; label: string }[] = [];
  const seen = new Set<string>();
  // 000 primeiro, resto decrescente
  const sorted = [...ogsData].sort((a, b) => {
    if (a.ogs_number === "000") return -1;
    if (b.ogs_number === "000") return 1;
    return parseInt(b.ogs_number) - parseInt(a.ogs_number);
  });
  sorted.forEach((o: any) => {
    if (!o.ogs_number) return;
    const addrs = o.location_address
      ? o.location_address.split(";").map((s: string) => s.trim()).filter(Boolean)
      : [];
    if (addrs.length === 0) {
      const key = o.ogs_number;
      if (!seen.has(key)) { seen.add(key); options.push({ value: o.ogs_number, label: `${o.ogs_number} — ${o.client_name || ""}` }); }
    } else {
      addrs.forEach((addr: string) => {
        const key = `${o.ogs_number}|${addr}`;
        if (!seen.has(key)) { seen.add(key); options.push({ value: `${o.ogs_number} | ${addr}`, label: `${o.ogs_number} — ${o.client_name || ""} — ${addr}` }); }
      });
    }
  });
  return options;
}

function DesktopAbastecimentoHeader({ goBack }: { goBack: () => void }) {
  const { trail, goTo } = useNavigationTrail({ label: "WF Abastecimento" });
  return (
    <header className="bg-header-gradient text-primary-foreground">
      <div className="flex items-center gap-4 px-8 py-5">
        <button type="button" onClick={goBack} aria-label="Voltar" className="flex h-12 w-12 items-center justify-center rounded-lg hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><ArrowLeft className="h-5 w-5" /></button>
        <div><h1 className="text-2xl font-semibold">WF Abastecimento</h1><p className="text-sm text-primary-foreground/90">Comboio, Posto e Shelbox</p></div>
      </div>
      <div className="px-8 pb-3"><NavigationTrail trail={trail} onSelect={goTo} /></div>
    </header>
  );
}

export default function AbastecimentoHome() {
  const navigate = useNavigate();
  const isDesktop = useDesktopWorkspace();
  const [searchParams] = useSearchParams();
  const origem = searchParams.get("origem") || "";
  const goBack = useSmartBack(origem === "gestao-frotas" ? "/gestao-frotas" : "/");
  const { categorias } = useEquipamentoTipos();

  // ── Dados da tela principal ──
  const [abastecimentos, setAbastecimentos] = useState<AbastecimentoRow[]>([]);
  const [reposicoes, setReposicoes] = useState<ReposicaoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtroFonte, setFiltroFonte] = useNavState("AbastecimentoHome.filtroFonte", "todas");
  const [filtroFrota, setFiltroFrota] = useNavState("AbastecimentoHome.filtroFrota", "");
  const [filtroDataInicio, setFiltroDataInicio] = useNavState("AbastecimentoHome.filtroDataInicio", "");
  const [filtroDataFim, setFiltroDataFim] = useNavState("AbastecimentoHome.filtroDataFim", "");
  const [filtroTipoEquipamento, setFiltroTipoEquipamento] = useNavState("AbastecimentoHome.filtroTipoEquipamento", "");
  const [filtroOgs, setFiltroOgs] = useNavState("AbastecimentoHome.filtroOgs", "");
  const [extratoComboioFrota, setExtratoComboioFrota] = useNavState("AbastecimentoHome.extratoComboioFrota", "");
  const [extratoRows, setExtratoRows] = useState<ExtratoReservatorioRow[]>([]);
  const [extratoSaldoAtual, setExtratoSaldoAtual] = useState(0);
  const [extratoLoading, setExtratoLoading] = useState(false);

  // ── Modal de lançamento ──
  const [modal, setModal] = useState(false);
  const [modalCarga, setModalCarga] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [salvandoCarga, setSalvandoCarga] = useState(false);

  // ── Dados de suporte ──
  const [equipamentos, setEquipamentos] = useState<any[]>([]);
  const [ogsData, setOgsData] = useState<any[]>([]);
  const [motoristas, setMotoristas] = useState<string[]>([]);
  const [lubrificadores, setLubrificadores] = useState<string[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [isFuelAdmin, setIsFuelAdmin] = useState(false);
  const [isGestor, setIsGestor] = useState(false);

  // Filtro de visualização em Meus/Todos os Lançamentos (oculto por padrão)
  const [lancFiltroDia, setLancFiltroDia] = useNavState("AbastecimentoHome.lancFiltroDia", "");
  const [verTodos, setVerTodos] = useNavState("AbastecimentoHome.verTodos", false);
  const [tanqueSaldo, setTanqueSaldo] = useState<{ nome: string; saldo: number } | null>(null);

  // ── Modal edição ──
  const [editingRow, setEditingRow] = useState<AbastecimentoRow | null>(null);
  const [editingReposicao, setEditingReposicao] = useState<ReposicaoRow | null>(null);
  const [editLitros, setEditLitros] = useState("");
  const [editMedicao, setEditMedicao] = useState("");
  const [editOgs, setEditOgs] = useState("");
  const [editLubrificado, setEditLubrificado] = useState(false);
  const [editLavado, setEditLavado] = useState(false);
  const [editObs, setEditObs] = useState("");
  const [editFornecedor, setEditFornecedor] = useState("");
  const [editLubrificadorReposicao, setEditLubrificadorReposicao] = useState("");
  const [salvandoEdit, setSalvandoEdit] = useState(false);
  const [abastConfig, setAbastConfig] = useState<{ motoristas: string[]; lubrificadores: string[]; fornecedores_diesel: string[] }>({ motoristas: [], lubrificadores: [], fornecedores_diesel: [] });

  // ── Estado do formulário de lançamento ──
  const [fonte, setFonte] = useState<"comboio" | "terceiros" | "posto" | "shelbox" | "manual">("comboio");
  const [data, setData] = useState(new Date().toISOString().split("T")[0]);
  const [motoristaComboio, setMotoristaComboio] = useState("");
  const [lubrificador, setLubrificador] = useState("");
  const [comboioFrota, setComboioFrota] = useState("");
  // Saldo persistente do comboio
  const [saldoComboio, setSaldoComboio] = useState<number>(0);  // vem do DB
  // Tanque (origem da carga do comboio): opcional, desconta do saldo do tanque
  const [tanquesCarga, setTanquesCarga] = useState<{ id: string; nome: string }[]>([]);
  const [modalAfericao, setModalAfericao] = useState(false);
  const [cargaTanqueId, setCargaTanqueId] = useState<string>("");
  const [buscandoSaldo, setBuscandoSaldo] = useState(false);
  const [fornecedor, setFornecedor] = useState("");
  const [observacao, setObservacao] = useState("");
  const [entradas, setEntradas] = useState<EntradaAbastecimento[]>([novaEntrada()]);
  // Terceiros abastecido pelo comboio
  const [tercEmpresa, setTercEmpresa] = useState(""); const [tercPlaca, setTercPlaca] = useState(""); const [tercModelo, setTercModelo] = useState("");
  const [tercLitros, setTercLitros] = useState(""); const [tercKm, setTercKm] = useState(""); const [tercOgs, setTercOgs] = useState("");
  const [tercEncarregado, setTercEncarregado] = useState(""); const [tercHora, setTercHora] = useState("");
  const [encarregadosTerc, setEncarregadosTerc] = useState<string[]>([]);
  useEffect(() => {
    if (!companyId) return;
    (supabase as any).from("employees").select("name").eq("company_id", companyId).eq("is_encarregado", true).order("name")
      .then(({ data }: any) => setEncarregadosTerc((data || []).map((e: any) => e.name).filter(Boolean)));
  }, [companyId]);

  // ── Estado do modal Controle de Carga (reservatório) ──
  const [cargaData, setCargaData] = useState(new Date().toISOString().split("T")[0]);
  const [cargaHora, setCargaHora] = useState(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  const [cargaComboioFrota, setCargaComboioFrota] = useState("");
  const [cargaFornecedor, setCargaFornecedor] = useState("");
  const [cargaLubrificador, setCargaLubrificador] = useState("");
  const [cargaLitros, setCargaLitros] = useState("");
  const [cargaObservacao, setCargaObservacao] = useState("");

  // Para posto/shelbox/manual — lançamento simples
  const [simpFrota, setSimpFrota] = useState("");
  const [simpTipoEquip, setSimpTipoEquip] = useState("");
  const [simpSubtipoEquip, setSimpSubtipoEquip] = useState("");
  const [simpHora, setSimpHora] = useState("");
  const [simpLitros, setSimpLitros] = useState("");
  const [simpMedicao, setSimpMedicao] = useState("");
  const [simpOgs, setSimpOgs] = useState("");
  const [simpFornecedor, setSimpFornecedor] = useState("");
  const [simpLubrificado, setSimpLubrificado] = useState(false);
  const [simpAutorizadoPor, setSimpAutorizadoPor] = useState("");

  useEffect(() => { buscarTudo(); }, []);

  async function buscarTudo() {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setLoading(false); return; }
    setUserId(user.id);
    const { data: profile } = await supabase
      .from("profiles")
      .select("company_id, perfil, role")
      .eq("user_id", user.id)
      .maybeSingle();

    const profileAny = profile as any;
    const cid = profileAny?.company_id || null;
    const roleNorm = String(profileAny?.role || "").toLowerCase();
    const perfilNorm = String(profileAny?.perfil || "").toLowerCase();
    const isAdminByProfile = perfilNorm === "administrador" || roleNorm === "admin" || roleNorm === "superadmin";

    setCompanyId(cid);
    if (!cid) {
      toast.error("Empresa não identificada. Confira seu perfil antes de carregar o Abastecimento.");
      setLoading(false);
      return;
    }

    const [abast, reposicoesRes, equipRows, ogsRes, cfgRes, opComboio, opLubri] = await Promise.all([
      supabase.from("abastecimentos").select("*").order("data", { ascending: false }).order("created_at", { ascending: false }).limit(3000),
      (supabase as any)
        .from("comboio_reposicoes")
        .select("id, company_id, comboio_fleet, litros, data, hora, fornecedor, lubrificador, observacao, created_by, created_at")
        .eq("company_id", cid)
        .order("data", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(3000),
      loadFuelEquipment(supabase, cid).catch((error) => {
        toast.error(`Erro ao carregar equipamentos: ${error.message}`);
        return [];
      }),
      (supabase as any).from("ogs_reference").select("ogs_number, client_name, location_address"),
      (supabase as any).from("abastecimento_config").select("*").eq("company_id", cid).maybeSingle(),
      // Habilitados para Comboio e Lubrificador (join manual via funcionario_id)
      (supabase as any).from("equipment_type_operators").select("funcionario_id").eq("equipment_type", "Comboio").eq("company_id", cid),
      (supabase as any).from("equipment_type_operators").select("funcionario_id").eq("equipment_type", "Lubrificador").eq("company_id", cid),
    ]);

    if (abast.data) setAbastecimentos(abast.data as AbastecimentoRow[]);
    if (reposicoesRes.data) setReposicoes(reposicoesRes.data as ReposicaoRow[]);
    setEquipamentos(equipRows);
    if (ogsRes.data) setOgsData(ogsRes.data);
    if (cfgRes.data) setAbastConfig(cfgRes.data);

    // Buscar nomes dos funcionários habilitados
    const idsComboio = (opComboio.data || []).map((r: any) => r.funcionario_id).filter(Boolean);
    const idsLubri = (opLubri.data || []).map((r: any) => r.funcionario_id).filter(Boolean);

    if (idsComboio.length > 0) {
      try { setMotoristas(await loadFuelOperatorNames(supabase, cid, idsComboio)); }
      catch (error) { toast.error(`Erro ao carregar motoristas: ${(error as Error).message}`); }
    }
    if (idsLubri.length > 0) {
      try { setLubrificadores(await loadFuelOperatorNames(supabase, cid, idsLubri)); }
      catch (error) { toast.error(`Erro ao carregar lubrificadores: ${(error as Error).message}`); }
    }
    // Checar se usuário pode gerenciar Abastecimento (admin de perfil, role Fuel/Super ou permissão explícita)
    const { data: roleAssignments } = await (supabase as any)
      .from("user_admin_roles")
      .select("role_id, admin_roles(name)")
      .eq("user_id", user.id)
      .eq("is_active", true);

    const roleIds = (roleAssignments || []).map((r: any) => r.role_id).filter(Boolean);
    const roleNames = (roleAssignments || []).map((r: any) => String(r.admin_roles?.name || "").toLowerCase());

    const rolePerms = roleIds.length > 0
      ? await (supabase as any)
          .from("admin_permissions")
          .select("resource, action")
          .in("role_id", roleIds)
      : { data: [] as any[] };

    const hasFuelRole = roleNames.some((n: string) => n.includes("fuel") || n.includes("abastec") || n.includes("super"));
    const hasFuelPermission = (rolePerms.data || []).some((p: any) => {
      const resource = String(p.resource || "").toLowerCase();
      const action = String(p.action || "").toLowerCase();
      const isFuelResource = resource === "abastecimentos" || resource === "all";
      const isAllowedAction = ["view_all", "manage", "view", "edit", "delete", "create"].includes(action);
      return isFuelResource && isAllowedAction;
    });

    setIsFuelAdmin(isAdminByProfile || hasFuelRole || hasFuelPermission);
    setIsGestor(await loadIsFuelGestor(supabase, user.id, profileAny));

    setLoading(false);
  }

  useEffect(() => {
    if (!companyId) return;
    (supabase as any).from("abastecimento_tanques").select("id, nome").eq("company_id", companyId).eq("ativo", true).order("nome")
      .then(({ data }: any) => setTanquesCarga(data || []));
    (supabase as any).from("abastecimento_tanque_saldos").select("nome, saldo_atual").eq("company_id", companyId).order("nome").limit(1)
      .then(({ data }: any) => setTanqueSaldo(data?.[0] ? { nome: data[0].nome, saldo: Number(data[0].saldo_atual) } : null));
  }, [companyId, abastecimentos, reposicoes]);

  const ogsOptions = useMemo(() => buildOgsOptions(ogsData), [ogsData]);
  const equipmentTypeOptions = useMemo(() => {
    const fromPainel = categorias.map((c) => ({ value: c.key, label: c.label }));
    const ensuredOptions = [...fromPainel];

    if (!ensuredOptions.some((opt) => isMacaricoType(opt.value))) {
      ensuredOptions.push({ value: MACARICO_TYPE_VALUE, label: "MAÇARICO" });
    }

    if (!ensuredOptions.some((opt) => isGalaoType(opt.value))) {
      ensuredOptions.push({ value: GALAO_TYPE_VALUE, label: "GALÃO" });
    }

    return ensuredOptions;
  }, [categorias]);

  function getSubtiposByTipo(tipo: string) {
    if (!tipo) return [] as Array<{ value: string; label: string }>;
    if (isMacaricoType(tipo)) return [{ value: MACARICO_TYPE_VALUE, label: "MAÇARICO" }];
    if (isGalaoType(tipo)) return [{ value: GALAO_TYPE_VALUE, label: "GALÃO" }];

    const categoria = categorias.find((c) => c.key === tipo);
    if (!categoria) return [] as Array<{ value: string; label: string }>;

    // Maçarico tem entrada própria no topo da lista (mantém o tipo MACARICO no histórico)
    return categoria.tipos.filter((t) => !isMacaricoType(t.tipoValor)).map((t) => ({ value: t.tipoValor, label: t.label }));
  }
  const fornecedoresList = abastConfig.fornecedores_diesel.length > 0 ? abastConfig.fornecedores_diesel : ["Posto Fremix", "Shell", "Rimacris", "Petrobrás"];
  const listMotoristas = motoristas;
  const listLubrificadores = lubrificadores;

  // Frotas de comboio — filtrar pelo tipo
  const frotasComboio = equipamentos.filter((e: any) =>
    e.tipo?.toLowerCase().includes("comboio")
  );

  useEffect(() => {
    if (!extratoComboioFrota && frotasComboio.length > 0) {
      setExtratoComboioFrota(frotasComboio[0].frota || "");
    }
    if (!cargaComboioFrota && frotasComboio.length === 1) {
      setCargaComboioFrota(frotasComboio[0].frota || "");
    }
  }, [frotasComboio, extratoComboioFrota, cargaComboioFrota]);

  useEffect(() => {
    if (!companyId || !extratoComboioFrota) {
      setExtratoRows([]);
      setExtratoSaldoAtual(0);
      return;
    }
    carregarExtratoReservatorio(extratoComboioFrota);
  }, [companyId, extratoComboioFrota]);

  function eventTimestamp(date?: string | null, hour?: string | null, fallback?: string | null) {
    if (date && hour) return new Date(`${date}T${hour}`).toISOString();
    if (date) return new Date(`${date}T00:00:00`).toISOString();
    if (fallback) return new Date(fallback).toISOString();
    return new Date(0).toISOString();
  }

  async function carregarExtratoReservatorio(frota: string) {
    if (!companyId || !frota) return;
    setExtratoLoading(true);
    try {
      const [saldoRes, reposicoesRes, saidasRes] = await Promise.all([
        (supabase as any)
          .from("comboio_saldo")
          .select("saldo_atual")
          .eq("company_id", companyId)
          .eq("comboio_fleet", frota)
          .maybeSingle(),
        (supabase as any)
          .from("comboio_reposicoes")
          .select("id, data, hora, litros, fornecedor, lubrificador, created_at")
          .eq("company_id", companyId)
          .eq("comboio_fleet", frota)
          .order("data", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(120),
        (supabase as any)
          .from("abastecimentos")
          .select("id, data, hora, litros, fornecedor, equipment_fleet, ogs, created_at")
          .eq("company_id", companyId)
          .eq("fonte", "comboio")
          .eq("comboio_fleet", frota)
          .order("data", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(240),
      ]);

      const saldoAtual = Number(saldoRes.data?.saldo_atual || 0);
      setExtratoSaldoAtual(saldoAtual);

      const entradas = (reposicoesRes.data || []).map((r: any) => ({
        id: `repo-${r.id}`,
        timestamp: eventTimestamp(r.data, r.hora, r.created_at),
        data: r.data || "",
        hora: r.hora || (r.created_at ? new Date(r.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""),
        tipo: "entrada" as const,
        litros: Number(r.litros || 0),
        fornecedor: r.fornecedor || null,
        lubrificador: r.lubrificador || null,
        equipamento: null,
        ogs: null,
        delta: Number(r.litros || 0),
      }));

      const saidas = (saidasRes.data || []).map((s: any) => ({
        id: `abast-${s.id}`,
        timestamp: eventTimestamp(s.data, s.hora, s.created_at),
        data: s.data || "",
        hora: s.hora || (s.created_at ? new Date(s.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""),
        tipo: "saida" as const,
        litros: Number(s.litros || 0),
        fornecedor: s.fornecedor || null,
        equipamento: s.equipment_fleet || null,
        ogs: s.ogs || null,
        delta: -Number(s.litros || 0),
      }));

      const eventos = [...entradas, ...saidas].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

      let runningAfter = saldoAtual;
      const extrato: ExtratoReservatorioRow[] = eventos.map((ev) => {
        const row: ExtratoReservatorioRow = {
          id: ev.id,
          timestamp: ev.timestamp,
          data: ev.data,
          hora: ev.hora,
          tipo: ev.tipo,
          litros: ev.litros,
          fornecedor: ev.fornecedor,
          lubrificador: ev.lubrificador,
          equipamento: ev.equipamento,
          ogs: ev.ogs,
          saldoApos: runningAfter,
        };
        runningAfter = runningAfter - ev.delta;
        return row;
      });

      setExtratoRows(extrato);
    } catch (e) {
      console.error("Erro ao carregar extrato do reservatório:", e);
      setExtratoRows([]);
    } finally {
      setExtratoLoading(false);
    }
  }

  function getEquipsByTipo(tipo: string, subtipo: string) {
    if (!tipo || !subtipo) return [];

    if (isGalaoType(tipo)) return buildGalaoDestinations();

    // Maçarico é equipamento cadastrado (tipo MAÇARICO) e gerenciado como os demais da frota.
    const subtipoNorm = isMacaricoType(tipo) ? MACARICO_TYPE_VALUE : normalizeTypeValue(subtipo);

    const baseOptions = (equipamentos as any[])
      .filter((e: any) => normalizeTypeValue(e?.tipo || "") === subtipoNorm)
      .filter((e: any, idx: number, arr: any[]) => idx === arr.findIndex((x: any) => String(x?.frota || "").toUpperCase() === String(e?.frota || "").toUpperCase()));

    if (isVeiculosType(tipo)) {
      return [...buildExtraVehicleDestinations(), ...baseOptions];
    }

    return baseOptions;
  }

  function getFleetOptionLabel(equipment: any) {
    const frota = String(equipment?.frota || "").trim();
    const nome = String(equipment?.nome || "").trim();
    const placa = String(equipment?.placa || "").trim();

    if (!frota) return nome || placa || "-";

    const isVehicle = isVehicleFleet(frota) || String(equipment?.categoria_rdo || "").toUpperCase() === "VEÍCULOS";

    if (isVehicle) {
      if (placa) return `${frota} — ${placa}`;
      if (nome && nome.toUpperCase() !== frota.toUpperCase()) return `${frota} — ${nome}`;
    }

    return frota;
  }

  const totalAbastecido = useMemo(
    () => fonte === "terceiros"
      ? (parseFloat(String(tercLitros).replace(",", ".")) || 0)
      : entradas.reduce((s, e) => s + (Number(e.litros) || 0), 0),
    [entradas, fonte, tercLitros]
  );
  // Saldo projetado durante o lançamento de abastecimento
  const saldoAtualCalculado = saldoComboio - totalAbastecido;
  // Buscar saldo persistente do comboio quando frota mudar
  async function buscarSaldoComboio(frota: string) {
    if (!frota || !companyId) { setSaldoComboio(0); return; }
    setBuscandoSaldo(true);
    const { data } = await (supabase as any)
      .from("comboio_saldo")
      .select("saldo_atual")
      .eq("company_id", companyId)
      .eq("comboio_fleet", frota)
      .maybeSingle();
    setSaldoComboio(data?.saldo_atual ?? 0);
    setBuscandoSaldo(false);
  }
  function abrirEdicao(a: AbastecimentoRow) {
    setEditingReposicao(null);
    setEditingRow(a);
    setEditLitros(String(a.litros || ""));
    setEditMedicao(String(a.horimetro || a.km_odometro || ""));
    setEditOgs(a.ogs || "");
    setEditLubrificado(!!a.lubrificado);
    setEditLavado(!!a.lavado);
    setEditObs(a.observacao || "");
  }

  function abrirEdicaoReposicao(r: ReposicaoRow) {
    setEditingRow(null);
    setEditingReposicao(r);
    setEditLitros(String(r.litros || ""));
    setEditFornecedor(r.fornecedor || "");
    setEditLubrificadorReposicao(r.lubrificador || "");
    setEditObs(r.observacao || "");
  }

  async function ajustarSaldoComboio(comboioFleet: string, delta: number) {
    if (!companyId || !comboioFleet || !delta) return;

    const { data: saldoAtualDb } = await (supabase as any)
      .from("comboio_saldo")
      .select("saldo_atual")
      .eq("company_id", companyId)
      .eq("comboio_fleet", comboioFleet)
      .maybeSingle();

    const saldoAtualNumero = Number(saldoAtualDb?.saldo_atual || 0);
    const novoSaldo = saldoAtualNumero + delta;

    const { data: currentUser } = await supabase.auth.getUser();
    const currentUserId = currentUser.user?.id;

    await (supabase as any).from("comboio_saldo").upsert(
      {
        company_id: companyId,
        comboio_fleet: comboioFleet,
        saldo_atual: novoSaldo,
        updated_by: currentUserId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "company_id,comboio_fleet" }
    );

    if (comboioFrota === comboioFleet) setSaldoComboio(novoSaldo);
    if (extratoComboioFrota === comboioFleet) carregarExtratoReservatorio(comboioFleet);
  }

  async function salvarEdicao() {
    if (!editingRow) return;
    setSalvandoEdit(true);
    try {
      const litrosInformado = parseFloat(String(editLitros).replace(",", "."));
      const litrosAplicado = Number.isFinite(litrosInformado) ? litrosInformado : Number(editingRow.litros || 0);
      const medicaoVal = editMedicao ? parseFloat(String(editMedicao).replace(",", ".")) : null;

      const { error: updateError } = await (supabase as any)
        .from("abastecimentos")
        .update({
          litros: litrosAplicado,
          horimetro: !isVehicleFleet(editingRow.equipment_fleet) ? medicaoVal : null,
          km_odometro: isVehicleFleet(editingRow.equipment_fleet) ? medicaoVal : null,
          ogs: editOgs || null,
          lubrificado: editLubrificado,
          lavado: editLavado,
          observacao: editObs || null,
        })
        .eq("id", editingRow.id);

      if (updateError) throw updateError;

      // Se editar uma saída de comboio, ajustar saldo do reservatório pela diferença de litros.
      if ((editingRow.fonte === "comboio" || editingRow.fonte === "terceiros") && editingRow.comboio_fleet) {
        const litrosAnterior = Number(editingRow.litros || 0);
        const deltaSaldo = litrosAnterior - litrosAplicado;
        if (deltaSaldo !== 0) {
          await ajustarSaldoComboio(editingRow.comboio_fleet, deltaSaldo);
        }
      }

      setEditingRow(null);
      buscarTudo();
    } catch (e) {
      console.error(e);
      alert("Não foi possível salvar a edição do lançamento.");
    } finally {
      setSalvandoEdit(false);
    }
  }

  async function salvarEdicaoReposicao() {
    if (!editingReposicao) return;

    const litrosNovo = Number(String(editLitros).replace(",", "."));
    if (!Number.isFinite(litrosNovo) || litrosNovo <= 0) return;

    setSalvandoEdit(true);
    try {
      await (supabase as any)
        .from("comboio_reposicoes")
        .update({
          litros: litrosNovo,
          fornecedor: editFornecedor || null,
          lubrificador: editLubrificadorReposicao || null,
          observacao: editObs || null,
        })
        .eq("id", editingReposicao.id);

      const delta = litrosNovo - Number(editingReposicao.litros || 0);
      await ajustarSaldoComboio(editingReposicao.comboio_fleet, delta);

      setEditingReposicao(null);
      buscarTudo();
    } catch (e) {
      console.error(e);
    } finally {
      setSalvandoEdit(false);
    }
  }

  async function excluirLancamento(id: string) {
    if (!confirm("Tem certeza que deseja excluir este lançamento?")) return;

    const row = abastecimentos.find((a) => a.id === id);
    const { error: deleteError } = await (supabase as any).from("abastecimentos").delete().eq("id", id);
    if (deleteError) {
      console.error(deleteError);
      alert("Não foi possível excluir o lançamento.");
      return;
    }

    // Se excluir uma saída de comboio, devolver os litros ao saldo do reservatório.
    if ((row?.fonte === "comboio" || row?.fonte === "terceiros") && row.comboio_fleet) {
      await ajustarSaldoComboio(row.comboio_fleet, Number(row.litros || 0));
    }

    buscarTudo();
  }

  async function excluirReposicao(r: ReposicaoRow) {
    if (!confirm("Tem certeza que deseja excluir este lançamento de entrada?")) return;

    await (supabase as any).from("comboio_reposicoes").delete().eq("id", r.id);
    await ajustarSaldoComboio(r.comboio_fleet, -Number(r.litros || 0));
    buscarTudo();
  }
  function resetForm() {
    setFonte("comboio");
    setData(new Date().toISOString().split("T")[0]);
    setMotoristaComboio(""); setLubrificador(""); setComboioFrota("");
    // auto-select se só um comboio
    if (frotasComboio.length === 1) setComboioFrota(frotasComboio[0].frota);
    setSaldoComboio(0); setFornecedor(""); setObservacao("");
    setEntradas([novaEntrada()]);
    setTercEmpresa(""); setTercPlaca(""); setTercModelo(""); setTercLitros(""); setTercKm(""); setTercOgs(""); setTercEncarregado(""); setTercHora("");
    setSimpFrota(""); setSimpTipoEquip(""); setSimpSubtipoEquip(""); setSimpHora(""); setSimpLitros("");
    setSimpMedicao(""); setSimpOgs(""); setSimpFornecedor("");
    setSimpLubrificado(false); setSimpAutorizadoPor("");
  }

  function resetModalCarga() {
    setCargaData(new Date().toISOString().split("T")[0]);
    setCargaHora(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    setCargaComboioFrota(frotasComboio.length === 1 ? (frotasComboio[0].frota || "") : "");
    setCargaFornecedor("");
    setCargaLubrificador("");
    setCargaLitros("");
    setCargaObservacao("");
    setCargaTanqueId("");
  }

  async function salvarControleCarga() {
    if (!companyId) return;
    const litrosNum = Number(cargaLitros);
    if (!cargaComboioFrota || !litrosNum || litrosNum <= 0 || !cargaLubrificador) return;

    setSalvandoCarga(true);
    try {
      const { data: currentUser } = await supabase.auth.getUser();
      const currentUserId = currentUser.user?.id;

      const { data: saldoAtualDb } = await (supabase as any)
        .from("comboio_saldo")
        .select("saldo_atual")
        .eq("company_id", companyId)
        .eq("comboio_fleet", cargaComboioFrota)
        .maybeSingle();

      const saldoAtualNumero = Number(saldoAtualDb?.saldo_atual || 0);
      const novoSaldo = saldoAtualNumero + litrosNum;

      await (supabase as any).from("comboio_reposicoes").insert({
        company_id: companyId,
        comboio_fleet: cargaComboioFrota,
        litros: litrosNum,
        data: cargaData,
        hora: cargaHora || null,
        fornecedor: cargaTanqueId ? null : (cargaFornecedor || null),
        lubrificador: cargaLubrificador || null,
        observacao: cargaObservacao || null,
        tanque_id: cargaTanqueId || null,
        created_by: currentUserId,
      });

      await (supabase as any).from("comboio_saldo").upsert(
        { company_id: companyId, comboio_fleet: cargaComboioFrota, saldo_atual: novoSaldo, updated_by: currentUserId, updated_at: new Date().toISOString() },
        { onConflict: "company_id,comboio_fleet" }
      );

      if (comboioFrota === cargaComboioFrota) {
        setSaldoComboio(novoSaldo);
      }
      if (extratoComboioFrota === cargaComboioFrota) {
        carregarExtratoReservatorio(cargaComboioFrota);
      }

      setModalCarga(false);
      resetModalCarga();
      buscarTudo();
    } catch (e) {
      console.error(e);
    } finally {
      setSalvandoCarga(false);
    }
  }

  function updateEntrada(idx: number, field: keyof EntradaAbastecimento, value: any) {
    const updated = [...entradas];
    if (field === "tipoEquipamento") {
      updated[idx] = { ...updated[idx], tipoEquipamento: value, subtipoEquipamento: "", frota: "" };
    } else if (field === "subtipoEquipamento") {
      updated[idx] = { ...updated[idx], subtipoEquipamento: value, frota: "" };
    } else {
      updated[idx] = { ...updated[idx], [field]: value };
    }
    setEntradas(updated);
  }

  async function salvar() {
    if (!companyId) {
      alert("Aguarde o carregamento da empresa e tente novamente.");
      return;
    }

    setSalvando(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const base = { data, created_by: user?.id, company_id: companyId, fonte };

      if (fonte === "comboio") {
        if (!comboioFrota) {
          alert("Selecione a frota do comboio antes de salvar o abastecimento.");
          return;
        }

        const entradasComDados = entradas.filter((e) => e.tipoEquipamento || e.subtipoEquipamento || e.frota || e.litros || e.medicao || e.ogs);
        const entradasIncompletas = entradasComDados.filter((e) => !e.tipoEquipamento || !e.subtipoEquipamento || !e.frota || !e.litros);
        if (entradasIncompletas.length > 0) {
          alert("Existem entradas incompletas. Preencha Tipo, Subtipo, Frota e Litros em cada linha.");
          return;
        }

        // Salva uma linha por entrada completa de abastecimento
        const rows = entradasComDados.map((e) => ({
          ...base,
          hora: e.hora || null,
          equipment_fleet: e.frota,
          equipment_type: e.subtipoEquipamento || e.tipoEquipamento || null,
          litros: parseFloat(String(e.litros).replace(",", ".")),
          horimetro: !isVehicleFleet(e.frota) && e.medicao ? parseFloat(String(e.medicao).replace(",", ".")) : null,
          km_odometro: isVehicleFleet(e.frota) && e.medicao ? parseFloat(String(e.medicao).replace(",", ".")) : null,
          ogs: e.ogs || null,
          lubrificado: e.lubrificado,
          lavado: e.lavado,
          comboio_fleet: comboioFrota,
          motorista_comboio: motoristaComboio || null,
          lubrificador: lubrificador || null,
          fornecedor: fornecedor || null,
          observacao: observacao || null,
        })).filter((r) => Number.isFinite(r.litros) && r.litros > 0);

        if (rows.length === 0) {
          alert("Adicione pelo menos um abastecimento com litros válidos para salvar.");
          return;
        }

        const { error: insertError } = await (supabase as any).from("abastecimentos").insert(rows);
        if (insertError) throw insertError;

        // Atualizar saldo persistente do comboio após a saída para equipamentos
        const novoSaldo = saldoAtualCalculado;
        const { data: currentUser } = await supabase.auth.getUser();
        const currentUserId = currentUser.user?.id;

        const { error: saldoError } = await (supabase as any).from("comboio_saldo").upsert(
          { company_id: companyId, comboio_fleet: comboioFrota, saldo_atual: novoSaldo, updated_by: currentUserId, updated_at: new Date().toISOString() },
          { onConflict: "company_id,comboio_fleet" }
        );
        if (saldoError) throw saldoError;
      } else if (fonte === "terceiros") {
        const litrosT = parseFloat(String(tercLitros).replace(",", "."));
        if (!comboioFrota) { alert("Selecione a frota do comboio."); return; }
        if (!tercEmpresa.trim() || !tercPlaca.trim() || !tercOgs || !tercEncarregado || !Number.isFinite(litrosT) || litrosT <= 0) {
          alert("Preencha Empresa, Placa, Litros, OGS e Encarregado."); return;
        }
        if (litrosT > saldoComboio && !window.confirm(`A saída (${fmtNum(litrosT)} L) é maior que o saldo do comboio (${fmtNum(saldoComboio)} L). Lançar mesmo assim?`)) return;
        const { error: insertError } = await (supabase as any).from("abastecimentos").insert(buildSaidaTerceirosComboioRow(
          { companyId, userId: user?.id || "", data, hora: tercHora, litros: litrosT, medidor: tercKm ? parseFloat(String(tercKm).replace(",", ".")) : null, ogs: tercOgs, lubrificador: lubrificador, encarregado: tercEncarregado, observacao },
          { placa: tercPlaca, modelo: tercModelo, empresa: tercEmpresa, comboioFleet: comboioFrota, motorista: motoristaComboio },
        ));
        if (insertError) throw insertError;
        const { error: saldoError } = await (supabase as any).from("comboio_saldo").upsert(
          { company_id: companyId, comboio_fleet: comboioFrota, saldo_atual: saldoAtualCalculado, updated_by: user?.id, updated_at: new Date().toISOString() },
          { onConflict: "company_id,comboio_fleet" }
        );
        if (saldoError) throw saldoError;
      } else {
        if (!simpFrota || !simpLitros) {
          alert("Preencha Frota e Litros para salvar.");
          return;
        }

        const { error: insertError } = await supabase.from("abastecimentos").insert({
          ...base,
          hora: simpHora || null,
          equipment_fleet: simpFrota,
          equipment_type: simpSubtipoEquip || simpTipoEquip || null,
          litros: parseFloat(String(simpLitros).replace(",", ".")),
          horimetro: simpMedicao ? parseFloat(String(simpMedicao).replace(",", ".")) : null,
          ogs: simpOgs || null,
          fornecedor: simpFornecedor || null,
          lubrificado: simpLubrificado,
          autorizado_por: fonte === "shelbox" ? (simpAutorizadoPor || null) : null,
          observacao: observacao || null,
        });
        if (insertError) throw insertError;
      }

      setModal(false);
      resetForm();
      buscarTudo();
    } catch (e) {
      console.error(e);
      alert("Não foi possível salvar o lançamento. Verifique os campos e tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  const filtrados = abastecimentos.filter(a => {
    if (filtroFonte !== "todas" && a.fonte !== filtroFonte) return false;
    if (filtroFrota && !a.equipment_fleet?.toLowerCase().includes(filtroFrota.toLowerCase())) return false;
    if (filtroDataInicio && a.data < filtroDataInicio) return false;
    if (filtroDataFim && a.data > filtroDataFim) return false;
    if (filtroTipoEquipamento && filtroTipoEquipamento !== "__todos__" && a.equipment_type !== filtroTipoEquipamento) return false;
    if (filtroOgs && !a.ogs?.toLowerCase().includes(filtroOgs.toLowerCase())) return false;
    return true;
  });
  
  const totalLitros = filtrados.reduce((s, a) => s + (a.litros || 0), 0);
  
  // Agrupar por equipamento_frota para o accordion
  const porEquipamento: Record<string, AbastecimentoRow[]> = {};
  filtrados.forEach(a => {
    const key = a.equipment_fleet || "Sem Frota";
    if (!porEquipamento[key]) porEquipamento[key] = [];
    porEquipamento[key].push(a);
  });

  return (
    <div className="min-h-screen bg-page">
      {isDesktop ? <DesktopAbastecimentoHeader goBack={goBack} /> : (
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <span className="block font-display font-extrabold text-sm text-primary-foreground">WF Abastecimento</span>
          <span className="block text-[11px] text-primary-foreground/80">Comboio, Posto e Shelbox</span>
        </div>
      </header>
      )}

      <div data-testid="abastecimento-content" className={isDesktop ? "mx-auto max-w-[1680px] px-8 py-8 space-y-4" : "max-w-4xl mx-auto px-4 py-6 space-y-4"}>

        {/* Programações do dia */}
        <ProgramacoesDoDia />

        {/* ── SALDOS (faixa compacta; o extrato completo fica em WF Relatórios) ── */}
        <div data-testid="faixa-saldos" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="bg-card border rounded-2xl px-4 py-3 flex items-center gap-3">
            <Fuel className="w-5 h-5 text-primary shrink-0" />
            <div className="min-w-0 flex-1">
              {frotasComboio.length > 1 ? (
                <Select value={extratoComboioFrota} onValueChange={setExtratoComboioFrota}>
                  <SelectTrigger className="h-8 rounded-lg text-xs w-full"><SelectValue placeholder="Comboio..." /></SelectTrigger>
                  <SelectContent>
                    {frotasComboio.map((e: any) => <SelectItem key={`saldo-${e.id}`} value={e.frota}>{e.frota} — {e.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-xs font-semibold text-muted-foreground uppercase">Comboio {extratoComboioFrota}</p>
              )}
              <p className="text-[11px] text-muted-foreground">Saldo no reservatório</p>
            </div>
            <span className={`text-xl font-bold ${extratoSaldoAtual < 0 ? "text-red-600" : "text-green-700"}`}>{extratoLoading ? "…" : `${fmtNum(extratoSaldoAtual)} L`}</span>
          </div>
          {tanqueSaldo && (
            <div className="bg-card border rounded-2xl px-4 py-3 flex items-center gap-3">
              <Fuel className="w-5 h-5 text-amber-600 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-muted-foreground uppercase">{tanqueSaldo.nome}</p>
                <p className="text-[11px] text-muted-foreground">Saldo do tanque</p>
              </div>
              <span className={`text-xl font-bold ${tanqueSaldo.saldo < 0 ? "text-red-600" : "text-green-700"}`}>{fmtNum(tanqueSaldo.saldo)} L</span>
            </div>
          )}
        </div>

        {/* ── AÇÕES DE LANÇAMENTO ── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <button
            onClick={() => { resetForm(); setModal(true); }}
            className="w-full bg-primary hover:bg-primary/90 text-white rounded-2xl p-4 shadow-md hover:shadow-lg transition-all border border-primary/50"
          >
            <div className="flex items-center justify-center gap-3">
              <Plus className="w-6 h-6" />
              <span className="font-display font-bold text-lg">+ Lançar Abastecimento</span>
            </div>
          </button>

          <button
            onClick={() => { resetModalCarga(); setModalCarga(true); }}
            className="w-full bg-primary hover:bg-primary/90 text-white rounded-2xl p-4 shadow-md hover:shadow-lg transition-all border border-primary/60"
          >
            <div className="flex items-center justify-center gap-3">
              <Fuel className="w-6 h-6" />
              <span className="font-display font-bold text-lg">+ Controle de Carga</span>
            </div>
          </button>

          <button
            onClick={() => setModalAfericao(true)}
            className="w-full bg-primary hover:bg-primary/90 text-white rounded-2xl p-4 shadow-md hover:shadow-lg transition-all border border-primary/60"
          >
            <div className="flex items-center justify-center gap-3">
              <Fuel className="w-6 h-6" />
              <span className="font-display font-bold text-lg">Aferição</span>
            </div>
          </button>
        </div>

        {isGestor && <button type="button" onClick={() => navigate("/abastecimento/tanque?aba=entrada")} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
          Recebeu combustível do fornecedor? Registrar entrada no tanque
        </button>}

        {/* ── MEUS/TODOS LANÇAMENTOS (COM FILTRO DE PERÍODO) ── */}
        {(() => {
          const lancamentosBase: LancamentoVisual[] = [
            ...abastecimentos.map((a) => ({
              id: a.id,
              tipo: "saida" as const,
              data: a.data,
              hora: a.hora || "",
              litros: Number(a.litros || 0),
              createdBy: a.created_by,
              equipment_fleet: a.equipment_fleet,
              equipment_type: a.equipment_type,
              comboio_fleet: a.comboio_fleet,
              ogs: a.ogs,
              lubrificado: a.lubrificado,
              lavado: a.lavado,
              horimetro: a.horimetro,
              km_odometro: a.km_odometro,
              fonte: a.fonte,
              observacao: a.observacao,
              rawAbastecimento: a,
            })),
            ...reposicoes.map((r) => ({
              id: r.id,
              tipo: "entrada" as const,
              data: r.data,
              hora: r.hora || "",
              litros: Number(r.litros || 0),
              createdBy: r.created_by,
              comboio_fleet: r.comboio_fleet,
              fornecedor: r.fornecedor,
              lubrificador: r.lubrificador,
              observacao: r.observacao,
              rawReposicao: r,
            })),
          ].sort((a, b) => `${b.data}T${b.hora || "00:00"}`.localeCompare(`${a.data}T${a.hora || "00:00"}`));

          const meusLancamentos = isFuelAdmin && verTodos
            ? lancamentosBase
            : lancamentosBase.filter((a) => a.createdBy === userId);

          const diaSel = lancFiltroDia || hojeSP();
          const lancamentosFiltrados = meusLancamentos.filter((a) => a.data === diaSel);
          const totalSaidasDia = lancamentosFiltrados.filter((a) => a.tipo === "saida").reduce((t, a) => t + a.litros, 0);
          const totalEntradasDia = lancamentosFiltrados.filter((a) => a.tipo === "entrada").reduce((t, a) => t + a.litros, 0);
          const ehHoje = diaSel === hojeSP();

          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Droplets className="w-4 h-4 text-primary" />
                <span className="text-sm font-display font-extrabold text-foreground uppercase tracking-wide">{isFuelAdmin && verTodos ? "Todos os lançamentos" : "Meus lançamentos"} · {ehHoje ? "hoje" : fmtDate(diaSel)}</span>
                {isFuelAdmin && (
                  <div className="flex rounded-lg border overflow-hidden text-xs ml-2">
                    {([["meus", "Meus"], ["todos", "Todos"]] as const).map(([v, l]) => (
                      <button key={v} type="button" onClick={() => setVerTodos(v === "todos")}
                        className={`px-3 py-1 font-semibold ${(v === "todos") === verTodos ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground"}`}>{l}</button>
                    ))}
                  </div>
                )}
                <div className="ml-auto flex items-center gap-2">
                  <Input type="date" value={diaSel} onChange={(e) => setLancFiltroDia(e.target.value)} className="h-9 w-40 rounded-xl" aria-label="Dia dos lançamentos" />
                  {!ehHoje && <Button type="button" variant="outline" size="sm" onClick={() => setLancFiltroDia("")}>Hoje</Button>}
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="text-operational-neutral">{lancamentosFiltrados.length} registro{lancamentosFiltrados.length !== 1 ? "s" : ""}</span>
                <span>Saídas: <b className="text-operational-value">{fmtNum(totalSaidasDia)} L</b></span>
                {totalEntradasDia > 0 && <span>Cargas: <b className="text-operational-value">{fmtNum(totalEntradasDia)} L</b></span>}
              </div>

              {(
                <div className="space-y-2">
                  {lancamentosFiltrados.length === 0 && (
                    <div className="text-xs text-muted-foreground bg-card border rounded-xl p-3">Nenhum lançamento neste dia.</div>
                  )}

                  {lancamentosFiltrados.map((a) => {
                    const podeEditarExcluir = isFuelAdmin || a.createdBy === userId;

                    if (a.tipo === "entrada") {
                      return (
                        <div key={`entrada-${a.id}`} className="bg-card border rounded-2xl p-3 space-y-1.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full border bg-green-50 text-green-700 border-green-200">⛽ Entrada</span>
                            <span className="text-xs text-muted-foreground ml-auto">{fmtDate(a.data)}{a.hora ? ` · ${a.hora}` : ""}</span>
                            {podeEditarExcluir && a.rawReposicao && (
                              <div className="flex gap-1 ml-1">
                                <button
                                  onClick={() => abrirEdicaoReposicao(a.rawReposicao!)}
                                  className="p-1.5 rounded-lg hover:bg-accent text-primary hover:text-accent-foreground transition-colors"
                                  title="Editar entrada"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => excluirReposicao(a.rawReposicao!)}
                                  className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                                  title="Excluir entrada"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            <Fuel className="w-4 h-4 text-green-600 shrink-0" />
                            <span className="text-sm font-bold">{a.comboio_fleet || "Comboio"}</span>
                            <span className="ml-auto text-sm font-bold text-green-700">+{fmtNum(a.litros)} L</span>
                          </div>

                          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                            {a.fornecedor && <span>🏭 {a.fornecedor}</span>}
                            {a.lubrificador && <span>👷 {a.lubrificador}</span>}
                            {a.observacao && <span>📝 {a.observacao}</span>}
                          </div>
                        </div>
                      );
                    }

                    const cfg = FONTE_CONFIG[a.fonte || "manual"] || FONTE_CONFIG.manual;
                    const medicao = a.horimetro ? `${fmtNum(a.horimetro)} h` : a.km_odometro ? `${fmtNum(a.km_odometro)} km` : null;

                    return (
                      <div key={`saida-${a.id}`} className="bg-card border rounded-2xl p-3 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${cfg.color}`}>{cfg.emoji} {cfg.label}</span>
                          <span className="text-xs text-muted-foreground ml-auto">{fmtDate(a.data)}{a.hora ? ` · ${a.hora}` : ""}</span>
                          {podeEditarExcluir && a.rawAbastecimento && (
                            <div className="flex gap-1 ml-1">
                              <button
                                onClick={() => abrirEdicao(a.rawAbastecimento!)}
                                className="p-1.5 rounded-lg hover:bg-accent text-primary hover:text-accent-foreground transition-colors"
                                title="Editar"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => excluirLancamento(a.id)}
                                className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                                title="Excluir"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          <Truck className="w-4 h-4 text-primary shrink-0" />
                          <span className="text-sm font-bold">{a.equipment_fleet}</span>
                          {a.equipment_type && <span className="text-xs text-muted-foreground">({a.equipment_type})</span>}
                          <span className="ml-auto text-sm font-bold text-operational">{fmtNum(a.litros)} L</span>
                        </div>

                        {(a.ogs || medicao || a.comboio_fleet) && (
                          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                            {a.comboio_fleet && <span>🚛 {a.comboio_fleet}</span>}
                            {a.ogs && <span>OGS: {a.ogs}</span>}
                            {medicao && <span>⏱ {medicao}</span>}
                          </div>
                        )}

                        <div className="flex gap-3 text-xs">
                          {a.lubrificado && <span className="text-green-600 font-medium">✓ Lubrificado</span>}
                          {a.lavado && <span className="text-blue-600 font-medium">✓ Lavado</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* Espaço pra rodapé */}
        <div className="h-24" />
      </div>


      {/* ── MODAL DE LANÇAMENTO (idêntico ao original) ── */}
      <Dialog open={modalAfericao} onOpenChange={setModalAfericao}>
        <DialogContent className="max-w-sm mx-2 rounded-2xl">
          <DialogHeader><DialogTitle className="font-display font-bold">Aferição</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">O que você vai aferir?</p>
          <div className="grid gap-2">
            <Button className="h-12" onClick={() => { setModalAfericao(false); navigate("/abastecimento/tanque?aba=afericao"); }}>🛢️ Tanque principal</Button>
            <Button className="h-12" variant="outline" onClick={() => { setModalAfericao(false); navigate("/abastecimento/afericao-comboio"); }}>🚛 Comboio</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={modal} onOpenChange={v => { if (!v) resetForm(); setModal(v); }}>
        <DialogContent className="max-w-lg mx-2 rounded-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="font-display font-bold">Lançar Abastecimento</DialogTitle></DialogHeader>

          <div className="space-y-4">
            {/* Fonte */}
            <div className="space-y-1.5">
              <span className="rdo-label">Tipo de Lançamento *</span>
              <div className="grid grid-cols-2 gap-2">
                {(["comboio", "terceiros"] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFonte(f)}
                    className={`py-2 px-3 rounded-xl text-sm font-semibold border transition-colors ${fonte === f ? "bg-primary text-white border-primary" : "bg-secondary border-border text-foreground hover:border-primary/50"}`}
                  >
                    {FONTE_CONFIG[f].emoji} {FONTE_CONFIG[f].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Data */}
            <div className="space-y-1.5">
              <span className="rdo-label">Data *</span>
              <Input type="date" value={data} onChange={e => setData(e.target.value)} className="h-11 rounded-xl" />
            </div>

            {/* ══ COMBOIO ══ */}
            {(fonte === "comboio" || fonte === "terceiros") && (
              <>
                {/* Frota do Comboio */}
                <div className="space-y-1.5">
                  <span className="rdo-label">Frota do Comboio *</span>
                  <Select value={comboioFrota} onValueChange={v => { setComboioFrota(v); buscarSaldoComboio(v); }}>
                    <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione o comboio..." /></SelectTrigger>
                    <SelectContent>
                      {frotasComboio.map((e: any) => (
                        <SelectItem key={e.id} value={e.frota}>{e.frota} — {e.nome}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Motorista + Lubrificador */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <span className="rdo-label">Motorista do Comboio</span>
                    <Select value={motoristaComboio} onValueChange={setMotoristaComboio}>
                      <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder={listMotoristas.length === 0 ? "Configure no Painel" : "Selecione..."} /></SelectTrigger>
                      <SelectContent>
                        {listMotoristas.map((nome: string) => (
                          <SelectItem key={nome} value={nome}>{nome}</SelectItem>
                        ))}
                        {listMotoristas.length === 0 && <div className="px-3 py-2 text-xs text-muted-foreground">Cadastre em Painel → Configurações de Abastecimento</div>}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <span className="rdo-label">Lubrificador</span>
                    <Select value={lubrificador} onValueChange={setLubrificador}>
                      <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder={listLubrificadores.length === 0 ? "Configure no Painel" : "Selecione..."} /></SelectTrigger>
                      <SelectContent>
                        {listLubrificadores.map((nome: string) => (
                          <SelectItem key={nome} value={nome}>{nome}</SelectItem>
                        ))}
                        {listLubrificadores.length === 0 && <div className="px-3 py-2 text-xs text-muted-foreground">Cadastre em Painel → Configurações de Abastecimento</div>}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Saldo projetado do reservatório */}
                <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-display font-extrabold text-primary uppercase tracking-wide flex items-center gap-2 border-b border-border pb-2">
                    <Fuel className="w-4 h-4" /> RESERVATÓRIO DO COMBOIO
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <span className="rdo-label">Saldo Atual (Litros)</span>
                      <div className={`h-11 rounded-xl border flex items-center px-3 font-bold text-sm ${saldoAtualCalculado < 0 ? "bg-red-50 border-red-300 text-red-700" : saldoAtualCalculado < 50 ? "bg-orange-50 border-orange-300 text-orange-700" : "bg-green-50 border-green-300 text-green-700"}`}>
                        {buscandoSaldo ? <Loader2 className="w-4 h-4 animate-spin" /> : <>{fmtNum(saldoAtualCalculado)} L</>}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <span className="rdo-label">Fornecedor do Abastecimento</span>
                      <Select value={fornecedor} onValueChange={setFornecedor}>
                        <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                        <SelectContent>
                          {fornecedoresList.map((f: string) => (
                            <SelectItem key={f} value={f}>{f}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {(saldoComboio > 0 || totalAbastecido > 0) && (
                    <div className="text-xs text-muted-foreground space-y-0.5 bg-muted/40 rounded-xl px-3 py-2">
                      {saldoComboio > 0 && <div>📦 Saldo anterior: <span className="font-semibold text-operational-value">{fmtNum(saldoComboio)} L</span></div>}
                      {totalAbastecido > 0 && <div>🚜 Abastecido agora: <span className="font-semibold text-orange-600">−{fmtNum(totalAbastecido)} L</span></div>}
                    </div>
                  )}
                </div>

                {fonte === "terceiros" && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-display font-extrabold text-muted-foreground uppercase tracking-wide flex items-center gap-2"><Truck className="w-4 h-4 text-primary" /> EQUIPAMENTO DE TERCEIROS</h3>
                    <div className="bg-card border border-border rounded-2xl p-3 space-y-2">
                      <Input value={tercEmpresa} onChange={e => setTercEmpresa(e.target.value)} placeholder="Empresa do equipamento *" className="h-9 rounded-lg text-xs" />
                      <div className="grid grid-cols-2 gap-2">
                        <Input value={tercPlaca} onChange={e => setTercPlaca(e.target.value.toUpperCase())} placeholder="Placa *" className="h-9 rounded-lg text-xs" />
                        <Input value={tercModelo} onChange={e => setTercModelo(e.target.value)} placeholder="Modelo" className="h-9 rounded-lg text-xs" />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <Input type="time" value={tercHora} onChange={e => setTercHora(e.target.value)} className="h-9 rounded-lg text-xs" />
                        <Input inputMode="decimal" value={tercLitros} onChange={e => setTercLitros(e.target.value)} placeholder="Litros *" className="h-9 rounded-lg text-xs" />
                        <Input inputMode="decimal" value={tercKm} onChange={e => setTercKm(e.target.value)} placeholder="Odômetro (km)" className="h-9 rounded-lg text-xs" />
                      </div>
                      <Select value={tercOgs} onValueChange={setTercOgs}>
                        <SelectTrigger className="h-9 rounded-lg text-xs"><SelectValue placeholder="OGS *" /></SelectTrigger>
                        <SelectContent>{ogsOptions.map(opt => (<SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>))}</SelectContent>
                      </Select>
                      <Select value={tercEncarregado} onValueChange={setTercEncarregado}>
                        <SelectTrigger className="h-9 rounded-lg text-xs"><SelectValue placeholder="Encarregado *" /></SelectTrigger>
                        <SelectContent>{encarregadosTerc.map(n => (<SelectItem key={n} value={n}>{n}</SelectItem>))}</SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground">Sai do saldo do comboio selecionado acima; não mexe no tanque.</p>
                    </div>
                  </div>
                )}

                {/* Abastecimentos de Frota */}
                {fonte === "comboio" && (
                <div className="space-y-3">
                  <h3 className="text-sm font-display font-extrabold text-muted-foreground uppercase tracking-wide flex items-center gap-2">
                    <Truck className="w-4 h-4 text-primary" /> ABASTECIMENTO DE FROTA
                  </h3>

                  {entradas.map((entry, idx) => {
                    const subtiposDoTipo = getSubtiposByTipo(entry.tipoEquipamento);
                    const equipsDoTipo = getEquipsByTipo(entry.tipoEquipamento, entry.subtipoEquipamento);
                    return (
                      <div key={entry.id} className="bg-card border border-border rounded-2xl p-3 space-y-2">
                        <div className="grid grid-cols-1 gap-2">
                          <Select value={entry.tipoEquipamento} onValueChange={v => updateEntrada(idx, "tipoEquipamento", v)}>
                            <SelectTrigger className="h-9 rounded-lg text-xs"><SelectValue placeholder="Tipo *" /></SelectTrigger>
                            <SelectContent>
                              {equipmentTypeOptions.map(opt => (
                                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Select value={entry.subtipoEquipamento} onValueChange={v => updateEntrada(idx, "subtipoEquipamento", v)} disabled={!entry.tipoEquipamento}>
                            <SelectTrigger className="h-9 rounded-lg text-xs"><SelectValue placeholder={entry.tipoEquipamento ? "Subtipo *" : "Selecione o tipo primeiro"} /></SelectTrigger>
                            <SelectContent>
                              {subtiposDoTipo.map(opt => (
                                <SelectItem key={`${entry.id}-${opt.value}`} value={opt.value}>{opt.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Select value={entry.frota} onValueChange={v => updateEntrada(idx, "frota", v)} disabled={!entry.subtipoEquipamento}>
                            <SelectTrigger className="h-9 rounded-lg text-xs"><SelectValue placeholder={entry.subtipoEquipamento ? "Frota *" : "Selecione o subtipo primeiro"} /></SelectTrigger>
                            <SelectContent>
                              {equipsDoTipo.map((e: any) => (
                                <SelectItem key={e.id} value={e.frota}>{getFleetOptionLabel(e)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <Input type="number" value={entry.litros} onChange={e => updateEntrada(idx, "litros", e.target.value)} className="h-9 rounded-lg text-xs col-span-1" placeholder="Litros *" />
                          <Input type="number" value={entry.medicao} onChange={e => updateEntrada(idx, "medicao", e.target.value)} className="h-9 rounded-lg text-xs col-span-2" placeholder="Hor / Odo" />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Select value={entry.ogs} onValueChange={v => updateEntrada(idx, "ogs", v)}>
                            <SelectTrigger className="h-9 rounded-lg text-xs"><SelectValue placeholder="OGS" /></SelectTrigger>
                            <SelectContent>
                              {ogsOptions.map(opt => (
                                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <div className="flex items-center gap-2">
                            <Checkbox checked={entry.lubrificado} onCheckedChange={v => updateEntrada(idx, "lubrificado", v)} />
                            <label className="text-xs">Lubrificado</label>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Checkbox checked={entry.lavado} onCheckedChange={v => updateEntrada(idx, "lavado", v)} />
                          <label className="text-xs">Lavado</label>
                        </div>
                        {entradas.length > 1 && (
                          <button onClick={() => setEntradas(entradas.filter((_, i) => i !== idx))} className="text-xs text-red-600 hover:underline">
                            Remover
                          </button>
                        )}
                      </div>
                    );
                  })}
                  <Button variant="outline" onClick={() => setEntradas([...entradas, novaEntrada()])} className="w-full h-9 text-xs gap-1">
                    <Plus className="w-3 h-3" /> Adicionar Entrada
                  </Button>
                </div>
                )}
              </>
            )}

            {/* ══ POSTO / SHELBOX / MANUAL ══ */}
            {fonte !== "comboio" && fonte !== "terceiros" && (
              <>
                <div className="grid grid-cols-1 gap-2">
                  <div className="space-y-1.5">
                    <span className="rdo-label">Tipo *</span>
                    <Select value={simpTipoEquip} onValueChange={v => { setSimpTipoEquip(v); setSimpSubtipoEquip(""); setSimpFrota(""); }}>
                      <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                      <SelectContent>
                        {equipmentTypeOptions.map(opt => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <span className="rdo-label">Subtipo *</span>
                    <Select value={simpSubtipoEquip} onValueChange={v => { setSimpSubtipoEquip(v); setSimpFrota(""); }} disabled={!simpTipoEquip}>
                      <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder={simpTipoEquip ? "Selecione..." : "Selecione o tipo primeiro"} /></SelectTrigger>
                      <SelectContent>
                        {getSubtiposByTipo(simpTipoEquip).map(opt => (
                          <SelectItem key={`simp-${opt.value}`} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <span className="rdo-label">Frota *</span>
                    <Select value={simpFrota} onValueChange={setSimpFrota} disabled={!simpSubtipoEquip}>
                      <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder={simpSubtipoEquip ? "Selecione..." : "Selecione o subtipo primeiro"} /></SelectTrigger>
                      <SelectContent>
                        {getEquipsByTipo(simpTipoEquip, simpSubtipoEquip).map((e: any) => (
                          <SelectItem key={e.id} value={e.frota}>{getFleetOptionLabel(e)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="time" value={simpHora} onChange={e => setSimpHora(e.target.value)} className="h-11 rounded-xl" placeholder="Hora" />
                  <Input type="number" value={simpLitros} onChange={e => setSimpLitros(e.target.value)} className="h-11 rounded-xl" placeholder="Litros *" />
                </div>
                <Input type="number" value={simpMedicao} onChange={e => setSimpMedicao(e.target.value)} className="h-11 rounded-xl" placeholder="Medição (Hor/KM)" />
                <Select value={simpOgs} onValueChange={setSimpOgs}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="OGS" /></SelectTrigger>
                  <SelectContent>
                    {ogsOptions.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={simpFornecedor} onValueChange={setSimpFornecedor}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Fornecedor" /></SelectTrigger>
                  <SelectContent>
                    {fornecedoresList.map((f: string) => (
                      <SelectItem key={f} value={f}>{f}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-2">
                  <Checkbox checked={simpLubrificado} onCheckedChange={v => setSimpLubrificado(v === true)} />
                  <label className="text-sm">Lubrificado</label>
                </div>
                {fonte === "shelbox" && (
                  <Input value={simpAutorizadoPor} onChange={e => setSimpAutorizadoPor(e.target.value)} className="h-11 rounded-xl" placeholder="Autorizado Por" />
                )}
              </>
            )}

            {/* Observação */}
            <div className="space-y-1.5">
              <span className="rdo-label">Observação</span>
              <Input value={observacao} onChange={e => setObservacao(e.target.value)} className="h-11 rounded-xl" placeholder="Adicione observações..." />
            </div>

            <Button onClick={salvar} disabled={salvando || ((fonte === "comboio" || fonte === "terceiros") && !comboioFrota)} className="w-full h-11 gap-2">
              {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {salvando ? "Salvando..." : "Salvar Lançamento"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── MODAL CONTROLE DE CARGA (RESERVATÓRIO) ── */}
      <Dialog open={modalCarga} onOpenChange={v => { if (!v) resetModalCarga(); setModalCarga(v); }}>
        <DialogContent className="max-w-lg mx-2 rounded-2xl max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="font-display font-bold">Controle de Carga do Reservatório</DialogTitle></DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <span className="rdo-label">Data *</span>
                <Input type="date" value={cargaData} onChange={e => setCargaData(e.target.value)} className="h-11 rounded-xl" />
              </div>
              <div className="space-y-1.5">
                <span className="rdo-label">Hora</span>
                <Input type="time" value={cargaHora} onChange={e => setCargaHora(e.target.value)} className="h-11 rounded-xl" />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="rdo-label">Frota do Comboio *</span>
              <Select value={cargaComboioFrota} onValueChange={setCargaComboioFrota}>
                <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                <SelectContent>
                  {frotasComboio.map((e: any) => (
                    <SelectItem key={`carga-${e.id}`} value={e.frota}>{e.frota} — {e.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {tanquesCarga.length > 0 && (
              <div className="space-y-1.5">
                <span className="rdo-label">Origem do combustível</span>
                <Select value={cargaTanqueId || "externo"} onValueChange={(v) => { setCargaTanqueId(v === "externo" ? "" : v); if (v !== "externo") setCargaFornecedor(""); }}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="externo">Posto externo / outro (não desconta do tanque)</SelectItem>
                    {tanquesCarga.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome} (desconta do saldo do tanque)</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className={cargaTanqueId ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2"}>
              <div className="space-y-1.5">
                <span className="rdo-label">Litros carregados *</span>
                <Input
                  type="number"
                  value={cargaLitros}
                  onChange={e => setCargaLitros(e.target.value)}
                  placeholder="Ex.: 5000"
                  className="h-11 rounded-xl"
                />
              </div>
              {!cargaTanqueId && <div className="space-y-1.5">
                <span className="rdo-label">Fornecedor</span>
                <Select value={cargaFornecedor} onValueChange={setCargaFornecedor}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                  <SelectContent>
                    {fornecedoresList.map((f: string) => (
                      <SelectItem key={`carga-forn-${f}`} value={f}>{f}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>}
            </div>

            <div className="space-y-1.5">
              <span className="rdo-label">Lubrificador responsável *</span>
              <Select value={cargaLubrificador} onValueChange={setCargaLubrificador}>
                <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder={listLubrificadores.length === 0 ? "Configure no Painel" : "Selecione..."} /></SelectTrigger>
                <SelectContent>
                  {listLubrificadores.map((nome: string) => (
                    <SelectItem key={`carga-lub-${nome}`} value={nome}>{nome}</SelectItem>
                  ))}
                  {listLubrificadores.length === 0 && <div className="px-3 py-2 text-xs text-muted-foreground">Cadastre em Painel → Configurações de Abastecimento</div>}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <span className="rdo-label">Observação / Equipe responsável</span>
              <Input
                value={cargaObservacao}
                onChange={e => setCargaObservacao(e.target.value)}
                className="h-11 rounded-xl"
                placeholder="Ex.: Equipe base, turno manhã"
              />
            </div>

            <Button onClick={salvarControleCarga} disabled={salvandoCarga || !cargaComboioFrota || !(Number(cargaLitros) > 0) || !cargaLubrificador} className="w-full h-11 gap-2">
              {salvandoCarga ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fuel className="w-4 h-4" />}
              {salvandoCarga ? "Salvando carga..." : "Salvar Controle de Carga"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── MODAL DE EDIÇÃO (SAÍDA) ── */}
      <Dialog open={!!editingRow} onOpenChange={v => { if (!v) setEditingRow(null); }}>
        <DialogContent className="max-w-sm mx-2 rounded-2xl">
          <DialogHeader><DialogTitle className="font-display font-bold">Editar Lançamento</DialogTitle></DialogHeader>
          {editingRow && (
            <div className="space-y-3">
              <div className="bg-muted/40 rounded-xl px-3 py-2 text-sm">
                <span className="font-bold text-primary">{editingRow.equipment_fleet}</span>
                {editingRow.equipment_type && <span className="text-muted-foreground ml-2">({editingRow.equipment_type})</span>}
                <span className="text-xs text-muted-foreground ml-2">· {fmtDate(editingRow.data)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <span className="rdo-label">Litros *</span>
                  <Input type="number" value={editLitros} onChange={e => setEditLitros(e.target.value)} className="h-11 rounded-xl font-bold" />
                </div>
                <div className="space-y-1.5">
                  <span className="rdo-label">Hor / Odo</span>
                  <Input type="number" value={editMedicao} onChange={e => setEditMedicao(e.target.value)} className="h-11 rounded-xl" placeholder="—" />
                </div>
              </div>
              <div className="space-y-1.5">
                <span className="rdo-label">OGS</span>
                <Select value={editOgs} onValueChange={setEditOgs}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                  <SelectContent>
                    {ogsOptions.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex gap-4">
                <div className="flex items-center gap-2">
                  <Checkbox checked={editLubrificado} onCheckedChange={v => setEditLubrificado(v === true)} />
                  <label className="text-sm">Lubrificado</label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox checked={editLavado} onCheckedChange={v => setEditLavado(v === true)} />
                  <label className="text-sm">Lavado</label>
                </div>
              </div>
              <div className="space-y-1.5">
                <span className="rdo-label">Observação</span>
                <Input value={editObs} onChange={e => setEditObs(e.target.value)} className="h-11 rounded-xl" placeholder="Observações..." />
              </div>
              <Button onClick={salvarEdicao} disabled={salvandoEdit} className="w-full h-11 gap-2">
                {salvandoEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pencil className="w-4 h-4" />}
                {salvandoEdit ? "Salvando..." : "Salvar Alterações"}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── MODAL DE EDIÇÃO (ENTRADA / CONTROLE DE CARGA) ── */}
      <Dialog open={!!editingReposicao} onOpenChange={v => { if (!v) setEditingReposicao(null); }}>
        <DialogContent className="max-w-sm mx-2 rounded-2xl">
          <DialogHeader><DialogTitle className="font-display font-bold">Editar Entrada de Combustível</DialogTitle></DialogHeader>
          {editingReposicao && (
            <div className="space-y-3">
              <div className="bg-muted/40 rounded-xl px-3 py-2 text-sm">
                <span className="font-bold text-green-700">{editingReposicao.comboio_fleet}</span>
                <span className="text-xs text-muted-foreground ml-2">· {fmtDate(editingReposicao.data)}{editingReposicao.hora ? ` · ${editingReposicao.hora}` : ""}</span>
              </div>

              <div className="space-y-1.5">
                <span className="rdo-label">Litros de entrada *</span>
                <Input type="number" value={editLitros} onChange={e => setEditLitros(e.target.value)} className="h-11 rounded-xl font-bold" />
              </div>

              <div className="space-y-1.5">
                <span className="rdo-label">Fornecedor</span>
                <Select value={editFornecedor} onValueChange={setEditFornecedor}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione..." /></SelectTrigger>
                  <SelectContent>
                    {fornecedoresList.map((f: string) => (
                      <SelectItem key={`edit-repo-forn-${f}`} value={f}>{f}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <span className="rdo-label">Lubrificador</span>
                <Select value={editLubrificadorReposicao} onValueChange={setEditLubrificadorReposicao}>
                  <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder={listLubrificadores.length === 0 ? "Configure no Painel" : "Selecione..."} /></SelectTrigger>
                  <SelectContent>
                    {listLubrificadores.map((nome: string) => (
                      <SelectItem key={`edit-repo-lub-${nome}`} value={nome}>{nome}</SelectItem>
                    ))}
                    {listLubrificadores.length === 0 && <div className="px-3 py-2 text-xs text-muted-foreground">Cadastre em Painel → Configurações de Abastecimento</div>}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <span className="rdo-label">Observação</span>
                <Input value={editObs} onChange={e => setEditObs(e.target.value)} className="h-11 rounded-xl" placeholder="Observações..." />
              </div>

              <Button onClick={salvarEdicaoReposicao} disabled={salvandoEdit || !(Number(String(editLitros).replace(",", ".")) > 0)} className="w-full h-11 gap-2">
                {salvandoEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pencil className="w-4 h-4" />}
                {salvandoEdit ? "Salvando..." : "Salvar Alterações"}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      </div>
      );
      }
