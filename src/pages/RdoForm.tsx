import { useState, useEffect, useCallback, useRef } from "react";
import { loadEquipesOcultas, equipeVisivel } from "@/lib/equipesOcultas";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Send, MessageCircle, Save, RotateCw } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { saveRdoOffline } from "@/hooks/useOfflineSync";
import RdoHeader from "@/components/rdo/RdoHeader";
import RdoTipoSelector from "@/components/rdo/RdoTipoSelector";
import SectionInfraestrutura, { type InfraProducaoEntry } from "@/components/rdo/SectionInfraestrutura";
import SectionCauq, { type NotaFiscalMassaEntry } from "@/components/rdo/SectionCauq";
import SectionCanteiro, { type NotaFiscalInsumoEntry } from "@/components/rdo/SectionCanteiro";
import SectionNfConcreto, { type NfConcretoEntry } from "@/components/rdo/SectionNfConcreto";
import SectionPV, { type PVData, type PVMaterialEntry } from "@/components/rdo/SectionPV";
import { type AeroPavData } from "@/components/rdo/SectionAeroPavGru";
import SectionEfetivoTerceirizado, { type TerceirizadoEntry } from "@/components/rdo/SectionEfetivoTerceirizado";
import { useEmpresasTerceiras } from "@/hooks/useEmpresasTerceiras";
import SectionEquipamentos, { type EquipamentoEntry } from "@/components/rdo/SectionEquipamentos";
import KitCaminhao from "@/components/rdo/KitCaminhao";
import { useKitCaminhao } from "@/hooks/useKitCaminhao";
import { ausenciasGravaveis, kitPendente } from "@/lib/rdoKitCaminhao";
import SectionEquipamentosPatio, { type EquipamentoPatioEntry } from "@/components/rdo/SectionEquipamentosPatio";


import StepEfetivo, { type EfetivoEntry } from "@/components/rdo/StepEfetivo";
import SectionProducaoCauq, { type ProducaoCauqData } from "@/components/rdo/SectionProducaoCauq";
import RdoBloco from "@/components/rdo/RdoBloco";
import SectionDmt from "@/components/rdo/SectionDmt";
import { useRdoRascunhoLocal } from "@/hooks/useRdoRascunhoLocal";
import { ehEquipamentoMenor, equipamentoGravavel, equipamentoIncompleto } from "@/lib/rdoEquipamentoLista";
import { resumoDados, resumoDispensado, resumoDmt, resumoEquipamentos, resumoEquipe, resumoLinhas, resumoTerceirizados, resumoTexto } from "@/lib/rdoResumo";
import RepetirUltimoRdo, { type PartesRdo } from "@/components/rdo/RepetirUltimoRdo";
import { useEquipes } from "@/hooks/useEquipes";
import { useUltimoRdoEquipe } from "@/hooks/useUltimoRdoEquipe";
import { classificarEquipamento } from "@/lib/rdoEquipamentoCategoria";
import { contarPessoas, montarRepeticao } from "@/lib/rdoRepetir";
import { gravarComplementosRdo, montarLinhasRdo, TABELAS_FILHAS, type DadosRdo, lerEquipamentosPatio } from "@/lib/rdoLinhas";
import SectionSinalizacaoDmt, { emptySinalizacaoHorizontal, type InformacoesDmtData, type SinalizacaoHorizontalData } from "@/components/rdo/SectionSinalizacaoDmt";
import SectionAtividadesCanteiro from "@/components/rdo/SectionAtividadesCanteiro";
import { buildHtmlReport } from "@/lib/buildHtmlReport";
import { sanitizeNotaFiscalNumero } from "@/lib/nf";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { useDiaryUnlock } from "@/hooks/useDiaryUnlock";
import { DiaryDeadlineDialog } from "@/components/DiaryDeadlineAlerts";
import { findMissingStandardTypes, findDiarySuggestions, type Exception as EquipmentException, type Diary as RelatedDiary } from "@/lib/rdoEquipmentReview";

const fmtBR = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const parseBRNumber = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  const parsed = Number.parseFloat(text.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
};

const isUniqueViolation = (error: any) => String(error?.code || "") === "23505";

const AVISO_COMPLEMENTOS = "Os dados próprios de Canteiro/PV ainda não podem ser gravados no servidor. Avise o administrador do Workflux.";

const horarioPadrao = (turno: string): [string, string] | null =>
  turno === "diurno" ? ["07:00", "17:00"] : turno === "noturno" ? ["21:00", "05:00"] : null;

const SENTIDOS_VALIDOS = new Set(["CRESCENTE", "DECRESCENTE"]);

function splitSentidoFaixa(raw: unknown): { sentido: string; faixa: string } {
  const text = String(raw ?? "").trim();
  if (!text) return { sentido: "", faixa: "" };
  const parts = text.split(" - ").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return { sentido: "", faixa: "" };

  const head = parts[0].toUpperCase();
  if (!SENTIDOS_VALIDOS.has(head)) {
    return { sentido: "", faixa: text };
  }

  return {
    sentido: head,
    faixa: parts.slice(1).join(" - "),
  };
}

function normalizeSentidoFaixa(
  sentidoRaw: unknown,
  faixaRaw: unknown,
  sentidoFaixaRaw: unknown,
): { sentido: string; faixa: string; sentidoFaixa: string } {
  const sentidoText = String(sentidoRaw ?? "").trim();
  const faixaText = String(faixaRaw ?? "").trim();
  const combinedText = String(sentidoFaixaRaw ?? "").trim();

  const fromSentido = splitSentidoFaixa(sentidoText);
  const fromCombined = splitSentidoFaixa(combinedText);

  const sentido = SENTIDOS_VALIDOS.has(sentidoText.toUpperCase())
    ? sentidoText.toUpperCase()
    : (fromSentido.sentido || fromCombined.sentido || "");

  const faixa = faixaText || fromSentido.faixa || fromCombined.faixa || "";
  const sentidoFaixa = [sentido, faixa].filter(Boolean).join(" - ");

  return { sentido, faixa, sentidoFaixa };
}

function getTodayInSaoPauloIso(): string {
  const br = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const [day, month, year] = br.split("/");
  return `${year}-${month}-${day}`;
}

function formatDateBRShort(dateValue: string): string {
  if (!dateValue) return "--/--";
  const [year, month, day] = dateValue.split("-");
  if (!year || !month || !day) return "--/--";
  return `${day}/${month}`;
}

