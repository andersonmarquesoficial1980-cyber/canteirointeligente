import { useDataDevolucao } from "@/hooks/useDataDevolucao";
import { passaADevolvido } from "@/lib/devolucaoEquipamento";
import { estaDevolvido } from "@/lib/ondeEsta";
import { currentCompanyShort } from "@/config/company";
import { StorageLink } from "@/components/StorageMedia";
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Edit2, Save, FileText, Loader2, Gauge, Lock, Settings, User, IdCard, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useEquipes } from "@/hooks/useEquipes";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import { X } from "lucide-react";
import { useSmartBack } from "@/hooks/useSmartBack";

type MedidorAtual = {
  valor: number;
  tipo: "horímetro" | "odômetro";
  data: string;
  fonte: string;
} | null;

type CondutorAtualInfo = {
  nome: string;
  data: string | null;
  origem: "diario" | "cadastro" | "nenhum";
  employeeId?: string | null;
} | null;

type CnhDocumentoInfo = {
  employeeId: string;
  employeeName: string;
  employeeRole: string | null;
  employeeMatricula: string | null;
  tipo: string | null;
  validade: string | null;
  status: string | null;
  arquivo_url: string | null;
}[];

function fmtDate(d: string) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function formatBRL(v: number) {
  if (!v) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const STATUS_OPTIONS = [
  { value: "ativo",          label: "✅ Operacional" },
  { value: "em_manutencao", label: "🔧 Em Manutenção" },
  { value: "inoperante",     label: "⛔ Inoperante" },
  { value: "devolver",       label: "↩️ Devolver" },
  { value: "devolvido",      label: "✅ Devolvido" },
  { value: "diaria",         label: "🗓️ Diária" },
  { value: "disposicao",     label: "📦 Disposição" },
  { value: "inativo",        label: "🚫 Inativo (legado)" },
];

const normalizeEquipmentStatus = (status?: string | null) => {
  const s = String(status || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_\s]/g, "")
    .toLowerCase()
    .trim();

  if (!s || s === "ativo" || s === "operacional" || s === "operando") return "ativo";
  if (s.includes("manut")) return "em_manutencao";
  if (s === "inoperante") return "inoperante";
  if (s === "inativo" || s === "inativolegado") return "inativo";
  if (s === "devolver") return "devolver";
  if (s === "devolvido") return "devolvido";
  if (s === "diaria") return "diaria";
  if (s === "disposicao" || s === "reserva") return "disposicao";
  return "ativo";
};

const STATUS_LABELS: Record<string, { label: string; bg: string; cor: string }> = {
  ativo:          { label: "Operacional",  bg: "#dcfce7", cor: "#166534" },
  em_manutencao:  { label: "Manutenção",   bg: "#fef3c7", cor: "#92400e" },
  inoperante:     { label: "Inoperante",   bg: "#fee2e2", cor: "#991b1b" },
  devolver:       { label: "Devolver",     bg: "#ffedd5", cor: "#9a3412" },
  devolvido:      { label: "Devolvido",    bg: "#e0f2fe", cor: "#075985" },
  diaria:         { label: "Diária",       bg: "#ede9fe", cor: "#5b21b6" },
  inativo:        { label: "Inativo",      bg: "#fee2e2", cor: "#991b1b" },
  disposicao:     { label: "Disposição",   bg: "#f1f5f9", cor: "#475569" },
};

/** Trilha isolada: só monta na página cheia, para o painel do Quadro não gravar na trilha de navegação. */
function TrilhaVeiculo({ label }: { label: string }) {
  const { trail, goTo } = useNavigationTrail({ label });
  return (
    <div className="px-4 pb-2 bg-header-gradient">
      <NavigationTrail trail={trail} onSelect={goTo} />
    </div>
  );
}

type FichaProps = {
  /** Modo painel: usa o id recebido, sem botão Voltar/trilha, e avisa o chamador. */
  embedded?: boolean;
  equipamentoId?: string;
  onClose?: () => void;
  onAbrirFuncionario?: (employeeId: string) => void;
  onSalvo?: (id: string, patch: { status: string; setor: string | null; valor_mensal: any }) => void;
};