export default function RdoForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = useSmartBack("/obras");
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const isMobile = useIsMobile();
  const { profile } = useUserProfile();
  const isOnline = useOnlineStatus();
  const today = getTodayInSaoPauloIso();
  const returnTo = encodeURIComponent(`${location.pathname}${location.search}`);
  const editParamId = searchParams.get("edit");
  const isEditMode = !!editParamId;

  // Header
  const [header, setHeader] = useState({
    data: /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get("data") || "") ? (searchParams.get("data") as string) : today,
    obra_nome: "",
    ogs_id: "",
    equipe: "",
    cliente: "",
    local: "",
    status_obra: "Trabalhou",
    turno: "",
    responsavel: "",    // legado
    encarregado: "",    // encarregado da obra (autocomplete)
    engenheiro_responsavel: "", // novo: quem valida no WF Engenharia
    preenchido_por: "", // preenchido automaticamente com nome do usuário logado
  });
  const {
    isBlocked: isDateBlocked,
    isLoading: isUnlockLoading,
    prazoLabel,
  } = useDiaryUnlock(header.data, "rdo");
  const shouldBlockByDeadline = !isEditMode && !isUnlockLoading && isDateBlocked;

  const handleHeaderChange = (field: string, value: string) => {
    if (field === "equipe" || field === "obra_nome" || field === "data" || field === "turno") setNaoUtilizados([]);
    if (field === "turno" && value !== header.turno) {
      const horario = horarioPadrao(value);
      if (horario) { setGlobalEntrada(horario[0]); setGlobalSaida(horario[1]); }
    }
    setHeader(prev => ({ ...prev, [field]: value }));
  };

  // Tipo RDO
  const [tipoRdo, setTipoRdo] = useState("");
  const isPatioRdo = tipoRdo === "PATIO";
  const statusSemOperacao = !isPatioRdo && (header.status_obra === "Cancelou" || header.status_obra === "Folga");
  const autoCopyStatusKeyRef = useRef<string>("");
  const [semNota, setSemNota] = useState(false);
  const [semProducao, setSemProducao] = useState(false);
  const [semEquipamentos, setSemEquipamentos] = useState(false);
  const [equipesDisponiveis, setEquipesDisponiveis] = useState<string[]>([]);
  const [padroesEquipe, setPadroesEquipe] = useState<{ tipo: string; ativo: boolean }[]>([]);
  const [naoUtilizados, setNaoUtilizados] = useState<EquipmentException[]>([]);
  const [diariosRelacionados, setDiariosRelacionados] = useState<RelatedDiary[]>([]);
  const [conferenciaLoading, setConferenciaLoading] = useState(false);
  const [conferenciaAviso, setConferenciaAviso] = useState("");
  const [semEquipeCampo, setSemEquipeCampo] = useState(false);

  // Infraestrutura
  const [empreiteiro, setEmpreiteiro] = useState("");
  const [tipoServico, setTipoServico] = useState("");
  const [infraProducao, setInfraProducao] = useState<InfraProducaoEntry[]>([{
    id: crypto.randomUUID(), tipo_servico: "", sentido: "", estaca_inicial: "", estaca_final: "",
    comprimento_m: "", largura_m: "", espessura_cm: "", is_retrabalho: false,
  }]);

  // NF Concreto (Infra)
  const [nfConcreto, setNfConcreto] = useState<NfConcretoEntry[]>([{
    id: crypto.randomUUID(), nf: "", quantidade_m3: "", tipo_concreto: "", fornecedor: "", foto_url: "",
  }]);

  // CAUQ
  const [nfMassa, setNfMassa] = useState<NotaFiscalMassaEntry[]>([{
    id: crypto.randomUUID(), placa: "", usina: "", nf: "", tonelagem: "", tipo_material: "", tipo_material_outro: "",
  }]);

  // Produção CAUQ
  const [producaoCauq, setProducaoCauq] = useState<ProducaoCauqData>({
    trechos: [{
      id: crypto.randomUUID(), tipo_servico: "", sentido: "", faixa: "", estaca_inicial: "", estaca_final: "",
      comprimento_m: "", largura_m: "", espessura_m: "", densidade: "", observacoes: "",
    }],
    tonelagem_aplicada: "",
  });
  const [sinalizacoesHorizontais, setSinalizacoesHorizontais] = useState<SinalizacaoHorizontalData[]>([
    emptySinalizacaoHorizontal(),
  ]);
  const [informacoesDmt, setInformacoesDmt] = useState<InformacoesDmtData>({
    dmt_usina_km: "",
    dmt_canteiro_km: "",
  });

  // Canteiro
  const [nfInsumos, setNfInsumos] = useState<NotaFiscalInsumoEntry[]>([{
    id: crypto.randomUUID(), nf: "", fornecedor: "", material: "", quantidade: "",
  }]);

  // Atividades de Canteiro
  const [teveUsinagem, setTeveUsinagem] = useState(false);
  const [totalUsinado, setTotalUsinado] = useState("");
  const [atividadesCanteiro, setAtividadesCanteiro] = useState("");
  const [observacoesGerais, setObservacoesGerais] = useState("");

  // PV (Poço de Visita)
  const [pvData, setPvData] = useState<PVData>({
    cliente: "", contrato: "", rua: "", bairro: "", cidade: "",
    modo_execucao: "mecanizado", equipamento_bobcat: "", acoplamento_fc: "",
    compressor: "", martelete: "", qtd_pvs: "",
    materiais: [{ id: crypto.randomUUID(), material: "", quantidade: "", unidade: "Ton" }],
    fotos_antes: [], fotos_durante: [], fotos_depois: [],
    observacoes: "",
  });
  // AEROPAV GRU
  const [aeroPavData, setAeroPavData] = useState<AeroPavData>({
    marmitas_quantidade: "", marmitas_turno: "", observacoes_logistica: "",
  });
  const [terceirizados, setTerceirizados] = useState<TerceirizadoEntry[]>([{
    id: crypto.randomUUID(), empresa_id: "", funcionario_ids: [],
  }]);
  const [semEfetivoTerceirizado, setSemEfetivoTerceirizado] = useState(false);
  const { empresas: empresasTerceiras, funcionarios: funcionariosTerceiros, loading: loadingTerceiros } = useEmpresasTerceiras();
  // Shared
  const [equipamentos, setEquipamentos] = useState<EquipamentoEntry[]>([{
    id: crypto.randomUUID(), categoria: "", subTipo: "", frota: "", tipo: "", nome: "", patrimonio: "", empresa_dona: "", is_menor: false, fresadora_conica: "",
  }]);
  const [equipamentosPatio, setEquipamentosPatio] = useState<EquipamentoPatioEntry[]>([{
    id: crypto.randomUUID(), categoria: "", frota: "", nome: "", tipo: "", status_patio: "Disposição", observacao: "",
  }]);


  const [efetivo, setEfetivo] = useState<EfetivoEntry[]>([{
    id: crypto.randomUUID(), matricula: "", nome: "", funcao: "", entrada: "", saida: "",
  }]);

  useEffect(() => {
    if (!profile?.company_id) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase as any).from("employees")
        .select("equipe").eq("company_id", profile.company_id).eq("status", "ativo")
        .not("equipe", "is", null).order("equipe");
      const ocultas = await loadEquipesOcultas();
      if (!cancelled && !error) setEquipesDisponiveis([...new Set((data || []).filter((row: any) => equipeVisivel(row.equipe, ocultas)).map((row: any) => String(row.equipe || "").trim()).filter(Boolean))].sort() as string[]);
    })();
    return () => { cancelled = true; };
  }, [profile?.company_id]);

  useEffect(() => {
    let cancelled = false;
    setPadroesEquipe([]);
    setDiariosRelacionados([]);
    setConferenciaAviso("");
    if (!profile?.company_id || !header.data || !header.obra_nome || !header.turno || statusSemOperacao || isPatioRdo || !isOnline) {
      setConferenciaLoading(false);
      return;
    }
    setConferenciaLoading(true);
    (async () => {
      const [padraoResult, diarioResult] = await Promise.all([
        header.equipe
          ? (supabase as any).from("rdo_equipamento_padroes").select("tipo,ativo")
              .eq("company_id", profile.company_id).eq("equipe", header.equipe).eq("ativo", true)
          : Promise.resolve({ data: [], error: null }),
        (supabase as any).from("equipment_diaries")
          .select("id,date,ogs_number,period,equipment_fleet,operator_name,operator_id,status,work_status,is_auto")
          .eq("company_id", profile.company_id).eq("date", header.data)
          .eq("ogs_number", header.obra_nome).eq("period", header.turno).eq("status", "enviado")
          .or("is_auto.is.null,is_auto.eq.false"),
      ]);
      if (cancelled) return;
      setPadroesEquipe(padraoResult.error ? [] : (padraoResult.data || []));
      setDiariosRelacionados(diarioResult.error ? [] : (diarioResult.data || []));
      if (padraoResult.error || diarioResult.error) setConferenciaAviso("Não foi possível conferir todos os padrões/diários; confira manualmente antes de enviar.");
      setConferenciaLoading(false);
    })();
    return () => { cancelled = true; };
  }, [profile?.company_id, header.equipe, header.data, header.obra_nome, header.turno, statusSemOperacao, isPatioRdo, isOnline]);

  const equipamentosAtuais = semEquipamentos ? [] : equipamentos;
  const efetivoAtual = semEquipeCampo ? [] : efetivo;
  const tiposPendentes = header.equipe && !statusSemOperacao
    ? findMissingStandardTypes(padroesEquipe, equipamentosAtuais, naoUtilizados) : [];
  const diariosSugeridos = findDiarySuggestions(diariosRelacionados, {
    date: header.data, ogs: header.obra_nome, period: header.turno,
  }, equipamentosAtuais, efetivoAtual);

  const addFrotaDoDiario = async (diaryId: string) => {
    const diary = diariosRelacionados.find(d => d.id === diaryId);
    if (!diary?.equipment_fleet || !profile?.company_id) return;
    const { data: master, error } = await (supabase as any).from("equipamentos")
      .select("frota,tipo,nome,empresa_proprietaria,categoria_rdo")
      .eq("company_id", profile.company_id).eq("frota", diary.equipment_fleet).limit(2);
    if (error || master?.length !== 1 || !master[0].categoria_rdo) {
      toast({ title: "Conferir frota no cadastro", description: `${diary.equipment_fleet}: não há vínculo único com categoria do RDO. Adicione manualmente para evitar classificação errada.`, variant: "destructive" });
      return;
    }
    const equip = master[0];
    const classe = classificarEquipamento(equip);
    if (!classe) {
      toast({ title: "Categoria não reconhecida no RDO", description: `Cadastre ${equip.frota} manualmente na seção Equipamentos.`, variant: "destructive" });
      return;
    }
    if (equipamentos.some(e => e.frota.trim().toUpperCase() === equip.frota.trim().toUpperCase())) return;
    setSemEquipamentos(false);
    setEquipamentos(current => [...current.filter(e => e.frota || e.tipo || e.nome), {
      id: crypto.randomUUID(), ...classe, frota: equip.frota,
      tipo: equip.tipo || "", nome: equip.nome || "", patrimonio: "",
      empresa_dona: equip.empresa_proprietaria || "", is_menor: false, fresadora_conica: "",
    }]);
  };

  const addOperadorDoDiario = async (diaryId: string) => {
    const diary = diariosRelacionados.find(d => d.id === diaryId) as (RelatedDiary & { operator_id?: string | null }) | undefined;
    if (!diary?.operator_name || !profile?.company_id) return;
    const query = (supabase as any).from("employees").select("id,name,matricula,role")
      .eq("company_id", profile.company_id).limit(2);
    const { data: matches, error } = await (diary.operator_id
      ? query.eq("id", diary.operator_id) : query.eq("name", diary.operator_name));
    if (error || matches?.length !== 1) {
      toast({ title: "Identidade não confirmada", description: `Confira ${diary.operator_name} no cadastro e inclua manualmente no efetivo.`, variant: "destructive" });
      return;
    }
    const person = matches[0];
    if (efetivo.some(e => e.employee_id === person.id || e.nome.split("|||").some(n => n.trim().toUpperCase() === String(person.name).trim().toUpperCase()))) return;
    setSemEquipeCampo(false);
    setEfetivo(current => [...current.filter(e => e.nome || e.funcao), {
      id: crypto.randomUUID(), employee_id: person.id, matricula: person.matricula || "",
      nome: person.name, funcao: person.role || "MOTORISTA", entrada: "", saida: "",
    }]);
  };

  // Global hours for Efetivo
  const [globalEntrada, setGlobalEntrada] = useState("");
  const [globalSaida, setGlobalSaida] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const submitInFlightRef = useRef(false);
  const draftInFlightRef = useRef(false);
  const [draftId, setDraftId] = useState<string | null>(null); // ID do rascunho salvo — evita duplicatas
  const [editStatusValidacao, setEditStatusValidacao] = useState<string | null>(null);
  const bloquearSalvarRascunhoEmRegistroEnviado = !!editParamId && !draftId && (editStatusValidacao || "").toLowerCase() !== "rascunho";
  const [motivoCancelamento, setMotivoCancelamento] = useState("");
  const [copiandoDiaAnterior, setCopiandoDiaAnterior] = useState(false);
  const [carregado, setCarregado] = useState(!editParamId);
  const [blocosFechados, setBlocosFechados] = useState<Record<string, boolean>>({});

  const alternarBloco = (id: string) => setBlocosFechados(prev => ({ ...prev, [id]: !prev[id] }));
  /** Abre o bloco com pendência e leva a tela até ele (ou até um campo dentro dele). */
  const irParaBloco = (id: string, alvoId?: string) => {
    setBlocosFechados(prev => ({ ...prev, [id]: false }));
    setTimeout(() => {
      const el = document.getElementById(alvoId || `rdo-bloco-${id}`);
      el?.scrollIntoView({ behavior: "smooth", block: alvoId ? "center" : "start" });
      if (alvoId) el?.focus({ preventScroll: true });
    }, 60);
  };

  // Cópia automática neste aparelho, para não perder o preenchimento se o app fechar.
  const formularioAtual = {
    header, tipoRdo, semNota, semProducao, semEquipamentos, semEquipeCampo, semEfetivoTerceirizado, naoUtilizados,
    empreiteiro, tipoServico, infraProducao, nfConcreto, nfMassa, producaoCauq, sinalizacoesHorizontais, informacoesDmt,
    nfInsumos, teveUsinagem, totalUsinado, atividadesCanteiro, observacoesGerais, pvData, aeroPavData, terceirizados,
    equipamentos, equipamentosPatio, efetivo, globalEntrada, globalSaida, motivoCancelamento,
  };
  const rascunhoLocal = useRdoRascunhoLocal({
    userId: profile?.user_id, rdoId: editParamId, dados: formularioAtual, pronto: carregado, iniciado: !!tipoRdo,
  });
  const restaurarFormulario = (d: typeof formularioAtual) => {
    // A cópia já traz o resultado do "copiar dia anterior"; não deixar rodar de novo por cima.
    autoCopyStatusKeyRef.current = [d.header.data, d.header.obra_nome, d.header.encarregado, d.header.status_obra].join("|");
    setHeader(d.header); setTipoRdo(d.tipoRdo); setSemNota(d.semNota); setSemProducao(d.semProducao);
    setSemEquipamentos(d.semEquipamentos); setSemEquipeCampo(d.semEquipeCampo); setSemEfetivoTerceirizado(d.semEfetivoTerceirizado);
    setNaoUtilizados(d.naoUtilizados); setEmpreiteiro(d.empreiteiro); setTipoServico(d.tipoServico); setInfraProducao(d.infraProducao);
    setNfConcreto(d.nfConcreto); setNfMassa(d.nfMassa); setProducaoCauq(d.producaoCauq); setSinalizacoesHorizontais(d.sinalizacoesHorizontais);
    setInformacoesDmt(d.informacoesDmt); setNfInsumos(d.nfInsumos); setTeveUsinagem(d.teveUsinagem); setTotalUsinado(d.totalUsinado);
    setAtividadesCanteiro(d.atividadesCanteiro); setObservacoesGerais(d.observacoesGerais); setPvData(d.pvData); setAeroPavData(d.aeroPavData);
    setTerceirizados(d.terceirizados); setEquipamentos(d.equipamentos); setEquipamentosPatio(d.equipamentosPatio); setEfetivo(d.efetivo);
    setGlobalEntrada(d.globalEntrada); setGlobalSaida(d.globalSaida); setMotivoCancelamento(d.motivoCancelamento);
  };

  const handleToggleSemEfetivoTerceirizado = (checked: boolean) => {
    setSemEfetivoTerceirizado(checked);
    if (checked) {
      setTerceirizados([{ id: crypto.randomUUID(), empresa_id: "", funcionario_ids: [] }]);
    }
  };

  const handleToggleSemNota = (checked: boolean) => {
    setSemNota(checked);
    if (!checked) return;

    if (tipoRdo === "CAUQ") {
      setNfMassa([{ id: crypto.randomUUID(), placa: "", usina: "", nf: "", tonelagem: "", tipo_material: "", tipo_material_outro: "" }]);
    }

    if (tipoRdo === "INFRAESTRUTURA") {
      setNfConcreto([{ id: crypto.randomUUID(), nf: "", quantidade_m3: "", tipo_concreto: "", fornecedor: "", foto_url: "" }]);
    }

    if (tipoRdo === "CANTEIRO") {
      setNfInsumos([{ id: crypto.randomUUID(), nf: "", fornecedor: "", material: "", quantidade: "" }]);
    }
  };

  const handleToggleSemProducao = (checked: boolean) => {
    setSemProducao(checked);
    if (!checked) return;

    if (tipoRdo === "CAUQ") {
      setProducaoCauq({
        trechos: [{
          id: crypto.randomUUID(), tipo_servico: "", sentido: "", faixa: "", estaca_inicial: "", estaca_final: "",
          comprimento_m: "", largura_m: "", espessura_m: "", densidade: "", observacoes: "",
        }],
        tonelagem_aplicada: "",
      });
    }

    if (tipoRdo === "INFRAESTRUTURA") {
      setInfraProducao([{
        id: crypto.randomUUID(), tipo_servico: "", sentido: "", estaca_inicial: "", estaca_final: "",
        comprimento_m: "", largura_m: "", espessura_cm: "", is_retrabalho: false,
      }]);
    }
  };

  const handleToggleSemEquipamentos = (checked: boolean) => {
    setSemEquipamentos(checked);
    if (!checked) return;

    setEquipamentos([{
      id: crypto.randomUUID(), categoria: "", subTipo: "", frota: "", tipo: "", nome: "", patrimonio: "", empresa_dona: "", is_menor: false, fresadora_conica: "",
    }]);

    setEquipamentosPatio([{
      id: crypto.randomUUID(), categoria: "", frota: "", nome: "", tipo: "", status_patio: "Disposição", observacao: "",
    }]);
  };

  const handleToggleSemEquipeCampo = (checked: boolean) => {
    setSemEquipeCampo(checked);
    if (!checked) return;

    setEfetivo([{
      id: crypto.randomUUID(), matricula: "", nome: "", funcao: "", entrada: "", saida: "",
    }]);
  };

  const { getMembrosDeEquipe, getMembrosDoResponsavel, loading: carregandoMembros } = useEquipes();
  const membrosEquipe = header.equipe ? getMembrosDeEquipe(header.equipe) : [];
  // Um encarregado pode responder por mais de uma equipe: mostramos todas, sem escolher por ele.
  const equipesDoEncarregado = header.equipe ? [] : equipesDisponiveis.filter(nome =>
    getMembrosDoResponsavel(header.encarregado).some(m => m.equipe.trim() === nome));

  const ultimoRdo = useUltimoRdoEquipe({
    ativo: !isEditMode && !isPatioRdo && header.status_obra === "Trabalhou" && isOnline, companyId: profile?.company_id,
    tipoRdo, data: header.data, equipe: header.equipe, encarregado: header.encarregado,
  });
  const { kits, usosNoDia, maquinas: maquinasAtivas } = useKitCaminhao({
    ativo: !isPatioRdo && header.status_obra === "Trabalhou", companyId: profile?.company_id,
    data: header.data, tipoRdo: tipoRdo === "INFRAESTRUTURA" ? "INFRA" : tipoRdo, rdoIds: [editParamId, draftId],
  });
  const partesPreenchidas: PartesRdo = {
    equipamentos: !semEquipamentos && equipamentos.some(equipamentoGravavel),
    efetivo: !semEquipeCampo && contarPessoas(efetivo) > 0,
    terceirizados: terceirizados.some(t => t.funcionario_ids.length > 0),
  };
  const repetirUltimoRdo = async (partes: PartesRdo): Promise<string[] | null> => {
    if (!ultimoRdo) return null;
    const frotas = partes.equipamentos ? [...new Set(ultimoRdo.equipamentos.map(e => e.frota).filter(Boolean))] : [];
    const [frotasResult, inativosResult] = await Promise.all([
      frotas.length
        ? (supabase as any).from("equipamentos").select("frota,status").eq("company_id", profile?.company_id).in("frota", frotas)
        : { data: [], error: null },
      partes.efetivo
        ? (supabase as any).from("employees").select("id,name,matricula,status").eq("company_id", profile?.company_id).neq("status", "ativo")
        : { data: [], error: null },
    ]);
    if (frotasResult.error || inativosResult.error || (partes.terceirizados && loadingTerceiros)) {
      toast({ title: "Não foi possível repetir agora", description: "O cadastro não pôde ser conferido. Tente de novo em instantes.", variant: "destructive" });
      return null;
    }
    const novo = montarRepeticao({
      equipamentos: partes.equipamentos ? ultimoRdo.equipamentos : [],
      efetivo: partes.efetivo ? ultimoRdo.efetivo : [],
      terceiros: partes.terceirizados ? ultimoRdo.terceiros : [],
    }, { frotas: frotasResult.data || [], inativos: inativosResult.data || [], empresas: empresasTerceiras, funcionariosTerceiros });
    if (novo.equipamentos.length) { setSemEquipamentos(false); setEquipamentos(novo.equipamentos); }
    if (novo.efetivo.length) { setSemEquipeCampo(false); setEfetivo(novo.efetivo); }
    if (novo.terceirizados.length) { setSemEfetivoTerceirizado(false); setTerceirizados(novo.terceirizados); }
    return novo.fora;
  };

  const copiarDiaAnterior = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent ?? false;

    if (!header.obra_nome || !header.data) return false;
    if (!header.encarregado) {
      if (!silent) {
        toast({
          title: "Preencha o Encarregado antes de copiar.",
          description: "O sistema usa o encarregado para identificar a equipe correta.",
          variant: "destructive",
        });
      }
      return false;
    }

    setCopiandoDiaAnterior(true);
    try {
      const dataAnterior = new Date(`${header.data}T12:00:00`);
      dataAnterior.setDate(dataAnterior.getDate() - 1);
      const dataAnteriorStr = dataAnterior.toISOString().split("T")[0];

      // Busca RDO do dia anterior da mesma OGS E mesmo encarregado
      const { data: rdoAnterior } = await (supabase as any)
        .from("rdo_diarios")
        .select("id")
        .eq("obra_nome", header.obra_nome)
        .eq("data", dataAnteriorStr)
        .eq("encarregado", header.encarregado)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!rdoAnterior) {
        if (!silent) {
          toast({
            title: `Nenhum RDO encontrado para o encarregado "${header.encarregado}" no dia anterior.`,
            description: "Verifique se o encarregado e a OGS estão corretos.",
            variant: "destructive",
          });
        }
        return false;
      }

      const rdoId = rdoAnterior.id;
      const statusDestino = header.status_obra; // "Cancelou" ou "Folga"
      const statusEfetivo = statusDestino === "Cancelou" ? "Disposição" : "Folga";

      // Busca equipamentos e efetivo do dia anterior
      const [{ data: equipsAnt }, { data: efetivoAnt }] = await Promise.all([
        (supabase as any).from("rdo_equipamentos").select("*").eq("rdo_id", rdoId),
        (supabase as any).from("rdo_efetivo").select("*").eq("rdo_id", rdoId),
      ]);

      // Monta equipamentos copiados
      if (equipsAnt?.length) {
        setEquipamentos(
          equipsAnt.map((e: any) => ({
            id: crypto.randomUUID(),
            categoria: e.categoria || "",
            subTipo: e.sub_tipo || "",
            frota: e.frota || "",
            tipo: e.tipo || "",
            nome: e.nome || "",
            patrimonio: e.patrimonio || "",
            empresa_dona: e.empresa_dona || "",
            is_menor: ehEquipamentoMenor(e),
            fresadora_conica: e.fresadora_conica || "",
            caminhao: e.caminhao_frota || "",
          }))
        );
      }

      // Monta efetivo copiado com status ajustado
      if (efetivoAnt?.length) {
        setEfetivo(
          efetivoAnt.map((e: any) => ({
            id: crypto.randomUUID(),
            matricula: e.matricula || "",
            nome: e.nome || "",
            funcao: e.funcao || "",
            // Folga/Cancelou: mantém o efetivo, mas NÃO herda horário (dia sem trabalho)
            entrada: "",
            saida: "",
            status: statusEfetivo,
            employee_id: e.employee_id || null, // preservar vínculo do dia anterior
          }))
        );
      }

      if (!silent) {
        toast({ title: `✅ Equipamentos e efetivo copiados do dia anterior (${dataAnteriorStr}).` });
      }
      return true;
    } catch (err: any) {
      if (!silent) {
        toast({ title: "Erro ao copiar dia anterior", description: err.message, variant: "destructive" });
      }
      return false;
    } finally {
      setCopiandoDiaAnterior(false);
    }
  }, [header.data, header.encarregado, header.obra_nome, header.status_obra, toast]);

  // Preencher "preenchido_por" automaticamente com o nome do usuário logado
  useEffect(() => {
    if (profile?.nome_completo && !header.preenchido_por) {
      setHeader(prev => ({ ...prev, preenchido_por: profile.nome_completo }));
    }
  }, [profile?.nome_completo]);

  useEffect(() => {
    if (isEditMode || !statusSemOperacao) {
      autoCopyStatusKeyRef.current = "";
      return;
    }

    if (!header.obra_nome || !header.data || !header.encarregado) return;

    const key = [header.data, header.obra_nome, header.encarregado, header.status_obra].join("|");
    if (autoCopyStatusKeyRef.current === key) return;

    autoCopyStatusKeyRef.current = key;
    void copiarDiaAnterior({ silent: false });
  }, [
    copiarDiaAnterior,
    header.data,
    header.encarregado,
    header.obra_nome,
    header.status_obra,
    isEditMode,
    statusSemOperacao,
  ]);

  // Carregar RDO existente em modo edição
  useEffect(() => {
    const editId = editParamId;
    if (!editId) return;
    const carregar = async () => {
      const [{ data: rdo }, { data: efetivo }, { data: producao }, { data: equipamentos }, { data: nfRows }, { data: nfConcretoRows }, { data: tercRows }, { data: sinalizacaoRows }, { data: dmtRows }, { data: insumoRows }, { data: complemento }] = await Promise.all([
        (supabase as any).from("rdo_diarios").select("*").eq("id", editId).maybeSingle(),
        (supabase as any).from("rdo_efetivo").select("*").eq("rdo_id", editId),
        (supabase as any).from("rdo_producao").select("*").eq("rdo_id", editId),
        (supabase as any).from("rdo_equipamentos").select("*").eq("rdo_id", editId),
        (supabase as any).from("rdo_nf_massa").select("*").eq("rdo_id", editId),
        (supabase as any).from("rdo_nf_concreto").select("*").eq("rdo_id", editId),
        (supabase as any).from("rdo_efetivo_terceiros").select("*").eq("rdo_id", editId),
        (supabase as any).from("rdo_sinalizacao_horizontal").select("*").eq("rdo_id", editId),
        (supabase as any).from("rdo_informacoes_dmt").select("*").eq("rdo_id", editId).limit(1),
        (supabase as any).from("rdo_nf_insumos").select("*").eq("rdo_id", editId).order("created_at"),
        (supabase as any).from("rdo_complementos").select("*").eq("rdo_id", editId).maybeSingle(),
      ]);
      if (!rdo) return;

      const statusAtual = ((rdo as any).status_validacao || "").toLowerCase();
      setEditStatusValidacao((rdo as any).status_validacao || null);
      const ehRascunho = statusAtual === "rascunho";
      if (ehRascunho) {
        setDraftId(editId);
      }
      // No rascunho, bloco vazio é só "ainda não preenchido"; no RDO enviado, vazio quer dizer dispensado.
      const vazioEhDispensado = !ehRascunho;
      setHeader(prev => ({
        ...prev,
        data: rdo.data || prev.data,
        obra_nome: rdo.obra_nome || "",
        ogs_id: (rdo as any).ogs_id || "",
        equipe: (rdo as any).equipe || "",
        local: (rdo as any).local || "",
        status_obra: rdo.clima || "Trabalhou",
        turno: rdo.turno || "",
        responsavel: rdo.responsavel || "",
        encarregado: (rdo as any).encarregado || rdo.responsavel || "",
        engenheiro_responsavel: (rdo as any).engenheiro_responsavel || "",
        preenchido_por: (rdo as any).preenchido_por || rdo.responsavel || "",
      }));
      setObservacoesGerais((rdo as any).observacoes_gerais || "");
      setNaoUtilizados(Array.isArray((rdo as any).equipamentos_nao_utilizados) ? (rdo as any).equipamentos_nao_utilizados : []);
      setEmpreiteiro((rdo as any).empreiteiro || "");
      if (rdo.tipo_rdo) setTipoRdo(rdo.tipo_rdo);
      setSemNota(Boolean((rdo as any).sem_nota));
      setSemProducao(Boolean((rdo as any).sem_producao));
      // Horário gravado no RDO; na falta dele, o padrão do turno
      const horario = horarioPadrao(rdo.turno || "");
      setGlobalEntrada(efetivo?.[0]?.entrada || horario?.[0] || "");
      setGlobalSaida(efetivo?.[0]?.saida || horario?.[1] || "");
      // Efetivo
      if (efetivo?.length) {
        setSemEquipeCampo(false);
        setEfetivo(efetivo.map((e: any) => ({
          id: e.id,
          matricula: e.matricula || "",
          nome: e.nome || "",
          funcao: e.funcao || "",
          entrada: e.entrada || "",
          saida: e.saida || "",
          employee_id: e.employee_id || null,
        })));
      } else {
        // No Pátio a caixa não aparece na tela: marcada, descartaria a mão de obra sem ninguém ver.
        setSemEquipeCampo(vazioEhDispensado && rdo.tipo_rdo !== "PATIO");
      }
      // Efetivo Terceirizado (modo edição)
      if (tercRows?.length) {
        setSemEfetivoTerceirizado(false);
        const grouped: Record<string, { empresa_id: string; funcionario_ids: string[] }> = {};
        (tercRows as any[]).forEach((t: any) => {
          if (!grouped[t.empresa_id]) {
            grouped[t.empresa_id] = { empresa_id: t.empresa_id, funcionario_ids: [] };
          }
          grouped[t.empresa_id].funcionario_ids.push(t.funcionario_id);
        });
        const restoredTerc = Object.values(grouped).map(g => ({
          id: crypto.randomUUID(),
          empresa_id: g.empresa_id,
          funcionario_ids: g.funcionario_ids,
        }));
        if (restoredTerc.length > 0) setTerceirizados(restoredTerc);
      } else {
        setSemEfetivoTerceirizado(vazioEhDispensado);
      }
      // Produção CAUQ
      if (producao?.length) {
        setProducaoCauq({
          trechos: producao.map((p: any) => {
            const normalized = normalizeSentidoFaixa(p.sentido, p.faixa, p.sentido_faixa);
            return {
              id: p.id,
              tipo_servico: p.tipo_servico || "",
              sentido: normalized.sentido,
              faixa: normalized.faixa,
              estaca_inicial: p.estaca_inicial || String(p.km_inicial || ""),
              estaca_final: p.estaca_final || String(p.km_final || ""),
              comprimento_m: String(p.comprimento_m || ""),
              largura_m: String(p.largura_m || ""),
              espessura_m: String(p.espessura_cm || ""),
              densidade: String(p.densidade || ""),
              observacoes: p.observacoes || "",
            };
          }),
          tonelagem_aplicada: "",
        });
      }
      // Produção INFRA (edição)
      if (producao?.length && rdo.tipo_rdo === "INFRAESTRUTURA") {
        setInfraProducao(producao.map((p: any) => {
          const normalized = normalizeSentidoFaixa(p.sentido, null, p.sentido_faixa);
          return {
            id: p.id || crypto.randomUUID(),
            tipo_servico: p.tipo_servico || "",
            sentido: normalized.sentido,
            estaca_inicial: p.estaca_inicial || String(p.km_inicial || ""),
            estaca_final: p.estaca_final || String(p.km_final || ""),
            comprimento_m: String(p.comprimento_m || ""),
            largura_m: String(p.largura_m || ""),
            espessura_cm: String(p.espessura_cm || ""),
            is_retrabalho: p.is_retrabalho || false,
          };
        }));
      }
      // Equipamentos
      if (equipamentos?.length) {
        setSemEquipamentos(false);
        // Salvar regrava a lista inteira: sem carregar o pátio, os equipamentos já lançados seriam apagados.
        if (rdo.tipo_rdo === "PATIO") setEquipamentosPatio(lerEquipamentosPatio(equipamentos));
        setEquipamentos(equipamentos.map((e: any) => ({
          id: e.id,
          categoria: e.categoria || "",
          subTipo: e.sub_tipo || "",
          frota: e.frota || "",
          tipo: e.tipo || "",
          nome: e.nome || "",
          patrimonio: e.patrimonio || "",
          empresa_dona: e.empresa_dona || "",
          is_menor: ehEquipamentoMenor(e),
          fresadora_conica: "",
          caminhao: e.caminhao_frota || "",
        })));
      } else {
        setSemEquipamentos(vazioEhDispensado);
      }
      // NF Massa
      if (nfRows?.length) {
        setNfMassa(nfRows.map((n: any) => ({
          id: n.id,
          placa: n.placa || "",
          usina: n.usina || "",
          nf: sanitizeNotaFiscalNumero(n.nf),
          tonelagem: String(n.tonelagem || ""),
          tipo_material: n.tipo_material || "",
          tipo_material_outro: "",
        })));
      }

      // NF Concreto
      if (nfConcretoRows?.length) {
        setNfConcreto(nfConcretoRows.map((n: any) => ({
          id: n.id || crypto.randomUUID(),
          nf: sanitizeNotaFiscalNumero(n.nf),
          quantidade_m3: n.quantidade_m3 != null ? String(n.quantidade_m3) : "",
          tipo_concreto: n.tipo_concreto || "",
          fornecedor: n.fornecedor || "",
          foto_url: n.foto_url || "",
        })));
      }

      if (sinalizacaoRows?.length) {
        setSinalizacoesHorizontais((sinalizacaoRows as any[]).map((s: any) => ({
          id: s.id || crypto.randomUUID(),
          tipo: s.tipo || "",
          sentido: s.sentido || "",
          faixa: s.faixa || "",
          estaca_inicial: s.estaca_inicial || "",
          estaca_final: s.estaca_final || "",
          quantidade: s.quantidade != null ? String(s.quantidade) : "",
          comprimento_m: s.comprimento_m != null ? String(s.comprimento_m) : "",
          largura_m: s.largura_m != null ? String(s.largura_m) : "",
          quantidade_taxas: s.quantidade_taxas != null ? String(s.quantidade_taxas) : "",
        })));
      }

      if (insumoRows?.length) {
        setNfInsumos(insumoRows.map((n: any) => ({
          id: n.id, nf: n.nf || "", fornecedor: n.fornecedor || "", material: n.material || "",
          quantidade: n.quantidade || "", photo_url: n.foto_url || undefined,
        })));
      }
      if (complemento) {
        setTeveUsinagem(!!complemento.teve_usinagem);
        setTotalUsinado(complemento.total_usinado_ton != null ? String(complemento.total_usinado_ton) : "");
        setAtividadesCanteiro(complemento.atividades_canteiro || "");
        if (complemento.pv) setPvData(prev => ({ ...prev, ...complemento.pv }));
      }

      if (dmtRows?.length) {
        const d = dmtRows[0] as any;
        setInformacoesDmt({
          dmt_usina_km: d.dmt_usina_km != null ? String(d.dmt_usina_km) : "",
          dmt_canteiro_km: d.dmt_canteiro_km != null ? String(d.dmt_canteiro_km) : "",
        });
      }
    };
    void carregar().finally(() => setCarregado(true));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const findExistingRdoIdByNaturalKey = useCallback(async (payload: {
    data: string;
    obra_nome: string;
    tipo_rdo: string | null;
    preenchido_por: string;
    turno: string;
    company_id: string | null;
    user_id: string;
  }) => {
    const { data, error } = await (supabase as any)
      .from("rdo_diarios")
      .select("id, created_at")
      .eq("data", payload.data)
      .eq("obra_nome", payload.obra_nome)
      .eq("tipo_rdo", payload.tipo_rdo)
      .eq("preenchido_por", payload.preenchido_por)
      .eq("turno", payload.turno)
      .eq("company_id", payload.company_id)
      .eq("user_id", payload.user_id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    return data?.id as string | undefined;
  }, []);

  const logDupBlockEvent = useCallback(async (args: {
    stage: "rascunho" | "envio" | "filhos" | "desconhecido";
    scope: string;
    rdoId?: string | null;
    errorCode?: string | null;
    payload?: Record<string, unknown>;
  }) => {
    try {
      await (supabase as any).rpc("log_rdo_dup_block_event", {
        p_stage: args.stage,
        p_scope: args.scope,
        p_rdo_id: args.rdoId ?? null,
        p_error_code: args.errorCode ?? null,
        p_payload: args.payload ?? {},
      });
    } catch {
      // telemetria não pode quebrar o fluxo principal
    }
  }, []);

  /** O que será gravado, com os nomes dos terceirizados já resolvidos (a fila offline não consulta o cadastro). */
  const dadosParaGravar = (): DadosRdo => ({
    tipoRdo, semNota, semProducao, semEquipamentos, semEquipeCampo, semOperacao: statusSemOperacao,
    infraProducao, producaoCauq, sinalizacoesHorizontais, informacoesDmt, equipamentos, equipamentosPatio,
    nfMassa, nfConcreto, efetivo, globalEntrada, globalSaida,
    nfInsumos, teveUsinagem, totalUsinado, atividadesCanteiro, pvData,
    terceiros: terceirizados
      .filter(t => t.empresa_id && t.funcionario_ids.length > 0)
      .flatMap(t => t.funcionario_ids.map(fid => ({
        empresa_id: t.empresa_id,
        empresa_nome: empresasTerceiras.find(e => e.id === t.empresa_id)?.nome || "",
        funcionario_id: fid,
        funcionario_nome: funcionariosTerceiros.find(f => f.id === fid)?.nome || "",
      }))),
  });

  /** Devolve false quando os dados de Canteiro/PV não puderam ser gravados por falta das tabelas no banco. */
  const persistRdoChildren = async (rdoId: string): Promise<boolean> => {
    const deleteResults = await Promise.all(
      TABELAS_FILHAS.map(async (table) => {
        const { error } = await (supabase as any).from(table).delete().eq("rdo_id", rdoId);
        return { table, error };
      })
    );

    const deleteErrors = deleteResults.filter((r) => r.error);
    if (deleteErrors.length > 0) {
      const detalhe = deleteErrors
        .map((e) => `${e.table}: ${e.error?.message || "erro desconhecido"}`)
        .join(" | ");
      throw new Error(`Falha ao limpar dados antigos do RDO antes de salvar. ${detalhe}`);
    }

    const dados = dadosParaGravar();
    for (const { tabela, escopo, linhas } of montarLinhasRdo(rdoId, profile?.company_id || null, dados)) {
      const { error } = await (supabase as any).from(tabela).insert(linhas);
      if (!error) continue;
      const repetida = isUniqueViolation(error);
      if (repetida) {
        await logDupBlockEvent({
          stage: "filhos",
          scope: escopo,
          rdoId,
          errorCode: String(error.code || ""),
          payload: { qtd_tentada: linhas.length },
        });
      }
      if (tabela === "rdo_nf_concreto" && !repetida) throw new Error(`Falha ao salvar NFs de concreto: ${error.message}`);
      if (!repetida || tabela === "rdo_producao") throw error;
    }

    return gravarComplementosRdo(supabase, rdoId, profile?.company_id || null, dados);
  };

  // Save Draft handler
  const handleSaveDraft = async () => {
    if (draftInFlightRef.current) return;
    draftInFlightRef.current = true;

    const normalizedTurno = header.turno?.trim().toLowerCase() || "";
    if (!header.obra_nome || !header.data) {
      toast({ title: "Atenção", description: "Preencha pelo menos OGS e Data para salvar.", variant: "destructive" });
      draftInFlightRef.current = false;
      return;
    }

    if (!isOnline) {
      toast({ title: "Sem internet", description: "O preenchimento está guardado neste aparelho. Salve o rascunho quando a conexão voltar." });
      draftInFlightRef.current = false;
      return;
    }

    if (bloquearSalvarRascunhoEmRegistroEnviado) {
      toast({
        title: "Rascunho indisponível para este RDO",
        description: "Este lançamento já foi enviado/validado. Para aplicar ajustes, use o botão Enviar RDO.",
        variant: "destructive",
      });
      draftInFlightRef.current = false;
      return;
    }

    setSavingDraft(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast({ title: "Erro", description: "Sessão expirada. Faça login novamente.", variant: "destructive" });
        setSavingDraft(false);
        return;
      }
      const preenchidoPor = header.preenchido_por || profile?.nome_completo || "Não identificado";
      const encarregado = header.encarregado?.trim() || "";
      const engenheiroResponsavel = header.engenheiro_responsavel?.trim() || "";
      const draftPayload = {
        data: header.data,
        obra_nome: header.obra_nome,
        ogs_id: header.ogs_id || null,
        equipe: header.equipe || null,
        equipamentos_nao_utilizados: ausenciasGravaveis(naoUtilizados, equipamentosAtuais),
        local: header.local?.trim() || null,
        turno: normalizedTurno || "diurno",
        clima: header.status_obra || null,
        motivo_cancelamento: statusSemOperacao ? (observacoesGerais || null) : (motivoCancelamento || null),
        responsavel: encarregado || preenchidoPor,
        preenchido_por: preenchidoPor,
        encarregado: encarregado || null,
        empreiteiro: empreiteiro || null,
        engenheiro_responsavel: engenheiroResponsavel || null,
        observacoes_gerais: observacoesGerais || null,
        sem_nota: semNota,
        sem_producao: semProducao,
        tipo_rdo: tipoRdo || null,
        company_id: profile?.company_id || null,
        status_validacao: "rascunho",
      };

      // ID existente: vem de rascunho já salvo nesta sessão OU de ?edit= na URL
      const existingId = draftId || editParamId;
      let rdoId = existingId || "";

      if (existingId) {
        // UPDATE — não cria duplicata e preserva o autor original (user_id)
        const editorName = (profile?.nome_completo || preenchidoPor || "").trim() || null;
        const { error } = await (supabase as any)
          .from("rdo_diarios")
          .update({
            ...draftPayload,
            editado_por: user.id,
            editado_por_nome: editorName,
            editado_em: new Date().toISOString(),
          })
          .eq("id", existingId);
        if (error) throw error;
      } else {
        // INSERT — primeiro rascunho desta sessão
        const { data: inserted, error } = await (supabase as any)
          .from("rdo_diarios")
          .insert({ ...draftPayload, user_id: user.id })
          .select("id")
          .single();

        if (error) {
          if (isUniqueViolation(error)) {
            const existingId = await findExistingRdoIdByNaturalKey({
              data: draftPayload.data,
              obra_nome: draftPayload.obra_nome,
              tipo_rdo: draftPayload.tipo_rdo,
              preenchido_por: draftPayload.preenchido_por,
              turno: draftPayload.turno,
              company_id: draftPayload.company_id,
              user_id: user.id,
            });

            await logDupBlockEvent({
              stage: "rascunho",
              scope: "rdo_diarios",
              rdoId: existingId || null,
              errorCode: String(error.code || ""),
              payload: {
                strategy: existingId ? "fallback_update" : "conflict_without_match",
                data: draftPayload.data,
                obra_nome: draftPayload.obra_nome,
                tipo_rdo: draftPayload.tipo_rdo,
                turno: draftPayload.turno,
              },
            });

            if (!existingId) throw error;
            rdoId = existingId;

            const editorName = (profile?.nome_completo || preenchidoPor || "").trim() || null;
            const { error: updError } = await (supabase as any)
              .from("rdo_diarios")
              .update({
                ...draftPayload,
                editado_por: user.id,
                editado_por_nome: editorName,
                editado_em: new Date().toISOString(),
              })
              .eq("id", existingId);
            if (updError) throw updError;
          } else {
            throw error;
          }
        } else {
          rdoId = inserted.id;
          setDraftId(inserted.id);
          // Atualiza URL para que o botão Enviar use o mesmo registro
          setSearchParams(prev => { const n = new URLSearchParams(prev); n.set("edit", inserted.id); return n; }, { replace: true });
        }
      }

      if (!rdoId) {
        throw new Error("Não foi possível identificar o ID do rascunho para salvar os dados do formulário.");
      }

      setDraftId(rdoId);
      setEditStatusValidacao("rascunho");

      const completo = await persistRdoChildren(rdoId);

      // Se algo ficou só no aparelho, a cópia local continua valendo.
      if (completo) rascunhoLocal.limpar();
      toast(completo
        ? { title: "📝 Rascunho salvo!", description: "Todos os campos preenchidos foram salvos no rascunho." }
        : { title: "Rascunho salvo em parte", description: AVISO_COMPLEMENTOS, variant: "destructive" });
    } catch (err: any) {
      console.error(err);
      toast({ title: "Erro ao salvar rascunho", description: err.message, variant: "destructive" });
    } finally {
      setSavingDraft(false);
      draftInFlightRef.current = false;
    }
  };

  const formatDateBR = (d: string) => {
    if (!d) return "";
    const [y, m, day] = d.split("-");
    return `${day}/${m}/${y}`;
  };

  const handleWhatsAppResume = async () => {
    const lines: string[] = [];
    lines.push(`📋 *RDO - Relatório Diário de Obra*`);
    lines.push(``);
    lines.push(`📅 Data: ${formatDateBR(header.data)}`);
    lines.push(`🏗️ OGS: ${header.obra_nome} - Cliente: ${header.cliente}`);
    lines.push(`📍 Local: ${header.local}`);

    if (tipoRdo === "CAUQ") {
      if (semNota) {
        lines.push("");
        lines.push("📄 NF Massa: *Sem Nota neste dia*");
      }

      if (semProducao) {
        lines.push("");
        lines.push("📐 Produção do Dia: *Sem Produção neste dia*");
      } else if (producaoCauq.trechos.length > 0) {
        lines.push("");
        lines.push("📐 *Atividades Executadas:*");
        producaoCauq.trechos.forEach((t) => {
          if (!t.tipo_servico && !t.comprimento_m) return;
          const c = parseFloat(String(t.comprimento_m).replace(",", ".")) || 0;
          const l = parseFloat(String(t.largura_m).replace(",", ".")) || 0;
          const area = c * l;
          lines.push("");
          lines.push(`▸ ${t.tipo_servico || "—"} ${[t.sentido, t.faixa].filter(Boolean).join(" - ")}`);
          lines.push(`  Est. ${t.estaca_inicial || "—"} a ${t.estaca_final || "—"}`);
          lines.push(`  ${fmtBR(c)} x ${fmtBR(l)} = ${fmtBR(area)} m²`);
          const espM = t.espessura_m ? (parseFloat(String(t.espessura_m).replace(",", ".")) / 100) : 0;
          lines.push(`  Espessura: ${espM ? fmtBR(espM) : "—"} m`);
          if (t.observacoes) {
            lines.push(`  Obs: ${t.observacoes}`);
          }
        });

        const totalArea = producaoCauq.trechos.reduce((s, t) => {
          const c = parseFloat(String(t.comprimento_m).replace(",", ".")) || 0;
          const l = parseFloat(String(t.largura_m).replace(",", ".")) || 0;
          return s + c * l;
        }, 0);
        const totalTon = parseFloat(String(producaoCauq.tonelagem_aplicada || "0").replace(",", ".")) || 0;

        lines.push("");
        lines.push("📊 *Resumo Geral:*");
        lines.push(`  Área Total: ${fmtBR(totalArea)} m²`);
        lines.push(`  Toneladas Totais: ${fmtBR(totalTon)} Ton`);

        const sinalizacoesPreenchidas = sinalizacoesHorizontais.filter((s) => {
          const { id: _id, ...rest } = s;
          return Object.values(rest).some((v) => String(v || "").trim() !== "");
        });
        if (sinalizacoesPreenchidas.length > 0) {
          lines.push("");
          lines.push("🛣️ *Sinalização Horizontal:*");
          sinalizacoesPreenchidas.forEach((sinalizacao, idx) => {
            lines.push(`  ${idx + 1}) Tipo: ${sinalizacao.tipo || "—"}`);
            lines.push(`     Sentido: ${sinalizacao.sentido || "—"}`);
            lines.push(`     Faixa: ${sinalizacao.faixa || "—"}`);
            lines.push(`     Estacas: ${sinalizacao.estaca_inicial || "—"} → ${sinalizacao.estaca_final || "—"}`);
            lines.push(`     Quantidade: ${sinalizacao.quantidade || "—"}`);
            lines.push(`     Comprimento: ${sinalizacao.comprimento_m || "—"} m`);
            lines.push(`     Largura: ${sinalizacao.largura_m || "—"} m`);
            lines.push(`     Área: ${(() => {
              const c = parseFloat(String(sinalizacao.comprimento_m || "0").replace(",", ".")) || 0;
              const l = parseFloat(String(sinalizacao.largura_m || "0").replace(",", ".")) || 0;
              return c > 0 && l > 0 ? fmtBR(c * l) : "—";
            })()} m²`);
            lines.push(`     Qtd. Taxas: ${sinalizacao.quantidade_taxas || "—"}`);
          });
        }

        const hasDmt = Object.values(informacoesDmt).some((v) => String(v || "").trim() !== "");
        if (hasDmt) {
          lines.push("");
          lines.push("📍 *Informações de DMT:*");
          lines.push(`  DMT Usina: ${informacoesDmt.dmt_usina_km || "—"} km`);
          lines.push(`  DMT Canteiro: ${informacoesDmt.dmt_canteiro_km || "—"} km`);
        }
      }
    }

    if (tipoRdo === "PV") {
      lines.push(``);
      lines.push(`🕳️ *Poço de Visita (PV)*`);
      lines.push(`👤 Cliente: ${header.cliente}`);
      lines.push(`📍 ${pvData.rua}${pvData.bairro ? `, ${pvData.bairro}` : ""} - ${pvData.cidade}`);
      lines.push(`⚙️ Modo: ${pvData.modo_execucao === "mecanizado" ? "Mecanizado" : "Manual"}`);
      lines.push(`🔢 PVs Executados: *${pvData.qtd_pvs || "0"}*`);
      const filledMats = pvData.materiais.filter(m => m.material && m.quantidade);
      if (filledMats.length > 0) {
        lines.push(`📦 Materiais:`);
        filledMats.forEach(m => lines.push(`  ▸ ${m.material}: ${m.quantidade} ${m.unidade}`));
      }
      if (pvData.observacoes) {
        lines.push(`📝 Obs: ${pvData.observacoes}`);
      }
    }

    if (tipoRdo === "AEROPAV") {
      lines.push(``);
      lines.push(`🚧 *Drenagem & Terraplanagem*`);

      // Terceirizados agrupados por empresa
      const filledTerc = terceirizados.filter(t => t.empresa_id && t.funcionario_ids.length > 0);
      if (filledTerc.length > 0) {
        const totalTerc = filledTerc.reduce((s, t) => s + t.funcionario_ids.length, 0);
        lines.push(``);
        lines.push(`🏗️ *Efetivo Terceirizado (${totalTerc}):*`);
        filledTerc.forEach(t => {
          const emp = empresasTerceiras.find(e => e.id === t.empresa_id);
          const nomes = t.funcionario_ids.map(fid => funcionariosTerceiros.find(f => f.id === fid)?.nome || fid);
          lines.push(`  ▸ ${emp?.nome || "Empresa"}: ${nomes.join(", ")}`);
        });
      }
    }

    const text = lines.join("\n");

    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "✅ Resumo copiado!", description: "Cole no seu WhatsApp." });
    } catch {
      // Fallback
    }

    if (isMobile) {
      window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
    }
  };

  const handleSaveAndNewStreet = async () => {
    if (!header.obra_nome || !header.turno) {
      toast({ title: "Atenção", description: "Preencha OGS e Turno antes de salvar.", variant: "destructive" });
      return;
    }
    // Submit the current RDO first
    await handleSubmitInternal(false);
    // Reset only street-specific fields, keeping shared data
    setPvData(prev => ({
      ...prev,
      rua: "",
      bairro: "",
      cidade: prev.cidade,
      qtd_pvs: "",
      materiais: [{ id: crypto.randomUUID(), material: "", quantidade: "", unidade: "Ton" }],
      fotos_antes: [],
      fotos_durante: [],
      fotos_depois: [],
      observacoes: "",
    }));
    setObservacoesGerais("");
    toast({ title: "✅ RDO salvo!", description: "Novo formulário pronto. Preencha a nova Rua e Produção." });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmitInternal = async (showNavigate = true) => {
    // Pátio Central só é lançado no período diurno (regra do Anderson, 10/12/2026)
    const normalizedTurno = isPatioRdo ? "diurno" : header.turno.trim().toLowerCase();
    const isBlank = (v?: string | null) => !String(v || "").trim();

    if (!header.data) {
      irParaBloco("dados");
      toast({ title: "Erro", description: "Preencha a Data.", variant: "destructive" });
      return;
    }

    if (header.data > today) {
      irParaBloco("dados");
      toast({
        title: "⚠️ Data inválida",
        description: "Não é permitido lançar RDO com data futura.",
        variant: "destructive",
      });
      return;
    }

    // Pátio Central: só precisa de data válida
    if (!isPatioRdo) {
      if (!header.obra_nome || !normalizedTurno) {
        irParaBloco("dados");
        toast({ title: "Erro", description: "Preencha OGS, Data e Turno.", variant: "destructive" });
        return;
      }
      if (!["diurno", "noturno"].includes(normalizedTurno)) {
        irParaBloco("dados");
        toast({ title: "Erro", description: "Turno inválido. Use Diurno ou Noturno.", variant: "destructive" });
        return;
      }
      if (isBlank(header.status_obra)) {
        irParaBloco("dados");
        toast({ title: "Erro", description: "Selecione o Status da obra.", variant: "destructive" });
        return;
      }
      if (tipoRdo === "CAUQ" && header.status_obra === "Trabalhou" && equipesDisponiveis.length > 0 && !header.equipe) {
        toast({ title: "Selecione a equipe de pavimentação", description: "A equipe permite conferir os tipos previstos.", variant: "destructive" });
        irParaBloco("dados", "rdo-equipe");
        return;
      }
      if (conferenciaLoading && isOnline) {
        toast({ title: "Aguarde a conferência", description: "Carregando padrões da equipe e diários do dia." });
        return;
      }
      if (header.status_obra === "Trabalhou" && tiposPendentes.length) {
        toast({ title: "Confira os equipamentos previstos", description: `Faltam ${tiposPendentes.join(", ")}. Lance ou justifique antes de enviar.`, variant: "destructive" });
        irParaBloco("equipamentos", "rdo-review-equipamentos");
        return;
      }
      const tipoSemResponsaveisObrigatorios = ["CANTEIRO", "PATIO"].includes(tipoRdo || "");
      if (!tipoSemResponsaveisObrigatorios && isBlank(header.encarregado)) {
        irParaBloco("dados");
        toast({ title: "Erro", description: "Preencha o Encarregado da obra.", variant: "destructive" });
        return;
      }
      const infraSemEngObrigatorio = ["INFRAESTRUTURA", "INFRA"].includes(tipoRdo || "");
      if (!tipoSemResponsaveisObrigatorios && !infraSemEngObrigatorio && isBlank(header.engenheiro_responsavel)) {
        irParaBloco("dados");
        toast({ title: "Erro", description: "Preencha o Engenheiro responsável.", variant: "destructive" });
        return;
      }

      if (statusSemOperacao && isBlank(observacoesGerais)) {
        irParaBloco("observacoes");
        toast({
          title: "⚠️ Observações obrigatórias",
          description: "Para status Cancelou/Folga, preencha as Observações Gerais com a justificativa.",
          variant: "destructive",
        });
        return;
      }

      // Efetivo obrigatório quando status é Trabalhou
      if (header.status_obra === "Trabalhou") {
        const validEfetivo = efetivo.filter(e => !isBlank(e.funcao) && !isBlank(e.nome));
        if (!semEquipeCampo && validEfetivo.length === 0) {
          irParaBloco("equipe");
          toast({
            title: "⚠️ Equipe em campo obrigatória",
            description: "Adicione pelo menos 1 função com nomes no efetivo ou marque 'Sem Equipe em Campo'.",
            variant: "destructive",
          });
          return;
        }

        const equipIncompleto = isPatioRdo || semEquipamentos ? -1 : equipamentos.findIndex(equipamentoIncompleto);
        if (equipIncompleto >= 0) {
          irParaBloco("equipamentos");
          toast({
            title: `⚠️ Equip. ${equipIncompleto + 1} sem frota`,
            description: "Escolha o equipamento ou remova a linha. Sem a frota, ela não seria gravada.",
            variant: "destructive",
          });
          return;
        }

        const validEquipamentos = equipamentos.filter(equipamentoGravavel);

        // Equipamentos obrigatórios quando status é Trabalhou (exceto Patio)
        if (!isPatioRdo && !semEquipamentos && validEquipamentos.length === 0) {
          irParaBloco("equipamentos");
          toast({
            title: "⚠️ Equipamentos obrigatórios",
            description: "Adicione pelo menos 1 equipamento ou marque 'Sem Equipamentos'.",
            variant: "destructive",
          });
          return;
        }

        if (tipoRdo === "CAUQ") {
          if (!semNota) {
            const nfComConteudo = nfMassa.filter((n) =>
              [n.placa, n.usina, n.nf, n.tonelagem, n.tipo_material, n.tipo_material_outro]
                .some((v) => !isBlank(v))
            );

            if (nfComConteudo.length === 0) {
              irParaBloco("notas");
              toast({
                title: "⚠️ Notas Fiscais obrigatórias",
                description: "Preencha ao menos 1 NF com Placa, Usina, Nº NF, Tonelagem e Tipo Material, ou marque 'Sem Nota neste dia'.",
                variant: "destructive",
              });
              return;
            }

            const nfIncompleta = nfComConteudo.find((n) =>
              isBlank(n.placa) ||
              isBlank(n.usina) ||
              isBlank(n.nf) ||
              isBlank(n.tonelagem) ||
              isBlank(n.tipo_material) ||
              (n.tipo_material === "Outro" && isBlank(n.tipo_material_outro))
            );

            if (nfIncompleta) {
              irParaBloco("notas");
              toast({
                title: "⚠️ NF incompleta",
                description: "Todos os campos da NF sinalizados como obrigatórios devem ser preenchidos.",
                variant: "destructive",
              });
              return;
            }
          }

          const camposObrigatoriosTrecho: Array<{ key: keyof typeof producaoCauq.trechos[number]; label: string }> = [
            { key: "tipo_servico", label: "Tipo de Serviço" },
            { key: "sentido", label: "Sentido" },
            { key: "faixa", label: "Faixa" },
            { key: "estaca_inicial", label: "Estaca Inicial" },
            { key: "estaca_final", label: "Estaca Final" },
            { key: "comprimento_m", label: "Comp. (m)" },
            { key: "largura_m", label: "Larg. (m)" },
            { key: "espessura_m", label: "Espessura (cm)" },
            { key: "densidade", label: "Densidade (t/m³)" },
          ];

          const trechoTemConteudo = (t: typeof producaoCauq.trechos[number]) =>
            camposObrigatoriosTrecho.some((c) => !isBlank(String(t[c.key] ?? "")));

          if (!semProducao) {
            const trechosComConteudo = producaoCauq.trechos.filter(trechoTemConteudo);

            if (trechosComConteudo.length === 0) {
              irParaBloco("producao");
              toast({
                title: "⚠️ Produção do dia obrigatória",
                description: "Preencha ao menos 1 trecho completo na Produção do Dia (CAUQ), ou marque 'Sem Produção neste dia'.",
                variant: "destructive",
              });
              return;
            }

            const trechoIncompleto = producaoCauq.trechos
              .map((t, idx) => {
                const faltantes = camposObrigatoriosTrecho
                  .filter((c) => isBlank(String(t[c.key] ?? "")))
                  .map((c) => c.label);
                return { t, idx, faltantes };
              })
              .find(({ t, faltantes }) => trechoTemConteudo(t) && faltantes.length > 0);

            if (trechoIncompleto) {
              irParaBloco("producao");
              toast({
                title: `⚠️ Trecho ${trechoIncompleto.idx + 1} incompleto`,
                description: `Faltando: ${trechoIncompleto.faltantes.join(", ")}.`,
                variant: "destructive",
              });
              return;
            }
          }

          const terceirizadosComConteudo = terceirizados.filter((t) => t.empresa_id || t.funcionario_ids.length > 0);

          if (!semEfetivoTerceirizado && terceirizadosComConteudo.length === 0) {
            irParaBloco("terceirizados");
            toast({
              title: "⚠️ Efetivo terceirizado obrigatório",
              description: "Preencha o efetivo terceirizado ou marque a opção " + "'Sem efetivos terceirizados neste lançamento'" + ".",
              variant: "destructive",
            });
            return;
          }

          const terceirizadoIncompleto = terceirizadosComConteudo.find(
            (t) => isBlank(t.empresa_id) || t.funcionario_ids.length === 0,
          );

          if (terceirizadoIncompleto) {
            irParaBloco("terceirizados");
            toast({
              title: "⚠️ Efetivo terceirizado incompleto",
              description: "Selecione empresa e funcionários em cada card de efetivo terceirizado preenchido.",
              variant: "destructive",
            });
            return;
          }
        }
      }
    }

    if (!semProducao && ["CAUQ", "INFRAESTRUTURA", "INFRA", "PAVIMENTAÇÃO", "PAVIMENTACAO"].includes(tipoRdo || "")) {
      const getInvalidEspessura = (esp: number | null) => esp !== null && esp > 0 && esp < 0.5; // 0,5 cm (meio cm) é válido; < 0,5 é provável metro (0,17)

      if (tipoRdo === "INFRAESTRUTURA" || tipoRdo === "INFRA") {
        const invalidInfra = infraProducao
          .map((row, idx) => {
            const comp = parseBRNumber(row.comprimento_m);
            const esp = parseBRNumber(row.espessura_cm);
            return { idx, comp, esp, hasAny: !!(row.tipo_servico || row.sentido || row.estaca_inicial || row.estaca_final || row.comprimento_m || row.largura_m || row.espessura_cm) };
          })
          .find((r) => r.hasAny && ((r.comp !== null && r.comp < 0) || getInvalidEspessura(r.esp)));

        if (invalidInfra) {
          const problems: string[] = [];
          if (invalidInfra.comp !== null && invalidInfra.comp < 0) problems.push("comprimento negativo");
          if (getInvalidEspessura(invalidInfra.esp)) problems.push("espessura em formato metro (ex.: 0,17)");
          irParaBloco("producao");
          toast({
            title: `⚠️ Produção Infra - linha ${invalidInfra.idx + 1} inválida`,
            description: `Corrija: ${problems.join(" e ")}. Use comprimento positivo e espessura em cm (ex.: 17, 3, 5).`,
            variant: "destructive",
          });
          return;
        }
      }

      if (tipoRdo === "CAUQ" || tipoRdo === "PAVIMENTAÇÃO" || tipoRdo === "PAVIMENTACAO") {
        const invalidCauq = producaoCauq.trechos
          .map((row, idx) => {
            const comp = parseBRNumber(row.comprimento_m);
            const esp = parseBRNumber(row.espessura_m);
            const hasAny = !!(row.tipo_servico || row.sentido || row.faixa || row.estaca_inicial || row.estaca_final || row.comprimento_m || row.largura_m || row.espessura_m || row.densidade || row.observacoes);
            return { idx, comp, esp, hasAny };
          })
          .find((r) => r.hasAny && ((r.comp !== null && r.comp < 0) || getInvalidEspessura(r.esp)));

        if (invalidCauq) {
          const problems: string[] = [];
          if (invalidCauq.comp !== null && invalidCauq.comp < 0) problems.push("comprimento negativo");
          if (getInvalidEspessura(invalidCauq.esp)) problems.push("espessura em formato metro (ex.: 0,17)");
          irParaBloco("producao");
          toast({
            title: `⚠️ Produção Pavimentação - trecho ${invalidCauq.idx + 1} inválido`,
            description: `Corrija: ${problems.join(" e ")}. Use comprimento positivo e espessura em cm (ex.: 17, 3, 5).`,
            variant: "destructive",
          });
          return;
        }
      }
    }

    const kitSemMotivo = header.status_obra === "Trabalhou" && !isPatioRdo ? kitPendente(kits, equipamentosAtuais, naoUtilizados) : [];
    if (kitSemMotivo.length) {
      toast({ title: "Kit do caminhão incompleto", description: `Marque se veio ou escolha o motivo: ${kitSemMotivo.join(", ")}`, variant: "destructive" });
      irParaBloco("equipamentos", "rdo-kit");
      return;
    }

    if (isOnline && profile?.company_id && header.equipe && header.status_obra === "Trabalhou") {
      const { data: latestStandards, error: standardError } = await (supabase as any)
        .from("rdo_equipamento_padroes").select("tipo,ativo")
        .eq("company_id", profile.company_id).eq("equipe", header.equipe).eq("ativo", true);
      if (standardError) {
        toast({ title: "Conferência indisponível", description: "Não foi possível validar os padrões da equipe. Tente novamente antes de enviar.", variant: "destructive" });
        return;
      }
      const remaining = findMissingStandardTypes(latestStandards || [], semEquipamentos ? [] : equipamentos, naoUtilizados);
      if (remaining.length) {
        toast({ title: "Equipamentos previstos não conferidos", description: `Lance ou justifique: ${remaining.join(", ")}`, variant: "destructive" });
        irParaBloco("equipamentos", "rdo-review-equipamentos");
        return;
      }
    }

    // Sem internet não há como consultar o servidor: vale o usuário já identificado ao abrir a tela.
    const user = isOnline
      ? (await supabase.auth.getUser()).data.user
      : profile ? { id: profile.user_id } : null;
    if (!user) {
      toast({
        title: "Erro",
        description: isOnline ? "Sessão expirada. Faça login novamente." : "Sem internet, não foi possível identificar o usuário. A cópia fica neste aparelho; envie quando a conexão voltar.",
        variant: "destructive",
      });
      return;
    }
    const preenchidoPor = header.preenchido_por || profile?.nome_completo || "Não identificado";
    const encarregado = header.encarregado?.trim() || "";
    const engenheiroResponsavel = header.engenheiro_responsavel?.trim() || "";
    const rdoPayload = {
      data: header.data,
      obra_nome: header.obra_nome,
      ogs_id: header.ogs_id || null,
      equipe: header.equipe || null,
      equipamentos_nao_utilizados: ausenciasGravaveis(naoUtilizados, equipamentosAtuais),
      local: header.local?.trim() || null,
      turno: normalizedTurno,
      clima: header.status_obra || null,
      motivo_cancelamento: statusSemOperacao ? (observacoesGerais || null) : (motivoCancelamento || null),
      responsavel: encarregado || preenchidoPor, // legado — compat
      preenchido_por: preenchidoPor,
      encarregado: encarregado || null,
      empreiteiro: empreiteiro || null,
      engenheiro_responsavel: engenheiroResponsavel || null,
      observacoes_gerais: observacoesGerais || null,
      sem_nota: semNota,
      sem_producao: semProducao,
      tipo_rdo: tipoRdo || null,
      company_id: profile?.company_id || null,
      // Envio deve retirar o registro da seção de rascunhos em Meus Lançamentos
      status_validacao: "enviado",
    };

    if (!isOnline) {
      const editId = searchParams.get("edit");
      if (submitInFlightRef.current) return;
      submitInFlightRef.current = true;
      try {
        await saveRdoOffline(
          {
            ...dadosParaGravar(),
            rdoId: editId,
            rdoPayload: editId
              ? { ...rdoPayload, editado_por: user.id, editado_por_nome: (profile?.nome_completo || preenchidoPor).trim() || null, editado_em: new Date().toISOString() }
              : { ...rdoPayload, user_id: user.id },
          },
          tipoRdo || "RDO",
        );
      } catch (err: any) {
        toast({ title: "Não foi possível guardar no aparelho", description: err?.message || "Tente novamente quando a internet voltar.", variant: "destructive" });
        return;
      } finally {
        submitInFlightRef.current = false;
      }

      rascunhoLocal.limpar();
      toast({
        title: "Lançamento salvo offline ✅",
        description: "Será sincronizado quando a internet voltar.",
      });

      if (showNavigate) goBack();
      return;
    }

    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    setSaving(true);
    try {
      // RDO payload ready

      const editId = searchParams.get("edit");
      let rdoId: string;

      if (editId) {
        // Modo edição: atualiza registro existente sem trocar o autor original
        const editorName = (profile?.nome_completo || preenchidoPor || "").trim() || null;
        const { error: updError } = await (supabase as any)
          .from("rdo_diarios")
          .update({
            ...rdoPayload,
            editado_por: user.id,
            editado_por_nome: editorName,
            editado_em: new Date().toISOString(),
          })
          .eq("id", editId);
        if (updError) throw updError;
        rdoId = editId;
      } else {
        const { data: rdo, error: rdoError } = await (supabase as any)
          .from("rdo_diarios")
          .insert({ ...rdoPayload, user_id: user.id })
          .select("id")
          .single();

        if (rdoError) {
          if (isUniqueViolation(rdoError)) {
            const existingId = await findExistingRdoIdByNaturalKey({
              data: rdoPayload.data,
              obra_nome: rdoPayload.obra_nome,
              tipo_rdo: rdoPayload.tipo_rdo,
              preenchido_por: rdoPayload.preenchido_por,
              turno: rdoPayload.turno,
              company_id: rdoPayload.company_id,
              user_id: user.id,
            });

            await logDupBlockEvent({
              stage: "envio",
              scope: "rdo_diarios",
              rdoId: existingId || null,
              errorCode: String(rdoError.code || ""),
              payload: {
                strategy: existingId ? "fallback_update" : "conflict_without_match",
                data: rdoPayload.data,
                obra_nome: rdoPayload.obra_nome,
                tipo_rdo: rdoPayload.tipo_rdo,
                turno: rdoPayload.turno,
              },
            });
            if (!existingId) throw rdoError;
            rdoId = existingId;

            const editorName = (profile?.nome_completo || preenchidoPor || "").trim() || null;
            const { error: updError } = await (supabase as any)
              .from("rdo_diarios")
              .update({
                ...rdoPayload,
                editado_por: user.id,
                editado_por_nome: editorName,
                editado_em: new Date().toISOString(),
              })
              .eq("id", existingId);
            if (updError) throw updError;
          } else {
            throw rdoError;
          }
        } else {
          rdoId = rdo.id;
        }
      }

      const completo = await persistRdoChildren(rdoId);
      rascunhoLocal.limpar();

      // Build HTML report and send email
      const htmlReport = buildHtmlReport(
        rdoId,
        header,
        tipoRdo,
        producaoCauq,
        nfMassa,
        efetivo,
        equipamentos,
        globalEntrada,
        globalSaida,
        { teveUsinagem, totalUsinado, atividadesCanteiro },
        encarregado || preenchidoPor,
        tipoRdo === "PV" ? pvData : undefined,
        tipoRdo === "CAUQ" ? sinalizacoesHorizontais : undefined,
        tipoRdo === "CAUQ" ? informacoesDmt : undefined,
        { semNota, semProducao },
        observacoesGerais,
        {
          semEfetivosTerceirizados: semEfetivoTerceirizado,
          entries: terceirizados,
          empresas: empresasTerceiras,
          funcionarios: funcionariosTerceiros,
        },
      );
      let emailSent = false;
      try {
        // Sending email
        const fmtDate = (d: string) => { const [y,m,day] = d.split("-"); return `${day}/${m}/${y}`; };
        const rdoSubject = `RDO - ${header.obra_nome} - ${fmtDate(header.data)}`;
        const { data: emailResult, error: emailError } = await supabase.functions.invoke("send-rdo-email", {
          body: { rdo_id: rdoId, html_report: htmlReport, subject: rdoSubject },
        });
        // Email response received

        if (emailError) {
          console.error("Email invoke error:", emailError);
        } else if (emailResult?.success) {
          emailSent = true;
          // Send push notifications to users who opted in for RDO notifications
          try {
            const { data: myProfile } = await supabase
              .from("profiles")
              .select("company_id")
              .eq("user_id", user?.id)
              .maybeSingle();
            const myCompanyId = (myProfile as any)?.company_id;

            if (myCompanyId) {
              const { data: prefs } = await (supabase as any)
                .from("notification_prefs")
                .select("user_id")
                .eq("company_id", myCompanyId)
                .eq("notify_rdo", true)
                .neq("user_id", user.id);

              const { data: targets } = await (supabase as any)
                .from("notification_targets")
                .select("target_user_id")
                .eq("source_user_id", user.id)
                .eq("company_id", myCompanyId)
                .eq("event_type", "rdo");

              const allTargetIds = new Set<string>([
                ...((prefs || []).map((p: any) => p.user_id).filter(Boolean)),
                ...((targets || []).map((t: any) => t.target_user_id).filter(Boolean)),
              ]);
              allTargetIds.delete(user.id);

              const fmtDatePush = (d: string) => {
                const [y, m, day] = d.split("-");
                return `${day}/${m}/${y}`;
              };
              const pushUrl = rdoId ? `/visualizar-rdo/${rdoId}` : "/obras";

              for (const userId of allTargetIds) {
                supabase.functions.invoke("send-push", {
                  body: {
                    user_id: userId,
                    title: "📋 Novo RDO enviado",
                    body: `${header.obra_nome} — ${fmtDatePush(header.data)}`,
                    url: pushUrl,
                  },
                }).catch(() => {});
              }
            }
          } catch {}
        } else {
          console.warn("Email response:", emailResult);
        }
      } catch (emailErr) {
        console.warn("Email send failed:", emailErr);
      }

      // Push de confirmação para o próprio apontador
      try {
        const pushUrl = rdoId ? `/visualizar-rdo/${rdoId}` : "/obras";
        const fmtDate = (d: string) => {
          const [y, m, day] = d.split("-");
          return `${day}/${m}/${y}`;
        };
        supabase.functions.invoke("send-push", {
          body: {
            user_id: user.id,
            title: "✅ RDO enviado com sucesso",
            body: `${header.obra_nome} — ${fmtDate(header.data)}`,
            url: pushUrl,
          },
        }).catch(() => {});
      } catch {}

      toast({
        title: emailSent ? "✅ RDO Salvo e E-mail Enviado!" : "✅ RDO Salvo!",
        description: !completo ? AVISO_COMPLEMENTOS : emailSent
          ? "Relatório registrado e e-mail enviado com sucesso."
          : "Relatório registrado com sucesso.",
        action: (
          <button
            onClick={() => navigate(`/relatorios/rdo/${encodeURIComponent(header.obra_nome)}?ini=${header.data}&fim=${header.data}&returnTo=${returnTo}`)}
            className="text-xs bg-primary text-primary-foreground px-3 py-1.5 rounded-lg font-medium whitespace-nowrap"
          >
            Ver PDF / Exportar →
          </button>
        ),
      });
      if (showNavigate) goBack();
    } catch (err: any) {
      console.error(err);
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
      submitInFlightRef.current = false;
    }
  };

  const handleSubmit = () => handleSubmitInternal(true);

  const trabalhou = header.status_obra === "Trabalhou";
  const infra = tipoRdo === "INFRAESTRUTURA";
  const responsaveisLivres = tipoRdo === "CANTEIRO";
  const soma = (valores: string[]) => fmtBR(valores.reduce((t, v) => t + (parseBRNumber(v) || 0), 0));
  const resumos = {
    dados: isPatioRdo ? resumoDados([{ nome: "Data", valor: header.data, exigido: true }]) : resumoDados([
      { nome: "Data", valor: header.data, exigido: true },
      { nome: "Turno", valor: header.turno, exigido: true },
      { nome: "OGS", valor: header.obra_nome, exigido: true },
      { nome: "Status", valor: header.status_obra, exigido: true },
      { nome: "Encarregado", valor: header.encarregado, exigido: !responsaveisLivres },
      { nome: "Engenheiro", valor: header.engenheiro_responsavel, exigido: !responsaveisLivres && !infra },
      { nome: "Equipe", valor: header.equipe, exigido: tipoRdo === "CAUQ" && trabalhou && equipesDisponiveis.length > 0 },
    ]),
    notas: tipoRdo === "CAUQ"
      ? semNota ? resumoDispensado("Sem nota neste dia") : resumoLinhas(nfMassa, {
          um: "nota", varios: "notas", obrigatorios: ["placa", "usina", "nf", "tonelagem", "tipo_material"], exigido: trabalhou,
          detalhe: `${soma(nfMassa.map(n => n.tonelagem))} t`,
        })
      : infra ? resumoLinhas(nfConcreto, { um: "nota", varios: "notas" }) : resumoLinhas(nfInsumos, { um: "nota", varios: "notas" }),
    producao: semProducao ? resumoDispensado("Sem produção neste dia")
      : infra ? resumoLinhas(infraProducao, { um: "trecho", varios: "trechos" })
      : resumoLinhas(producaoCauq.trechos, {
          um: "trecho", varios: "trechos", ignorar: ["observacoes"], exigido: trabalhou,
          obrigatorios: ["tipo_servico", "sentido", "faixa", "estaca_inicial", "estaca_final", "comprimento_m", "largura_m", "espessura_m", "densidade"],
        }),
    sinalizacao: resumoLinhas(sinalizacoesHorizontais, { um: "sinalização", varios: "sinalizações" }),
    dmt: resumoDmt(informacoesDmt),
    equipamentos: isPatioRdo
      ? resumoLinhas(equipamentosPatio, { um: "equipamento", varios: "equipamentos", ignorar: ["status_patio"] })
      : resumoEquipamentos(equipamentos, semEquipamentos, trabalhou ? tiposPendentes : []),
    equipe: resumoEquipe(efetivo, !isPatioRdo && semEquipeCampo),
    terceirizados: resumoTerceirizados(terceirizados, semEfetivoTerceirizado, tipoRdo === "CAUQ" && trabalhou),
    observacoes: resumoTexto(observacoesGerais, statusSemOperacao),
  };
  const bloco = (id: string) => ({ id, fechado: !!blocosFechados[id], onAlternar: alternarBloco });
  const idsBlocos = ["dados", "notas", "producao", "sinalizacao", "dmt", "pv", "equipamentos", "equipe", "terceirizados", "atividades", "observacoes"];
  const algumFechado = idsBlocos.some(id => blocosFechados[id]);
  const horaRascunho = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="min-h-screen bg-page flex flex-col">
      {/* Gradient Header */}
      <header className="sm:sticky top-0 z-50 bg-header-gradient px-2 sm:px-4 py-2 sm:py-3 shadow-lg">
        <div className="flex flex-wrap items-center gap-1 sm:gap-3">
          <button onClick={goBack} className="text-white/80 hover:text-white p-2 rounded-lg hover:bg-white/10 transition-colors">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <LogoHomeButton className="w-10 h-10 wf-mark" />
          <div className="order-last basis-full flex flex-wrap items-baseline gap-x-2 sm:order-none sm:block sm:flex-1">
            <h1 className="text-lg font-display font-bold text-white">RDO Digital</h1>
            <p className="text-[.8125rem] text-[#c0dbe5]">Relatório Diário de Obra</p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={handleSaveDraft}
            disabled={savingDraft || bloquearSalvarRascunhoEmRegistroEnviado || (!header.obra_nome && !isPatioRdo)}
            className="ml-auto px-2 sm:px-3 min-h-11 h-auto whitespace-normal bg-white/15 border-white/30 text-white hover:bg-white/25 gap-1.5 text-xs font-bold rounded-lg"
          >
            <Save className="w-4 h-4" />
            {savingDraft ? "Salvando..." : "Rascunho"}
          </Button>
        </div>
      </header>

      {rascunhoLocal.encontrado ? (
        <div className="flex-1 p-4">
          <section className="rdo-card mx-auto max-w-xl space-y-4" aria-labelledby="rdo-retomar">
            <div className="space-y-1">
              <h2 id="rdo-retomar" className="text-lg font-bold">Continuar de onde parou?</h2>
              <p className="text-sm text-muted-foreground">
                Há um preenchimento guardado neste aparelho em {horaRascunho(rascunhoLocal.encontrado.salvoEm)}
                {rascunhoLocal.encontrado.dados.header.obra_nome && <>, OGS {rascunhoLocal.encontrado.dados.header.obra_nome}</>}
                , dia {formatDateBRShort(rascunhoLocal.encontrado.dados.header.data)}, que não foi enviado.
              </p>
              {isEditMode && <p className="text-sm text-amber-800">Se este RDO foi alterado em outro aparelho depois disso, comece pela versão salva.</p>}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="min-h-12 sm:flex-1" onClick={() => rascunhoLocal.continuar(restaurarFormulario)}>Continuar preenchimento</Button>
              <Button variant="outline" className="min-h-12 sm:flex-1" onClick={rascunhoLocal.descartar}>
                {isEditMode ? "Descartar e usar a versão salva" : "Descartar e começar novo"}
              </Button>
            </div>
          </section>
        </div>
      ) : <>
      <div className="rdo-blocos flex-1 space-y-5 py-4">

        {/* PASSO 1: Tipo de RDO — sempre primeiro */}
        <div className="px-4">
          <RdoTipoSelector value={tipoRdo} onChange={v => {
            if (v !== tipoRdo) {
              setSemNota(false);
              setSemProducao(false);
              setSemEquipamentos(false);
              setSemEquipeCampo(false);
            }
            setTipoRdo(v);
            if (v === "PATIO") handleHeaderChange("obra_nome", "BASE / PÁTIO CENTRAL");
          }} />
          {isEditMode && !tipoRdo && (
            <div className="mt-2 px-1 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
              ⚠️ Selecione o tipo do RDO acima para visualizar e editar os dados carregados.
            </div>
          )}
        </div>

        {tipoRdo && (
          <div className="flex justify-end px-4">
            <button type="button" className="min-h-11 text-sm font-semibold text-primary hover:underline"
              onClick={() => setBlocosFechados(algumFechado ? {} : Object.fromEntries(idsBlocos.map(id => [id, true])))}>
              {algumFechado ? "Abrir todos os blocos" : "Recolher todos os blocos"}
            </button>
          </div>
        )}

        {/* PASSO 2: Informações Gerais — oculto no Pátio Central e enquanto tipo não escolhido */}
        {tipoRdo && !isPatioRdo && (
          <RdoBloco {...bloco("dados")} titulo="Dados da obra" resumo={resumos.dados}>
            <RdoHeader
              data={header}
              onChange={handleHeaderChange}
              encarregadoObrigatorio={!(["CANTEIRO", "PATIO"].includes(tipoRdo || ""))}
              engenheiroObrigatorio={!(["INFRAESTRUTURA", "INFRA", "CANTEIRO", "PATIO"].includes(tipoRdo || ""))}
            />
            <div className="rdo-card space-y-2">
              <label htmlFor="rdo-equipe" className="text-sm font-semibold">Equipe deste RDO {tipoRdo === "CAUQ" && "(obrigatória quando trabalhou)"}</label>
              <select id="rdo-equipe" value={header.equipe} onChange={e => handleHeaderChange("equipe", e.target.value)} className="w-full h-11 rounded-lg border border-border bg-card px-3">
                <option value="">Selecione a equipe</option>
                {header.equipe && !equipesDisponiveis.includes(header.equipe) && <option value={header.equipe}>{header.equipe} (histórico)</option>}
                {equipesDisponiveis.map(team => <option key={team} value={team}>{team}</option>)}
              </select>
              {equipesDoEncarregado.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">{equipesDoEncarregado.length === 1 ? "Equipe deste encarregado:" : "Equipes deste encarregado:"}</p>
                  <div className="flex flex-wrap gap-2">
                    {equipesDoEncarregado.map(nome => (
                      <button key={nome} type="button" onClick={() => handleHeaderChange("equipe", nome)}
                        className="min-h-11 rounded-lg border border-primary px-3 text-sm font-semibold text-primary hover:bg-primary/5">
                        Usar {nome}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </RdoBloco>
        )}

        {/* Pátio: só data */}
        {isPatioRdo && (
          <RdoBloco {...bloco("dados")} titulo="Data" resumo={resumos.dados}>
            <div className="rdo-card">
              <input
                type="date"
                aria-label="Data"
                value={header.data}
                onChange={e => handleHeaderChange("data", e.target.value)}
                className="w-full h-12 rounded-xl border border-border bg-secondary px-3 text-base focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </RdoBloco>
        )}

        <DiaryDeadlineDialog enabled={!isEditMode} />

        {tipoRdo && !isPatioRdo && isUnlockLoading && !isEditMode && (
          <div className="mx-4 rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
            Verificando prazo de lançamento...
          </div>
        )}

        {tipoRdo && !isPatioRdo && shouldBlockByDeadline ? (
          <div className="px-4">
            <PrazoExpiradoCard date={header.data} prazoLabel={prazoLabel} onBack={goBack} />
          </div>
        ) : (
          <>
            {ultimoRdo && (
              <RepetirUltimoRdo ultimo={ultimoRdo} obraAtual={header.obra_nome} preenchidas={partesPreenchidas} onRepetir={repetirUltimoRdo} />
            )}
            {/* Cancelou: justificativa + botão copiar dia anterior */}
            {!isPatioRdo && statusSemOperacao && (
              <div className="mx-4 rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                <p className="text-sm font-semibold text-amber-900">
                  Status <strong>{header.status_obra}</strong>: campos operacionais foram ocultados.
                </p>
                <p className="text-xs text-amber-800">
                  Preencha apenas <strong>Observações Gerais</strong> com a justificativa. Equipamentos e equipe em campo serão copiados automaticamente do RDO do dia anterior.
                </p>
                {copiandoDiaAnterior && (
                  <p className="text-xs text-amber-800">⏳ Copiando equipamentos e equipe do dia anterior...</p>
                )}
              </div>
            )}
            {/* placeholder para manter estrutura */}

            {!statusSemOperacao && infra && (
              <>
                <RdoBloco {...bloco("producao")} titulo="Empreiteiro e produção" resumo={resumos.producao}>
                  <SectionInfraestrutura
                    empreiteiro={empreiteiro}
                    producao={infraProducao}
                    onChangeEmpreiteiro={setEmpreiteiro}
                    onChangeProducao={setInfraProducao}
                    tipoRdo="INFRA"
                    semProducao={semProducao}
                    onToggleSemProducao={handleToggleSemProducao}
                  />
                </RdoBloco>
                <RdoBloco {...bloco("notas")} titulo="Notas fiscais de concreto" resumo={resumos.notas}>
                  <SectionNfConcreto entries={nfConcreto} onChange={setNfConcreto} />
                </RdoBloco>
              </>
            )}

            {!statusSemOperacao && tipoRdo === "CAUQ" && (
              <>
                <RdoBloco {...bloco("notas")} titulo="Notas fiscais de massa" resumo={resumos.notas}>
                  <SectionCauq
                    entries={nfMassa}
                    onChange={setNfMassa}
                    tipoRdo="CAUQ"
                    semNota={semNota}
                    onToggleSemNota={handleToggleSemNota}
                  />
                </RdoBloco>
                <RdoBloco {...bloco("producao")} titulo="Produção do dia" resumo={resumos.producao}>
                  <SectionProducaoCauq
                    data={producaoCauq}
                    onChange={setProducaoCauq}
                    tipoRdo="CAUQ"
                    nfEntries={nfMassa}
                    semProducao={semProducao}
                    onToggleSemProducao={handleToggleSemProducao}
                  />
                </RdoBloco>
                <RdoBloco {...bloco("sinalizacao")} titulo="Sinalização horizontal" resumo={resumos.sinalizacao}>
                  <SectionSinalizacaoDmt sinalizacoes={sinalizacoesHorizontais} onChangeSinalizacoes={setSinalizacoesHorizontais} />
                </RdoBloco>
                <RdoBloco {...bloco("dmt")} titulo="DMT" resumo={resumos.dmt}>
                  <SectionDmt dmt={informacoesDmt} onChange={setInformacoesDmt} />
                </RdoBloco>
              </>
            )}
            {!statusSemOperacao && tipoRdo === "CANTEIRO" && (
              <RdoBloco {...bloco("notas")} titulo="Notas fiscais de insumos" resumo={resumos.notas}>
                <SectionCanteiro entries={nfInsumos} onChange={setNfInsumos} tipoRdo="CANTEIRO" />
              </RdoBloco>
            )}
            {!statusSemOperacao && tipoRdo === "PV" && (
              <RdoBloco {...bloco("pv")} titulo="Poço de visita">
                <SectionPV data={pvData} onChange={setPvData} />
              </RdoBloco>
            )}
            {/* SectionAeroPavGru removida — Drenagem & Terraplanagem sem seção de marmitas */}

            {tipoRdo && !statusSemOperacao && (
              <>
                <RdoBloco {...bloco("equipamentos")} titulo={isPatioRdo ? "Equipamentos no pátio" : "Equipamentos"} resumo={resumos.equipamentos}>
                {!isPatioRdo && (
                  <div className="rounded-xl border border-border bg-card p-3">
                    <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={semEquipamentos}
                        onChange={(e) => handleToggleSemEquipamentos(e.target.checked)}
                        className="h-4 w-4 rounded border-border"
                      />
                      Sem Equipamentos
                    </label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Marque quando não houver equipamento para lançar neste RDO.
                    </p>
                  </div>
                )}

                {isPatioRdo ? (
                  <SectionEquipamentosPatio entries={equipamentosPatio} onChange={setEquipamentosPatio} />
                ) : (
                  !semEquipamentos && (
                    <SectionEquipamentos entries={equipamentos} onChange={setEquipamentos} tipoRdo={tipoRdo === "INFRAESTRUTURA" ? "INFRA" : tipoRdo} />
                  )
                )}
                {!isPatioRdo && !semEquipamentos && (
                  <KitCaminhao equipamentos={equipamentos} onChange={setEquipamentos} maquinas={maquinasAtivas} kits={kits} usosNoDia={usosNoDia} ausencias={naoUtilizados} onAusencias={setNaoUtilizados} />
                )}

                {!isPatioRdo && header.status_obra === "Trabalhou" && (header.equipe || diariosSugeridos.length > 0) && (
                  <section id="rdo-review-equipamentos" tabIndex={-1} className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-sm">
                    <h3 className="font-bold text-amber-950">Conferência de equipamentos e motoristas</h3>
                    {conferenciaLoading && <p>Conferindo padrões e diários...</p>}
                    {!isOnline && <p role="alert" className="text-amber-900">Sem conexão: padrões e diários de outros módulos não podem ser conferidos agora. Revise o RDO ao sincronizar.</p>}
                    {conferenciaAviso && <p role="alert" className="text-amber-900">{conferenciaAviso}</p>}
                    {!!header.equipe && isOnline && !conferenciaLoading && padroesEquipe.length === 0 && !conferenciaAviso && <p>Não há tipos padrão configurados para esta equipe. Confira os equipamentos manualmente.</p>}
                    {padroesEquipe.map(p => {
                      const missing = findMissingStandardTypes([p], equipamentosAtuais, []);
                      if (!missing.length) return <p key={p.tipo} className="text-green-800">✓ {p.tipo} lançado</p>;
                      const reason = naoUtilizados.find(x => x.tipo === p.tipo)?.motivo || "";
                      return <div key={p.tipo} className="rounded-lg border bg-card p-3 space-y-2">
                        <p className={reason.trim() ? "font-semibold text-green-800" : "font-semibold text-amber-900"}>
                          {reason.trim() ? `✓ ${p.tipo} justificado como não utilizado` : `⚠️ Falta lançamento de ${p.tipo}`}
                        </p>
                        {!reason.trim() && <p>Adicione na seção Equipamentos acima, ou informe por que não foi utilizado.</p>}
                        <input aria-label={`Motivo para não lançar ${p.tipo}`} value={reason} placeholder="Motivo: não utilizado, indisponível..." className="w-full h-10 rounded-md border px-3"
                          onChange={event => setNaoUtilizados(current => [...current.filter(x => x.tipo !== p.tipo), { tipo: p.tipo, motivo: event.target.value }])} />
                      </div>;
                    })}
                    {diariosSugeridos.map(s => <div key={s.diaryId} className="rounded-lg border bg-card p-3 space-y-2">
                      <p className="font-semibold">Diário encontrado: {s.frota} — {s.operador || "Operador não informado"}</p>
                      <div className="flex flex-wrap gap-2">
                        {s.faltaFrota && <Button type="button" size="sm" variant="outline" onClick={() => void addFrotaDoDiario(s.diaryId)}>Incluir frota no RDO</Button>}
                        {s.faltaOperador && <Button type="button" size="sm" variant="outline" onClick={() => void addOperadorDoDiario(s.diaryId)}>Incluir motorista no efetivo</Button>}
                      </div>
                    </div>)}
                  </section>
                )}
                </RdoBloco>

                <RdoBloco {...bloco("equipe")} titulo={isPatioRdo ? "Mão de obra no pátio" : "Equipe em campo"} resumo={resumos.equipe}>
                {!isPatioRdo && (
                  <div className="rounded-xl border border-border bg-card p-3">
                    <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={semEquipeCampo}
                        onChange={(e) => handleToggleSemEquipeCampo(e.target.checked)}
                        className="h-4 w-4 rounded border-border"
                      />
                      Sem Equipe em Campo
                    </label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Marque quando não houver equipe própria para lançar neste RDO.
                    </p>
                  </div>
                )}
                
                {(isPatioRdo || !semEquipeCampo) && <StepEfetivo
                  semCarregarEquipe={isPatioRdo}
                  entries={efetivo}
                  onChange={setEfetivo}
                  globalEntrada={globalEntrada}
                  globalSaida={globalSaida}
                  onChangeGlobalEntrada={setGlobalEntrada}
                  onChangeGlobalSaida={setGlobalSaida}
                  equipe={header.equipe}
                  membrosEquipe={membrosEquipe}
                  carregandoMembros={carregandoMembros}
                  onEscolherEquipe={() => irParaBloco("dados", "rdo-equipe")}
                />}
                </RdoBloco>
                {!isPatioRdo && (
                  <RdoBloco {...bloco("terceirizados")} titulo="Efetivo terceirizado" resumo={resumos.terceirizados}>
                  <SectionEfetivoTerceirizado
                    entries={terceirizados}
                    onChange={setTerceirizados}
                    semEfetivos={semEfetivoTerceirizado}
                    onToggleSemEfetivos={handleToggleSemEfetivoTerceirizado}
                    empresas={empresasTerceiras}
                    funcionarios={funcionariosTerceiros}
                    loadingData={loadingTerceiros}
                  />
                  </RdoBloco>
                )}
                {!isPatioRdo && tipoRdo === "CANTEIRO" && (
                  <RdoBloco {...bloco("atividades")} titulo="Atividades de canteiro">
                  <SectionAtividadesCanteiro
                    teveUsinagem={teveUsinagem}
                    onToggleUsinagem={setTeveUsinagem}
                    totalUsinado={totalUsinado}
                    onChangeTotalUsinado={setTotalUsinado}
                    atividadesCanteiro={atividadesCanteiro}
                    onChangeAtividades={setAtividadesCanteiro}
                  />
                  </RdoBloco>
                )}

              </>
            )}

            {tipoRdo && (
              <RdoBloco {...bloco("observacoes")} titulo="Observações gerais" resumo={resumos.observacoes}>
                <div className="rdo-card">
                  <Textarea
                    value={observacoesGerais}
                    onChange={e => setObservacoesGerais(e.target.value)}
                    placeholder={statusSemOperacao
                      ? "Justifique aqui o motivo do cancelamento/folga..."
                      : "Registre aqui observações importantes sobre o dia de trabalho..."}
                    className="min-h-[120px] bg-white border-border rounded-xl text-base resize-y"
                  />
                </div>
              </RdoBloco>
            )}
          </>
        )}
      </div>

      {!shouldBlockByDeadline && (
        <div className="field-footer bg-white border-t border-border px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-2 shadow-[0_-4px_20px_-4px_hsl(215_60%_50%/0.1)]">
          {(tipoRdo === "CAUQ" || tipoRdo === "PV" || tipoRdo === "AEROPAV") && (
            <Button
              type="button"
              onClick={handleWhatsAppResume}
              className="w-full min-h-12 h-auto whitespace-normal text-base gap-2 font-semibold bg-[#147451] hover:bg-[#105f42] text-white rounded-xl"
            >
              <MessageCircle className="w-5 h-5" /> 📱 Gerar Resumo WhatsApp
            </Button>
          )}
          {tipoRdo === "PV" && (
            <Button
              type="button"
              onClick={handleSaveAndNewStreet}
              disabled={saving || !header.obra_nome || !header.turno}
              className="w-full min-h-12 h-auto whitespace-normal text-base gap-2 font-semibold rounded-xl border-2 border-primary bg-white text-primary hover:bg-primary/5"
            >
              <RotateCw className="w-5 h-5" /> Salvar e Iniciar Nova Rua
            </Button>
          )}
          {(rascunhoLocal.salvoEm || rascunhoLocal.falhou) && (
            <p className={`text-center text-[.8125rem] ${rascunhoLocal.falhou ? "text-amber-800" : "text-muted-foreground"}`}>
              {rascunhoLocal.falhou
                ? "Este aparelho não permitiu a cópia automática. Use Salvar Rascunho."
                : `Cópia automática neste aparelho: ${horaRascunho(rascunhoLocal.salvoEm!)}. Ainda não enviado.`}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              onClick={handleSaveDraft}
              disabled={savingDraft || bloquearSalvarRascunhoEmRegistroEnviado || (!header.obra_nome && !isPatioRdo)}
              variant="outline"
              className="sm:flex-1 min-h-12 h-auto whitespace-normal text-sm gap-2 font-display font-bold rounded-xl border-2 border-primary text-primary hover:bg-primary/5"
            >
              <Save className="w-4 h-4" /> {savingDraft ? "Salvando..." : "Salvar Rascunho"}
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={saving}
              className="sm:flex-1 min-h-12 h-auto whitespace-normal text-sm gap-2 font-display font-bold rounded-xl bg-header-gradient hover:opacity-90 transition-opacity"
            >
              <Send className="w-4 h-4" /> {saving ? "Enviando..." : "Enviar RDO"}
            </Button>
          </div>
        </div>
      )}
      </>}
    </div>
  );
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