export default function GestaoFrotasVeiculo({ embedded = false, equipamentoId, onClose, onSalvo, onAbrirFuncionario }: FichaProps = {}) {
  const params = useParams<{ id: string }>();
  const id = embedded ? equipamentoId : params.id;
  const navigate = useNavigate();
  const goBack = useSmartBack("/gestao-frotas");
  const [veiculo, setVeiculo] = useState<any>(null);
  const [statusSalvo, setStatusSalvo] = useState("");
  const { pedir: pedirDevolucao, dialogo: dialogoDevolucao } = useDataDevolucao();
  const [documentos, setDocumentos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editando, setEditando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [medidorAtual, setMedidorAtual] = useState<MedidorAtual>(null);
  const [condutorAtualInfo, setCondutorAtualInfo] = useState<CondutorAtualInfo>(null);
  const [cnhCondutor, setCnhCondutor] = useState<CnhDocumentoInfo>([]);
  const { equipesData, loading: carregandoEquipes } = useEquipes();
  const { isAdmin, loading: loadingIsAdmin } = useIsAdmin();
  const { permissions, loading: loadingPermissoes } = usePermissions();
  const canEditGestaoFrotas = Boolean(isAdmin || permissions?.is_admin);
  const breadcrumbLabel = `Frota ${veiculo?.centro_custo || veiculo?.frota || veiculo?.placa || "Veículo"}`;

  const opcoesEquipe = useMemo(() => {
    const nomes = (equipesData || [])
      .map((eq) => (eq?.nome || "").trim())
      .filter(Boolean);

    const atual = (veiculo?.setor || "").trim();
    if (atual && !nomes.some((n) => n.toLowerCase() === atual.toLowerCase())) {
      nomes.push(atual);
    }

    return [...new Set(nomes)].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [equipesData, veiculo?.setor]);

  useEffect(() => { if (id) buscarDados(); }, [id]);

  useEffect(() => {
    if (!canEditGestaoFrotas && editando) setEditando(false);
  }, [canEditGestaoFrotas, editando]);

  async function buscarDados() {
    setLoading(true);

    const { data: v } = await (supabase as any).from("equipamentos").select("*").eq("id", id).single();

    if (v) { setVeiculo({ ...v, status: normalizeEquipmentStatus(v.status) }); setStatusSalvo(normalizeEquipmentStatus(v.status)); }

    if (v) {
      const filtros = [
        id ? `equipamento_id.eq.${id}` : null,
        v.frota ? `equipment_fleet.eq.${v.frota}` : null,
        v.placa ? `equipment_fleet.eq.${v.placa}` : null,
      ].filter(Boolean).join(",");

      const { data: docsLinked } = await (supabase as any)
        .from("manutencao_documentos")
        .select("*")
        .or(filtros)
        .order("data_vencimento");

      setDocumentos(docsLinked || []);

      const frota = v.frota || v.placa;
      const usaOdometro = ["CAMINHÃO", "CARRETA", "VEÍCULO", "VAN", "MICRO-ÔNIBUS"].some(
        t => (v.tipo || "").toUpperCase().includes(t)
      );

      const [{ data: ultimoDiario }, { data: ultimoAbastec }] = await Promise.all([
        (supabase as any)
          .from("equipment_diaries")
          .select(usaOdometro ? "odometer_final,date,created_at" : "meter_final,date,created_at")
          .eq("equipment_fleet", frota)
          .not(usaOdometro ? "odometer_final" : "meter_final", "is", null)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        (supabase as any)
          .from("abastecimentos")
          .select(usaOdometro ? "km_odometro,data,created_at" : "horimetro,data,created_at")
          .eq("equipment_fleet", frota)
          .not(usaOdometro ? "km_odometro" : "horimetro", "is", null)
          .order("data", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const valorDiario = ultimoDiario ? (usaOdometro ? ultimoDiario.odometer_final : ultimoDiario.meter_final) : null;
      const dataDiario = ultimoDiario?.date || null;
      const valorAbastec = ultimoAbastec ? (usaOdometro ? ultimoAbastec.km_odometro : ultimoAbastec.horimetro) : null;
      const dataAbastec = ultimoAbastec?.data || null;

      let melhor: MedidorAtual = null;
      if (valorDiario != null && dataDiario) {
        melhor = { valor: Number(valorDiario), tipo: usaOdometro ? "odômetro" : "horímetro", data: dataDiario, fonte: "Diário" };
      }
      if (valorAbastec != null && dataAbastec) {
        if (!melhor || dataAbastec >= melhor.data) {
          melhor = { valor: Number(valorAbastec), tipo: usaOdometro ? "odômetro" : "horímetro", data: dataAbastec, fonte: "Abastecimento" };
        }
      }
      setMedidorAtual(melhor);

      const chavesFrota = Array.from(new Set([v.frota, v.placa, v.centro_custo].map((x) => (x || "").trim()).filter(Boolean)));

      const formatarNome = (valor: string | null | undefined) => {
        const txt = (valor || "").trim();
        if (!txt) return "";
        if (!txt.includes("@")) return txt;
        const antesArroba = txt.split("@")[0] || txt;
        return antesArroba.replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim();
      };

      let condutorInfo: CondutorAtualInfo = null;

      if (chavesFrota.length > 0) {
        let query = (supabase as any)
          .from("equipment_diaries")
          .select("equipment_fleet,operator_name,operator_solo,operator_id,operator_solo_id,user_id,created_by,date,created_at,status")
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(30);

        query = chavesFrota.length === 1
          ? query.eq("equipment_fleet", chavesFrota[0])
          : query.in("equipment_fleet", chavesFrota);

        const { data: diariosCondutor } = await query;

        const ultimoComCondutor = (diariosCondutor || []).find((row: any) => {
          const status = String(row?.status || "").toLowerCase();
          if (status === "auto") return false;

          const nomeOperador = (row?.operator_name || row?.operator_solo || "").trim();
          const nomeCriador = formatarNome(row?.created_by);
          return Boolean(nomeOperador || nomeCriador);
        });

        if (ultimoComCondutor) {
          const nome = (ultimoComCondutor.operator_name || ultimoComCondutor.operator_solo || formatarNome(ultimoComCondutor.created_by) || "").trim();
          const employeeId = ultimoComCondutor.operator_id || ultimoComCondutor.operator_solo_id || null;
          condutorInfo = {
            nome,
            data: ultimoComCondutor.date || null,
            origem: "diario",
            employeeId,
          };
        }
      }

      if (!condutorInfo && (v.condutor_atual || "").trim()) {
        condutorInfo = {
          nome: String(v.condutor_atual).trim(),
          data: null,
          origem: "cadastro",
          employeeId: null,
        };
      }

      if (!condutorInfo) {
        condutorInfo = {
          nome: "Sem condutor",
          data: null,
          origem: "nenhum",
          employeeId: null,
        };
      }

      setCondutorAtualInfo(condutorInfo);

      // Busca CNH anexada na ficha do funcionário (Gestão de Pessoas)
      if (
        condutorInfo &&
        condutorInfo.origem !== "nenhum" &&
        condutorInfo.nome &&
        (v.company_id || "").trim()
      ) {
        const nomeCondutor = condutorInfo.nome.trim();
        const nomeUpper = nomeCondutor.toUpperCase();

        let funcionarioSelecionado: any = null;

        if (condutorInfo.employeeId) {
          const { data: funcionarioPorId } = await (supabase as any)
            .from("employees")
            .select("id,name,matricula,role,status")
            .eq("company_id", v.company_id)
            .eq("id", condutorInfo.employeeId)
            .maybeSingle();
          funcionarioSelecionado = funcionarioPorId || null;
        }

        let candidatos: any[] = [];

        if (!funcionarioSelecionado) {
          const { data: candidatosExatos } = await (supabase as any)
            .from("employees")
            .select("id,name,matricula,role,status")
            .eq("company_id", v.company_id)
            .ilike("name", nomeUpper)
            .limit(10);
          candidatos = candidatosExatos || [];
        }

        if (!funcionarioSelecionado && candidatos.length === 0) {
          const nomeCurto = nomeUpper.split(" ").slice(0, 2).join(" ");
          const buscaLike = nomeCurto ? `%${nomeCurto}%` : `%${nomeUpper}%`;
          const { data: candidatosLike } = await (supabase as any)
            .from("employees")
            .select("id,name,matricula,role,status")
            .eq("company_id", v.company_id)
            .ilike("name", buscaLike)
            .limit(20);
          candidatos = candidatosLike || [];
        }

        const normalizar = (txt: string) =>
          String(txt || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .toUpperCase();

        const nomeCondutorNorm = normalizar(nomeUpper);
        const candidatosOrdenados = [...(candidatos || [])].sort((a: any, b: any) => {
          const aNome = normalizar(a?.name || "");
          const bNome = normalizar(b?.name || "");
          const aExato = aNome === nomeCondutorNorm ? 1 : 0;
          const bExato = bNome === nomeCondutorNorm ? 1 : 0;
          if (aExato !== bExato) return bExato - aExato;

          const aMotorista = String(a?.role || "").toUpperCase().includes("MOTORISTA") ? 1 : 0;
          const bMotorista = String(b?.role || "").toUpperCase().includes("MOTORISTA") ? 1 : 0;
          if (aMotorista !== bMotorista) return bMotorista - aMotorista;

          const aAtivo = String(a?.status || "").toLowerCase() === "ativo" ? 1 : 0;
          const bAtivo = String(b?.status || "").toLowerCase() === "ativo" ? 1 : 0;
          return bAtivo - aAtivo;
        });

        if (!funcionarioSelecionado) {
          funcionarioSelecionado = candidatosOrdenados[0] || null;
        }

        if (funcionarioSelecionado?.id) {
          const { data: docsCnh } = await (supabase as any)
            .from("employee_documentos")
            .select("employee_id,tipo,validade,status,arquivo_url")
            .eq("employee_id", funcionarioSelecionado.id)
            .ilike("tipo", "%CNH%")
            .order("created_at", { ascending: false });

          const docsComMeta = (docsCnh || []).map((doc: any) => ({
            employeeId: funcionarioSelecionado.id,
            employeeName: funcionarioSelecionado.name,
            employeeRole: funcionarioSelecionado.role || null,
            employeeMatricula: funcionarioSelecionado.matricula || null,
            tipo: doc.tipo || null,
            validade: doc.validade || null,
            status: doc.status || null,
            arquivo_url: doc.arquivo_url || null,
          }));

          setCnhCondutor(docsComMeta);
        } else {
          setCnhCondutor([]);
        }
      } else {
        setCnhCondutor([]);
      }
    }

    setLoading(false);
  }

  async function salvarEdicao() {
    if (!canEditGestaoFrotas) {
      setEditando(false);
      return;
    }
    let devolucao: { data_fim_locacao?: string | null } = {};
    if (passaADevolvido(statusSalvo, veiculo.status)) {
      const data = await pedirDevolucao(veiculo.frota || "equipamento");
      if (!data) return;
      devolucao = { data_fim_locacao: data };
    } else if (estaDevolvido(statusSalvo) && !estaDevolvido(veiculo.status)) devolucao = { data_fim_locacao: null };

    setSalvando(true);
    // Salva APENAS os campos operacionais — não toca nos dados cadastrais
    const { error } = await (supabase as any).from("equipamentos").update({
      ...devolucao,
      status: normalizeEquipmentStatus(veiculo.status),
      setor: veiculo.setor,
      valor_mensal: veiculo.valor_mensal,
      observacoes: veiculo.observacoes || null,
      motivo_manutencao: veiculo.motivo_manutencao,
      previsao_liberacao: veiculo.previsao_liberacao || null,
      updated_at: new Date().toISOString(),
    }).eq("id", id);
    setSalvando(false);
    if (error) { alert(`Não foi possível salvar: ${error.message}`); return; }
    setEditando(false);
    setStatusSalvo(veiculo.status);
    setVeiculo((v: any) => ({ ...v, ...devolucao }));
    if (id) onSalvo?.(id, { status: normalizeEquipmentStatus(veiculo.status), setor: veiculo.setor, valor_mensal: veiculo.valor_mensal });
  }

  if (loading) return <div className={embedded ? "h-64 flex items-center justify-center" : "min-h-screen flex items-center justify-center"}><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (!veiculo) return <div className="p-8 text-center text-muted-foreground">Veículo não encontrado.</div>;

  const hoje = new Date();
  const docsVencendo = documentos.filter(d => {
    if (!d.data_vencimento) return false;
    const dias = Math.ceil((new Date(`${d.data_vencimento}T12:00:00`).getTime() - hoje.getTime()) / 86400000);
    return dias <= 30;
  });

  const statusAtual = STATUS_LABELS[normalizeEquipmentStatus(veiculo.status)] || STATUS_LABELS["ativo"];
  const condicaoLabel = (veiculo.condicao === "TERCEIRO" || veiculo.categoria === "locado") ? "Terceiro (Locado)" : `Próprio (${currentCompanyShort()})`;
  const isTerceiro = veiculo.condicao === "TERCEIRO" || veiculo.categoria === "locado";
  const cnhPrincipal = cnhCondutor[0] || null;

  const cnhValidadeLabel = (validade: string | null) => {
    if (!validade) return { texto: "Sem validade informada", classe: "text-operational-neutral" };
    const dias = Math.ceil((new Date(`${validade}T12:00:00`).getTime() - Date.now()) / 86400000);
    if (dias < 0) return { texto: `⛔ Vencida em ${fmtDate(validade)}`, classe: "text-red-600 font-semibold" };
    if (dias <= 30) return { texto: `⚠️ Vence em ${fmtDate(validade)} (${dias} dias)`, classe: "text-orange-600 font-semibold" };
    return { texto: `✅ Válida até ${fmtDate(validade)}`, classe: "text-emerald-700 font-semibold" };
  };

  return (
    <div className={embedded ? "bg-page" : "min-h-screen bg-page"}>
      {dialogoDevolucao}
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={embedded ? onClose : goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg" aria-label={embedded ? "Fechar ficha" : "Voltar"}>
          {embedded ? <X className="w-5 h-5" /> : <ArrowLeft className="w-5 h-5" />}
        </button>
        <div className="flex-1">
          <span className="block font-display font-extrabold text-sm text-primary-foreground">
            {veiculo.centro_custo || veiculo.frota || veiculo.placa}
          </span>
          <span className="block text-[11px] text-primary-foreground/80">
            {[veiculo.marca || veiculo.tipo_veiculo, veiculo.modelo_completo || veiculo.nome].filter(Boolean).join(" ") || veiculo.tipo || veiculo.nome} {veiculo.placa && veiculo.placa !== veiculo.frota ? `· ${veiculo.placa}` : ""}
          </span>
        </div>
        {!loadingIsAdmin && !loadingPermissoes && canEditGestaoFrotas ? (
          <Button
            size="sm"
            onClick={() => editando ? salvarEdicao() : setEditando(true)}
            disabled={salvando}
            className="bg-white/20 hover:bg-white/30 text-white border-0 gap-1"
          >
            {editando ? <><Save className="w-4 h-4" /> Salvar</> : <><Edit2 className="w-4 h-4" /> Editar</>}
          </Button>
        ) : (
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/20 text-white/90 border border-white/30">
            Somente leitura
          </span>
        )}
      </header>

      {!embedded && <TrilhaVeiculo label={breadcrumbLabel} />}

      <div className={embedded ? "px-4 py-4 space-y-4" : "max-w-2xl mx-auto px-4 py-4 space-y-4"}>

        {/* Alertas documentos */}
        {docsVencendo.length > 0 && (
          <div className="bg-orange-50 border border-orange-200 rounded-xl p-3">
            <p className="text-sm font-bold text-orange-700">⚠️ {docsVencendo.length} documento{docsVencendo.length !== 1 ? "s" : ""} vencendo</p>
            {docsVencendo.map((d, i) => {
              const dias = Math.ceil((new Date(`${d.data_vencimento}T12:00:00`).getTime() - hoje.getTime()) / 86400000);
              return <p key={i} className="text-xs text-orange-600">{d.tipo_documento}: {dias <= 0 ? "⛔ VENCIDO" : `${dias} dias`}</p>;
            })}
          </div>
        )}

        {/* Horímetro / Odômetro atual */}
        <div className={`rdo-card flex items-center gap-4 ${medidorAtual ? "border-l-4 border-l-primary" : "border-l-4 border-l-muted"}`}>
          <div className="flex-shrink-0 w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
            <Gauge className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">
              {medidorAtual?.tipo === "odômetro" ? "Odômetro Atual" : "Horímetro Atual"}
            </p>
            {medidorAtual ? (
              <>
                <p className="text-xl font-display font-extrabold text-primary leading-tight">
                  {medidorAtual.tipo === "odômetro"
                    ? `${medidorAtual.valor.toLocaleString("pt-BR")} km`
                    : `${medidorAtual.valor.toLocaleString("pt-BR")} h`}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Última atualização: {fmtDate(medidorAtual.data)} • via {medidorAtual.fonte}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-muted-foreground">Sem lançamentos</p>
                <p className="text-[11px] text-muted-foreground">Nenhum diário ou abastecimento registrado</p>
              </>
            )}
          </div>
        </div>

        {/* ── BLOCO 1: DADOS CADASTRAIS (somente leitura — gerenciado no Painel de Controle) */}
        <div className="rdo-card space-y-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-muted-foreground" />
            <h3 className="font-display font-bold text-sm">Dados Cadastrais</h3>
            <span className="text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
              Editar no Painel de Controle
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: "Frota / Centro de Custo", value: veiculo.centro_custo || veiculo.frota || "—" },
              { label: "Placa",             value: veiculo.placa || "—" },
              { label: "Tipo",              value: veiculo.tipo || veiculo.nome || "—" },
              { label: "Marca",             value: veiculo.marca || veiculo.tipo_veiculo || "—" },
              { label: "Modelo / Nome",     value: veiculo.modelo_completo || veiculo.nome || "—" },
              { label: "Série",             value: veiculo.serie || veiculo.chassi || veiculo.patrimonio || "—" },
              { label: "Condição",          value: condicaoLabel },
              { label: "Empresa",           value: veiculo.empresa_proprietaria || veiculo.locadora || "—" },
            ].map(({ label, value }) => (
              <div key={label} className="space-y-0.5">
                <span className="rdo-label">{label}</span>
                <p className="text-sm font-medium text-muted-foreground">{value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* ── BLOCO 2: GESTÃO OPERACIONAL (editável pelo Gestão de Frotas) */}
        <div className="rdo-card space-y-4">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-primary" />
            <h3 className="font-display font-bold text-sm">Gestão Operacional</h3>
            {editando && (
              <span className="text-[10px] text-primary bg-primary/10 px-2 py-0.5 rounded-full font-semibold">
                modo edição
              </span>
            )}
          </div>

          {/* Status */}
          <div className="space-y-1.5">
            <span className="rdo-label">Status do Equipamento</span>
            {editando ? (
              <Select
                value={normalizeEquipmentStatus(veiculo.status) || "ativo"}
                onValueChange={v => setVeiculo((prev: any) => ({
                  ...prev,
                  status: v,
                  // Limpa motivo e previsão se saiu de manutenção
                  motivo_manutencao: v !== "em_manutencao" ? "" : prev.motivo_manutencao,
                  previsao_liberacao: v !== "em_manutencao" ? null : prev.previsao_liberacao,
                }))}
              >
                <SelectTrigger className="h-10 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map(o => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="flex items-center gap-2">
                <span style={{
                  background: statusAtual.bg, color: statusAtual.cor,
                  padding: "4px 12px", borderRadius: 20, fontSize: 13, fontWeight: 700,
                }}>
                  {statusAtual.label}
                </span>
                {estaDevolvido(veiculo.status) && <span className="text-sm">{veiculo.data_fim_locacao ? `em ${fmtDate(veiculo.data_fim_locacao)}` : "sem data de devolução"}</span>}
              </div>
            )}
          </div>

          {/* Observação operacional */}
          <div className="space-y-1.5">
            <span className="rdo-label">Observação</span>
            {editando ? (
              <Input
                value={veiculo.observacoes || ""}
                onChange={e => setVeiculo((v: any) => ({ ...v, observacoes: e.target.value }))}
                placeholder="Ex.: aguardando peça, pendência da obra, orientação da equipe..."
                className="h-10 rounded-xl"
              />
            ) : (
              <p className="text-sm font-medium text-muted-foreground">{veiculo.observacoes || "—"}</p>
            )}
          </div>

          {/* Motivo e previsão — aparecem quando em manutenção */}
          {(editando && (normalizeEquipmentStatus(veiculo.status) === "em_manutencao" || !veiculo.status)) || (!editando && (veiculo.motivo_manutencao || veiculo.previsao_liberacao)) ? (
            <div className="space-y-3 bg-amber-50 border border-amber-100 rounded-xl p-3">
              <div className="space-y-1.5">
                <span className="rdo-label">🔧 Motivo de Manutenção</span>
                {editando ? (
                  <Input
                    value={veiculo.motivo_manutencao || ""}
                    onChange={e => setVeiculo((v: any) => ({ ...v, motivo_manutencao: e.target.value }))}
                    placeholder="Ex: Troca de óleo, reparo elétrico..."
                    className="h-10 rounded-xl"
                  />
                ) : (
                  <p className="text-sm font-medium text-amber-800">{veiculo.motivo_manutencao || "—"}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <span className="rdo-label">📅 Previsão de Liberação</span>
                {editando ? (
                  <Input
                    type="date"
                    value={veiculo.previsao_liberacao || ""}
                    onChange={e => setVeiculo((v: any) => ({ ...v, previsao_liberacao: e.target.value || null }))}
                    className="h-10 rounded-xl"
                  />
                ) : (
                  <p className="text-sm font-medium text-blue-700">
                    {veiculo.previsao_liberacao ? fmtDate(veiculo.previsao_liberacao) : "—"}
                  </p>
                )}
              </div>
            </div>
          ) : null}

          {/* Equipe / Setor */}
          <div className="space-y-1.5">
            <span className="rdo-label">Equipe / Setor</span>
            {editando ? (
              <Select
                value={veiculo.setor || "__sem_equipe"}
                onValueChange={(valor) => setVeiculo((v: any) => ({ ...v, setor: valor === "__sem_equipe" ? null : valor }))}
              >
                <SelectTrigger className="h-10 rounded-xl">
                  <SelectValue placeholder={carregandoEquipes ? "Carregando equipes..." : "Selecione a equipe"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__sem_equipe">Sem equipe</SelectItem>
                  {opcoesEquipe.map((nomeEquipe) => (
                    <SelectItem key={nomeEquipe} value={nomeEquipe}>
                      {nomeEquipe}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className="text-sm font-medium">{veiculo.setor || "—"}</p>
            )}
          </div>

          {/* Valor mensal (só para terceiros) */}
          {(isTerceiro || editando) && (
            <div className="space-y-1.5">
              <span className="rdo-label">💰 Valor Mensal (locação)</span>
              {editando ? (
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">R$</span>
                  <Input
                    type="number"
                    value={veiculo.valor_mensal || ""}
                    onChange={e => setVeiculo((v: any) => ({ ...v, valor_mensal: e.target.value ? Number(e.target.value) : null }))}
                    placeholder="0,00"
                    className="h-10 rounded-xl pl-9"
                  />
                </div>
              ) : (
                <p className="text-sm font-medium text-orange-600 font-bold">
                  {veiculo.valor_mensal > 0 ? `${formatBRL(veiculo.valor_mensal)}/mês` : "—"}
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── CONDUTOR (somente leitura, vindo dos Diários) ── */}
        <div className="rdo-card space-y-3">
          <h3 className="font-display font-bold text-sm flex items-center gap-2">
            <User className="w-4 h-4 text-primary" /> Condutor
          </h3>
          <div className="bg-primary/5 rounded-xl p-3 space-y-1">
            <p className="text-xs text-muted-foreground">Condutor atual (automático)</p>
            <p className="font-display font-bold text-base">{condutorAtualInfo?.nome || "Sem condutor"}</p>
            <p className="text-[11px] text-muted-foreground">
              {condutorAtualInfo?.origem === "diario"
                ? `Fonte: último Diário de Equipamento${condutorAtualInfo?.data ? ` em ${fmtDate(condutorAtualInfo.data)}` : ""}`
                : condutorAtualInfo?.origem === "cadastro"
                  ? "Fonte: cadastro legado (sem diário recente com operador informado)"
                  : "Sem diário recente com operador identificado"}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <p className="text-xs text-muted-foreground flex items-center gap-2">
              <IdCard className="w-3.5 h-3.5" /> CNH anexada na ficha do funcionário
            </p>

            {cnhPrincipal ? (
              <>
                <div className="text-sm">
                  <p className="font-semibold">{cnhPrincipal.employeeName}</p>
                  <p className="text-xs text-muted-foreground">
                    {cnhPrincipal.employeeRole || "Função não informada"}
                    {cnhPrincipal.employeeMatricula ? ` • Mat. ${cnhPrincipal.employeeMatricula}` : ""}
                  </p>
                </div>

                <p className={`text-xs ${cnhValidadeLabel(cnhPrincipal.validade).classe}`}>
                  {cnhValidadeLabel(cnhPrincipal.validade).texto}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {cnhPrincipal.arquivo_url ? (
                    <StorageLink
                      href={cnhPrincipal.arquivo_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/15"
                    >
                      <ExternalLink className="w-3 h-3" /> Ver CNH
                    </StorageLink>
                  ) : (
                    <span className="text-xs text-muted-foreground">Documento sem link de arquivo.</span>
                  )}

                  {cnhPrincipal.employeeId ? (
                    <button
                      onClick={() => (embedded && onAbrirFuncionario ? onAbrirFuncionario(cnhPrincipal.employeeId) : navigate(`/gestao-pessoas/${cnhPrincipal.employeeId}`))}
                      className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
                    >
                      <User className="w-3 h-3" /> Abrir ficha do funcionário
                    </button>
                  ) : null}

                  {cnhCondutor.length > 1 ? (
                    <span className="text-[11px] text-muted-foreground">
                      +{cnhCondutor.length - 1} anexo(s) de CNH para este funcionário
                    </span>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="text-xs text-orange-700">
                Sem CNH anexada para o condutor atual na ficha do funcionário.
              </p>
            )}
          </div>
        </div>

        {/* ── DOCUMENTOS ── */}
        <div className="rdo-card space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" /> Documentos ({documentos.length})
            </h3>
            <button onClick={() => navigate("/gestao-frotas/documentos?origem=gestao-frotas")} className="text-xs text-primary underline">Ver todos</button>
          </div>
          {documentos.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">Nenhum documento cadastrado para este veículo.</p>
          ) : (
            documentos.map((d, i) => {
              const dias = d.data_vencimento ? Math.ceil((new Date(`${d.data_vencimento}T12:00:00`).getTime() - hoje.getTime()) / 86400000) : 999;
              return (
                <div key={i} className={`flex items-center justify-between p-2 rounded-xl border text-xs ${dias <= 0 ? "bg-red-50 border-red-200" : dias <= 30 ? "bg-orange-50 border-orange-200" : "bg-green-50 border-green-200"}`}>
                  <span className="font-semibold">{d.tipo_documento}</span>
                  <span className={dias <= 0 ? "text-red-600 font-bold" : dias <= 30 ? "text-orange-600 font-semibold" : "text-green-600"}>
                    {d.data_vencimento ? (dias <= 0 ? "⛔ VENCIDO" : fmtDate(d.data_vencimento)) : "Sem vencimento"}
                  </span>
                </div>
              );
            })
          )}
        </div>

      </div>
    </div>
  );
}
