import { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowLeft, BarChart3, ChevronRight, ChevronLeft, Search, Tractor, ClipboardList, Fuel, Wrench, Truck, ClipboardCheck, MapPin, Users, Receipt, Building2, Route, ListChecks, ScanSearch, LayoutDashboard, Monitor, FileSpreadsheet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useEquipamentoTipos } from "@/hooks/useEquipamentoTipos";
import AdvancedReports from "@/components/dashboard/AdvancedReports";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import { toLocalISODate } from "@/lib/date-local";
import { useDesktopWorkspace } from "@/hooks/useDesktopWorkspace";

const TIPOS_RELATORIO = [
  { id: "equipamento", label: "Equipamentos", icon: Tractor, desc: "Diário, consumo, manutenção, produção" },
  { id: "rdo", label: "Diários de Obra (RDO)", icon: ClipboardList, desc: "Produção, efetivo, equipamentos na obra" },
  { id: "manutencao", label: "Manutenção", icon: Wrench, desc: "Ordens de serviço e peças trocadas" },
  { id: "transportes", label: "Transportes (Carreta)", icon: Truck, desc: "Relatório de transporte de equipamentos" },
  { id: "carreteiros", label: "Carreteiros (Fechamento)", icon: ClipboardList, desc: "Fechamento mensal de viagens por placa" },
  { id: "combustivel", label: "Combustível", icon: Fuel, desc: "Resumo, consumo por equipamento, lançamentos, extrato do comboio e valores pendentes" },
  { id: "checklist", label: "Checklist Pré-Operação", icon: ClipboardCheck, desc: "Histórico de checklists enviados pelos operadores" },
  { id: "funcionario", label: "Localização de Funcionário", icon: MapPin, desc: "Onde esteve em determinado período (via RDO)" },
  { id: "mdo_periodo", label: "MDO por Período", icon: Users, desc: "Cruza RDO x Gestão de Pessoas com presença e divergências" },
  { id: "funcionarios_personalizado", label: "Funcionários Personalizado", icon: Users, desc: "Monte lista manual de colaboradores com campos configuráveis" },
  { id: "pendencias_pessoal", label: "Pendências de Pessoal", icon: Users, desc: "Demitir, classificar, alocar… marcações do Quadro de Equipes por tipo, para enviar ao RH" },
  { id: "equipamentos_personalizado", label: "Equipamentos Personalizado", icon: Tractor, desc: "Monte lista manual de equipamentos com campos configuráveis" },
  { id: "equipamentos_rdo", label: "Localização de Equipamentos (RDO)", icon: MapPin, desc: "Onde a frota estava por período (via RDO)" },
  { id: "notas_fiscais", label: "Notas Fiscais de Massa", icon: Receipt, desc: "Todas as NFs por OGS e período" },
  { id: "notas_fiscais_concreto", label: "Notas Fiscais de Concreto", icon: Receipt, desc: "NFs de concreto lançadas no RDO de Infra" },
  { id: "producao_infra", label: "Produção de Infra (RDO)", icon: Building2, desc: "Produção de infraestrutura por período, OGS e apontador" },
  { id: "producao_pavimentacao", label: "Produção de Pavimentação (RDO)", icon: Route, desc: "Produção de pavimentação por período, OGS e apontador" },
  { id: "controle_lancamentos", label: "Controle de Lançamentos", icon: ListChecks, desc: "Visão gerencial dos diários por usuário e por equipamento" },
  { id: "controle_rdo", label: "Controle de RDO", icon: ListChecks, desc: "Quais equipamentos e funcionários cadastrados não aparecem nos RDOs, dia a dia" },
  { id: "divergencias_rdo_diarios", label: "Divergências RDO × Diários", icon: ScanSearch, desc: "Conferir equipamentos e operadores por data ou período" },
  { id: "rdo_tecnico_dashboard", label: "Dashboard RDO Técnico — Obra", icon: LayoutDashboard, desc: "O que aconteceu na obra: dias trabalhados, produção, motivos de não produção, clima, usina" },
  { id: "rdo_tecnico_controle", label: "Controle de Preenchimento RDO Técnico", icon: ListChecks, desc: "Quem lançou ou não o RDO e fila de validações dos apontadores" },
  { id: "central_operacoes", label: "Central de Operações", icon: LayoutDashboard, desc: "Equipamentos, pessoas e obras em tempo real: quem está sem diário/RDO, onde e em qual status (modo TV)" },
  { id: "dashboards_obras", label: "Dashboards Obras", icon: Monitor, desc: "Hub único com todos os dashboards operacionais de Obras" },
];

function fmtDate(d: string) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function normTxt(v: string) {
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

export default function RelatoriosHome() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isDesktop = useDesktopWorkspace();
  const reportSearch = searchParams.get("buscar") || "";
  const setReportSearch = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set("buscar", value); else next.delete("buscar");
    setSearchParams(next, { replace: true });
  };
  const origem = searchParams.get("origem") || "";
  const goBack = useSmartBack(origem === "gestao-frotas" ? "/gestao-frotas" : "/");
  const origemQuery = origem ? `&origem=${encodeURIComponent(origem)}` : "";
  const origemQueryPrefix = origem ? `?origem=${encodeURIComponent(origem)}` : "";
  const returnToParams = new URLSearchParams(location.search);
  returnToParams.delete("returnTo");
  returnToParams.set("restore", "1");
  const returnTo = encodeURIComponent(`${location.pathname}?${returnToParams.toString()}`);
  const returnToQuery = `&returnTo=${returnTo}`;
  const withReturnTo = (path: string) => `${path}${path.includes("?") ? "&" : "?"}returnTo=${returnTo}`;
  const { categorias } = useEquipamentoTipos();
  const { trail, goTo } = useNavigationTrail({ label: "WF Relatórios", resetToHome: true });

  // ── Persistência de filtros ─────────────────────────────────────────────
  const RKEY = "relatoriosHome_filtros";
  const shouldRestoreFromQuery = searchParams.get("restore") === "1";
  function salvar(patch: Record<string, string>) {
    try {
      const cur = JSON.parse(sessionStorage.getItem(RKEY) || "{}");
      sessionStorage.setItem(RKEY, JSON.stringify({ ...cur, ...patch }));
    } catch {}
  }
  function restaurar(): Record<string, string> {
    try { return JSON.parse(sessionStorage.getItem(RKEY) || "{}"); } catch { return {}; }
  }
  const saved = shouldRestoreFromQuery ? restaurar() : {};

  // Entrada "nova" em WF Relatórios deve abrir no passo inicial (evita voltar preso em filtro antigo).
  // Só restaura estado quando a URL chega com restore=1 (retorno contextual de uma tela filha).
  useEffect(() => {
    if (!shouldRestoreFromQuery) {
      try {
        sessionStorage.removeItem(RKEY);
      } catch {}
    }
  }, [shouldRestoreFromQuery]);

  // Cascata de seleção — restaura do sessionStorage ao montar
  const [step, setStep] = useState<"tipo" | "subtipo" | "frota_ogs" | "periodo">(
    (saved.step as any) || "tipo"
  );
  const [tipoRel, setTipoRel] = useState(saved.tipoRel || "");
  const [tipoEquip, setTipoEquip] = useState(saved.tipoEquip || "");
  const [frotaSelecionada, setFrotaSelecionada] = useState(
    saved.frotaSelecionada || (saved.tipoRel !== "rdo" ? (saved.frotaOgs || "") : "")
  );
  const [ogsSelecionada, setOgsSelecionada] = useState(
    saved.ogsSelecionada || (saved.tipoRel === "rdo" ? (saved.frotaOgs || "") : "")
  );
  const [tipoPeriodo, setTipoPeriodo] = useState<"dia" | "periodo">(
    (saved.tipoPeriodo as any) || "dia"
  );
  const [dataDia, setDataDia] = useState(saved.dataDia || toLocalISODate());
  const [dataIni, setDataIni] = useState(saved.dataIni || "");
  const [dataFim, setDataFim] = useState(saved.dataFim || "");
  const alvoSelecionado = tipoRel === "rdo" ? ogsSelecionada : frotaSelecionada;

  // Dados dinâmicos
  const [tiposEquip, setTiposEquip] = useState<string[]>([]);
  const [frotasPorTipo, setFrotasPorTipo] = useState<Record<string, string[]>>({});
  const [equipamentosBase, setEquipamentosBase] = useState<Array<{ frota: string; tipo: string }>>([]);
  const [ogsList, setOgsList] = useState<{ ogs: string; cliente: string }[]>([]);

  const [relatoriosPermitidos, setRelatoriosPermitidos] = useState<string[] | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    // Carregar permissões de relatórios do usuário
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { data: perms } = await supabase
        .from("user_permissions")
        .select("is_admin, relatorios_permitidos")
        .eq("user_id", user.id)
        .maybeSingle();
      if (perms) {
        setIsAdmin(!!perms.is_admin);
        setRelatoriosPermitidos(perms.is_admin ? null : ((perms as any).relatorios_permitidos || null));
      }
    });
  }, []);

  useEffect(() => {
    // Carregar base de frotas/tipos da tabela equipamentos
    ;(supabase as any).from("equipamentos")
      .select("frota,tipo")
      .order("tipo,frota")
      .then(({ data }) => {
        if (!data) return;
        setEquipamentosBase(
          (data as any[])
            .filter((d) => d?.frota && d?.tipo)
            .map((d) => ({ frota: String(d.frota), tipo: String(d.tipo) })),
        );
      });

    // Carregar OGS
    supabase.from("ogs_reference")
      .select("ogs_number,client_name")
      .order("ogs_number")
      .then(({ data }) => {
        if (!data) return;
        const seen = new Set<string>();
        const list: { ogs: string; cliente: string }[] = [];
        data.forEach(d => {
          if (d.ogs_number && !seen.has(d.ogs_number)) {
            seen.add(d.ogs_number);
            list.push({ ogs: d.ogs_number, cliente: d.client_name || "" });
          }
        });
        setOgsList(list);
      });
  }, []);

  // Padroniza tipos/subtipos exibidos com base em equipamento_tipos (Painel de Controle)
  useEffect(() => {
    if (!categorias.length || !equipamentosBase.length) {
      setTiposEquip([]);
      setFrotasPorTipo({});
      return;
    }

    const bySubtype: Record<string, Set<string>> = {};

    categorias.forEach((cat) => {
      cat.tipos.forEach((t) => {
        const frotasSet = new Set(
          equipamentosBase
            .filter((eq) => normTxt(eq.tipo) === normTxt(t.tipoValor) || normTxt(eq.tipo) === normTxt(t.label))
            .map((eq) => eq.frota)
            .filter(Boolean),
        );

        if (frotasSet.size > 0) {
          bySubtype[t.label] = frotasSet;
        }
      });
    });

    const tipos = Object.keys(bySubtype).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const frotas: Record<string, string[]> = {};
    tipos.forEach((t) => {
      frotas[t] = Array.from(bySubtype[t]).sort((a, b) => a.localeCompare(b, "pt-BR"));
    });

    setTiposEquip(tipos);
    setFrotasPorTipo(frotas);
  }, [categorias, equipamentosBase]);

  useEffect(() => {
    if (tipoRel !== "equipamento") return;
    if (!tipoEquip) return;
    if (tiposEquip.includes(tipoEquip)) return;

    setTipoEquip("");
    if (step === "frota_ogs") {
      setStep("subtipo");
      salvar({ step: "subtipo", tipoEquip: "" });
    }
  }, [tipoRel, tipoEquip, tiposEquip, step]);

  function irParaRelatorio() {
    const ini = tipoPeriodo === "dia" ? dataDia : dataIni;
    const fim = tipoPeriodo === "dia" ? dataDia : dataFim;
    const alvo = alvoSelecionado?.trim();
    if (!alvo) return;

    // Persistência por tipo sem contaminar OGS x Frota
    salvar({ step: "periodo", tipoRel, tipoEquip, frotaSelecionada, ogsSelecionada, tipoPeriodo, dataDia, dataIni, dataFim });

    if (tipoRel === "equipamento") {
      navigate(`/relatorio-equipamento/${encodeURIComponent(alvo)}?ini=${ini}&fim=${fim}${origemQuery}${returnToQuery}`);
    } else if (tipoRel === "transportes") {
      navigate(`/relatorios/transportes?frota=${encodeURIComponent(alvo)}&ini=${ini}&fim=${fim}${origemQuery}${returnToQuery}`);
    } else if (tipoRel === "rdo") {
      navigate(`/relatorios/rdo/${alvo}?ini=${ini}&fim=${fim}${origemQuery}${returnToQuery}`);
    } else if (tipoRel === "abastecimento") {
      navigate(`/relatorios/abastecimento/${alvo}?ini=${ini}&fim=${fim}${origemQuery}${returnToQuery}`);
    } else if (tipoRel === "manutencao") {
      navigate(`/relatorios/manutencao/${alvo}?ini=${ini}&fim=${fim}${origemQuery}${returnToQuery}`);
    }
  }

  function voltar() {
    if (step === "periodo") {
      const novoStep = tipoRel !== "equipamento" ? "subtipo" : "frota_ogs";
      setStep(novoStep);
      salvar({ step: novoStep });
    } else if (step === "frota_ogs") {
      setStep("subtipo");
      salvar({ step: "subtipo" });
    } else if (step === "subtipo") {
      setStep("tipo");
      salvar({ step: "tipo" });
    }
  }

  // Wrappers que salvam automaticamente ao mudar estado
  function selecionarTipo(tipo: string) {
    setTipoRel(tipo);
    setTipoEquip("");
    setFrotaSelecionada("");
    setOgsSelecionada("");
    setStep("subtipo");
    salvar({
      tipoRel: tipo,
      tipoEquip: "",
      step: "subtipo",
      frotaSelecionada: "",
      ogsSelecionada: "",
    });
  }
  function selecionarTipoEquip(tipo: string) {
    setTipoEquip(tipo);
    setStep("frota_ogs");
    salvar({ tipoEquip: tipo, step: "frota_ogs" });
  }
  function selecionarFrotaOgs(valor: string) {
    const limpo = valor.trim();
    if (tipoRel === "rdo") {
      setOgsSelecionada(limpo);
      salvar({ ogsSelecionada: limpo, step: "periodo" });
    } else {
      setFrotaSelecionada(limpo);
      salvar({ frotaSelecionada: limpo, step: "periodo" });
    }
    setStep("periodo");
  }

  const frotas = tipoEquip ? (frotasPorTipo[tipoEquip] || []) : [];

  const frotasCarretas = useMemo(() => {
    const carretasCategoria = categorias.find((c) => c.key === "CARRETAS");
    if (!carretasCategoria) return [] as string[];

    const setFrotas = new Set<string>();
    carretasCategoria.tipos.forEach((t) => {
      (frotasPorTipo[t.label] || []).forEach((f) => setFrotas.add(f));
    });

    return Array.from(setFrotas).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [categorias, frotasPorTipo]);

  const visibleReports = TIPOS_RELATORIO.filter(t => isAdmin || !relatoriosPermitidos || relatoriosPermitidos.includes(t.id) || (t.id === "combustivel" && relatoriosPermitidos.includes("abastecimento")) || (t.id === "rdo_tecnico_controle" && relatoriosPermitidos.includes("rdo_tecnico_dashboard")))
    .filter(t => !isDesktop || normTxt(`${t.label} ${t.desc}`).includes(normTxt(reportSearch)));

  const page = (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 lg:px-8 lg:py-5 bg-header-gradient">
        <button
          onClick={step === "tipo" ? goBack : voltar}
          aria-label="Voltar"
          className="text-primary-foreground hover:bg-white/15 min-h-12 min-w-12 flex items-center justify-center p-2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <h1 className="block font-display font-semibold text-base lg:text-2xl text-primary-foreground">{isDesktop ? "Central de relatórios" : "WF Relatórios"}</h1>
          <span className="block text-sm text-primary-foreground/90">
            {step === "tipo" && "Selecione o tipo"}
            {step === "subtipo" && (tipoRel === "equipamento" ? "Tipo de Equipamento" : "Selecione a OGS")}
            {step === "frota_ogs" && (tipoRel === "equipamento" ? `${tipoEquip} — Selecione a frota` : "Selecione a OGS")}
            {step === "periodo" && `${alvoSelecionado} — Selecione o período`}
          </span>
        </div>
      </header>

      <div className="px-4 lg:px-8 pb-3 bg-header-gradient">
        <NavigationTrail trail={trail} onSelect={goTo} />
      </div>

      {/* Indicador de progresso */}
      <div className="flex px-4 pt-3 gap-1.5 lg:hidden">
        {["tipo", "subtipo", "frota_ogs", "periodo"].map((s, i) => (
          <div key={s} className={`h-1 flex-1 rounded-full transition-colors ${
            ["tipo", "subtipo", "frota_ogs", "periodo"].indexOf(step) >= i ? "bg-primary" : "bg-border"
          }`} />
        ))}
      </div>

      {isDesktop && step !== "tipo" && <ol aria-label="Etapas do relatório" className="flex gap-6 px-8 pt-6 text-sm text-muted-foreground">
        {[{id:"tipo",label:"Relatório"},{id:"subtipo",label:tipoRel === "equipamento" ? "Tipo de equipamento" : "OGS ou frota"},...(tipoRel === "equipamento" ? [{id:"frota_ogs",label:"Frota"}] : []),{id:"periodo",label:"Período"}].map((item,index)=><li key={item.id} aria-current={step===item.id ? "step" : undefined} className={step===item.id ? "font-semibold text-primary" : ""}>{index+1}. {item.label}</li>)}
      </ol>}
      <div className={`mx-auto px-4 py-4 space-y-2 lg:px-8 lg:py-8 ${isDesktop && step === "tipo" ? "max-w-[1680px]" : "max-w-2xl lg:max-w-4xl"}`}>

        {/* Busca avançada contextual */}
        {step === "subtipo" && tipoRel === "rdo" && (
          <button
            onClick={() => navigate(withReturnTo(`/relatorios/busca-rdo${origemQueryPrefix}`))}
            className="w-full flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 hover:bg-primary/10 transition-colors text-left"
          >
            <Search className="w-4 h-4 text-primary shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-bold text-primary">Busca Avançada de RDOs</p>
              <p className="text-xs text-muted-foreground">Filtrar por OGS, data, encarregado ou apontador</p>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
          </button>
        )}
        {step === "subtipo" && tipoRel === "equipamento" && (
          <>
            <button
              onClick={() => navigate(withReturnTo(`/equipamentos/exportar-protheus${origemQueryPrefix}`))}
              className="w-full flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 hover:bg-blue-100 transition-colors text-left"
            >
              <FileSpreadsheet className="w-6 h-6 text-primary shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-sm font-bold text-blue-700">Exportar para Protheus</p>
                <p className="text-xs text-muted-foreground">Exportação de diários para o ERP</p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
            </button>
            <button
              onClick={() => navigate(withReturnTo(`/relatorios/busca-equipamentos${origemQueryPrefix}`))}
              className="w-full flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 hover:bg-primary/10 transition-colors text-left"
            >
              <Search className="w-4 h-4 text-primary shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-bold text-primary">Busca Avançada de Equipamentos</p>
                <p className="text-xs text-muted-foreground">Filtrar por frota, tipo, OGS ou operador</p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
            </button>
          </>
        )}

                {/* PASSO 1: Tipo de Relatório */}
        {step === "tipo" && (
          <>
            {isDesktop ? <div className="mb-6 space-y-5">
              <div><h2 className="text-xl font-semibold">Encontre o relatório que precisa</h2><p className="mt-2 text-sm text-muted-foreground">Consulte a operação por obra, equipamento ou equipe. Os filtros e períodos continuam disponíveis em cada relatório.</p></div>
              <div className="flex gap-4 items-center"><label className="relative flex-1 max-w-xl"><span className="sr-only">Buscar relatório</span><Search aria-hidden="true" className="absolute left-4 top-3.5 h-5 w-5 text-muted-foreground" /><input type="search" value={reportSearch} onChange={e=>setReportSearch(e.target.value)} placeholder="Ex.: pavimentação, diesel, funcionários…" className="w-full h-12 pl-12 pr-4 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" /></label>{reportSearch && <button type="button" onClick={()=>setReportSearch("")} className="min-h-11 px-3 text-sm text-primary rounded-md hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">Limpar busca</button>}<span role="status" className="text-sm text-muted-foreground">{visibleReports.length} relatórios</span></div>
            </div> : <p className="text-sm font-semibold text-muted-foreground px-1 mb-3">Que tipo de relatório você precisa?</p>}
            <div className={isDesktop ? "grid grid-cols-2 xl:grid-cols-3 gap-4" : "space-y-2"} data-report-grid>
            {visibleReports.map(t => (
              <button
                key={t.id}
                onClick={() => {
                  if (t.id === "carreteiros") { navigate(withReturnTo(`/relatorios/carreteiros${origemQueryPrefix}`)); return; }
                  if (t.id === "combustivel") { navigate(withReturnTo(`/relatorios/combustivel${origemQueryPrefix}`)); return; }
                  if (t.id === "checklist") { navigate(withReturnTo(`/relatorios/checklist${origemQueryPrefix}`)); return; }
                  if (t.id === "funcionario") { navigate(withReturnTo(`/relatorios/funcionario${origemQueryPrefix}`)); return; }
                  if (t.id === "mdo_periodo") { navigate(withReturnTo(`/relatorios/mdo-periodo${origemQueryPrefix}`)); return; }
                  if (t.id === "funcionarios_personalizado") { navigate(withReturnTo(`/relatorios/funcionarios-personalizado${origemQueryPrefix}`)); return; }
                  if (t.id === "pendencias_pessoal") { navigate(withReturnTo(`/relatorios/pendencias-pessoal${origemQueryPrefix}`)); return; }
                  if (t.id === "equipamentos_personalizado") { navigate(withReturnTo(`/relatorios/equipamentos-personalizado${origemQueryPrefix}`)); return; }
                  if (t.id === "equipamentos_rdo") { navigate(withReturnTo(`/relatorios/equipamentos-rdo${origemQueryPrefix}`)); return; }
                  if (t.id === "notas_fiscais") { navigate(withReturnTo(`/relatorios/notas-fiscais${origemQueryPrefix}`)); return; }
                  if (t.id === "notas_fiscais_concreto") { navigate(withReturnTo(`/relatorios/notas-fiscais-concreto${origemQueryPrefix}`)); return; }
                  if (t.id === "producao_infra") { navigate(withReturnTo(`/relatorios/producao-infra${origemQueryPrefix}`)); return; }
                  if (t.id === "producao_pavimentacao") { navigate(withReturnTo(`/relatorios/producao-pavimentacao${origemQueryPrefix}`)); return; }
                  if (t.id === "controle_lancamentos") { navigate(withReturnTo(`/relatorios/controle-lancamentos${origemQueryPrefix}`)); return; }
                  if (t.id === "controle_rdo") { navigate(withReturnTo(`/relatorios/controle-rdo${origemQueryPrefix}`)); return; }
                  if (t.id === "divergencias_rdo_diarios") { navigate(withReturnTo(`/relatorios/divergencias-rdo-diarios${origemQueryPrefix}`)); return; }
                  if (t.id === "rdo_tecnico_controle") { navigate(withReturnTo(`/relatorios/rdo-tecnico-controle${origemQueryPrefix}`)); return; }
                  if (t.id === "rdo_tecnico_dashboard") { navigate(withReturnTo(`/relatorios/rdo-tecnico-dashboard${origemQueryPrefix}`)); return; }
                  if (t.id === "central_operacoes") { navigate(withReturnTo(`/relatorios/central-operacoes${origemQueryPrefix}`)); return; }
                  if (t.id === "dashboards_obras") { navigate(withReturnTo(`/relatorios/dashboards-obras${origemQueryPrefix}`)); return; }
                  if (t.id === "abastecimento") {
                    const hoje = toLocalISODate();
                    const now = new Date();
                    const ini = toLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1));
                    navigate(withReturnTo(`/relatorios/abastecimento/TODAS?ini=${ini}&fim=${hoje}${origemQuery}`));
                    return;
                  }
                  selecionarTipo(t.id);
                }}
                className="w-full text-left rdo-card hover:border-primary/50 transition-colors flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="w-12 h-12 rounded-lg bg-accent text-primary flex items-center justify-center shrink-0">
                  <t.icon className="w-6 h-6" aria-hidden="true" />
                </span>
                <div className="flex-1">
                  <p className="font-display font-semibold text-base">{t.label}</p>
                  <p className="text-sm text-muted-foreground mt-1">{t.desc}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
              </button>
            ))}
            </div>
            {isDesktop && !visibleReports.length && <p className="p-6 rounded-lg border border-border bg-card text-muted-foreground">Nenhum relatório encontrado para esta busca.</p>}
          </>
        )}

        {/* PASSO 2: Subtipo (tipo de equipamento ou OGS) */}
        {step === "subtipo" && tipoRel === "equipamento" && (
          <>
            <p className="text-sm font-semibold text-muted-foreground px-1 mb-3">Qual tipo de equipamento?</p>
            {tiposEquip.map(t => (
              <button
                key={t}
                onClick={() => { selecionarTipoEquip(t); }}
                className="w-full text-left rdo-card hover:border-primary/50 transition-colors flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <BarChart3 className="w-5 h-5 text-primary" />
                </div>
                <div className="flex-1">
                  <p className="font-display font-bold text-sm">{t}</p>
                  <p className="text-xs text-muted-foreground">{(frotasPorTipo[t] || []).length} frota{(frotasPorTipo[t] || []).length !== 1 ? "s" : ""}: {(frotasPorTipo[t] || []).join(", ")}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
              </button>
            ))}
          </>
        )}

        {step === "subtipo" && tipoRel === "transportes" && (
          <>
            <p className="text-sm font-semibold text-muted-foreground px-1 mb-3">Selecione a Carreta (ou todas)</p>
            <button
              onClick={() => { selecionarFrotaOgs("TODAS"); }}
              className="w-full text-left rdo-card hover:border-primary/50 transition-colors flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Truck className="w-6 h-6 text-primary shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p className="font-display font-bold text-sm">Todas as Carretas</p>
                <p className="text-xs text-muted-foreground">Ver transportes de todas as carretas no período</p>
              </div>
            </button>
            {frotasCarretas.map((f: string) => (
              <button key={f} onClick={() => { selecionarFrotaOgs(f); }}
                className="w-full text-left rdo-card hover:border-primary/50 transition-colors flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Truck className="w-6 h-6 text-primary shrink-0" aria-hidden="true" />
                <div className="flex-1">
                  <p className="font-display font-bold text-sm">{f}</p>
                </div>
              </button>
            ))}
            <AdvancedReports />
          </>
        )}

        {step === "subtipo" && tipoRel !== "equipamento" && tipoRel !== "transportes" && (
          <>
            <p className="text-sm font-semibold text-muted-foreground px-1 mb-3">
              {tipoRel === "rdo" ? "Digite o número da OGS" : "Selecione a Frota"}
            </p>
            {tipoRel === "rdo" ? (
              <div className="space-y-3">
                <div className="rdo-card space-y-2">
                  <label className="text-xs text-muted-foreground font-medium">Número da OGS</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={ogsSelecionada}
                    onChange={e => setOgsSelecionada(e.target.value.replace(/\D/g, ""))}
                    placeholder="Ex: 2532"
                    className="w-full h-12 px-3 rounded-xl border border-border bg-secondary text-base font-semibold focus:outline-none focus:ring-2 focus:ring-primary"
                    autoFocus
                  />
                  {/* Sugestões filtradas */}
                  {ogsSelecionada.length >= 2 && (
                    <div className="space-y-1 max-h-48 overflow-y-auto">
                      {ogsList
                        .filter(o => o.ogs.includes(ogsSelecionada) || o.cliente.toLowerCase().includes(ogsSelecionada.toLowerCase()))
                        .map(o => (
                          <button key={o.ogs} onClick={() => { selecionarFrotaOgs(o.ogs); }}
                            className="w-full text-left px-3 py-2 rounded-lg hover:bg-primary/10 transition-colors flex items-center justify-between">
                            <div>
                              <span className="text-sm font-bold">OGS {o.ogs}</span>
                              <span className="text-xs text-muted-foreground ml-2">{o.cliente}</span>
                            </div>
                            <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
                          </button>
                        ))}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => { if (ogsSelecionada.trim()) selecionarFrotaOgs(ogsSelecionada.trim()); }}
                  disabled={!ogsSelecionada.trim()}
                  className="w-full h-12 rounded-xl bg-primary text-white font-bold text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Continuar →
                </button>
              </div>
            ) : (
              // Abastecimento / Manutenção — opção TODOS + lista de frotas
              <>
                {/* Opção: Todos os equipamentos — descrição varia conforme tipo */}
                <button
                  onClick={() => { selecionarFrotaOgs("TODAS"); }}
                  className="w-full text-left rdo-card hover:border-primary/50 transition-colors flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring border-primary/30 bg-primary/5"
                >
                  <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center flex-shrink-0 text-lg">
                    {tipoRel === "abastecimento" ? "⛽" : "🔧"}
                  </div>
                  <div className="flex-1">
                    <p className="font-display font-bold text-sm text-primary">Todos os Equipamentos</p>
                    <p className="text-xs text-muted-foreground">
                      {tipoRel === "abastecimento" ? "Ver abastecimentos de toda a frota" : "Ver manutenções de toda a frota"}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
                </button>
                {/* Equipamentos individuais */}
                {Object.values(frotasPorTipo).flat().sort().map(f => (
                  <button
                    key={f}
                    onClick={() => { selecionarFrotaOgs(f); }}
                    className="w-full text-left rdo-card hover:border-primary/50 transition-colors flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <BarChart3 className="w-5 h-5 text-primary" />
                    </div>
                    <p className="font-display font-bold text-sm flex-1">{f}</p>
                    <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
                  </button>
                ))}
              </>
            )}
          </>
        )}

        {/* PASSO 3: Frota */}
        {step === "frota_ogs" && tipoRel === "equipamento" && (
          <>
            <p className="text-sm font-semibold text-muted-foreground px-1 mb-3">Selecione a frota — {tipoEquip}</p>
            {frotas.map(f => (
              <button
                key={f}
                onClick={() => { selecionarFrotaOgs(f); }}
                className="w-full text-left rdo-card hover:border-primary/50 transition-colors flex items-center gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 font-display font-bold text-primary text-sm">
                  {f.slice(0, 2)}
                </div>
                <p className="font-display font-bold text-sm flex-1">{f}</p>
                <ChevronRight className="w-4 h-4 text-muted-foreground/40" />
              </button>
            ))}
          </>
        )}

        {/* PASSO 4: Período */}
        {step === "periodo" && (
          <>
            <p className="text-sm font-semibold text-muted-foreground px-1 mb-3">
              Período do relatório — <strong>{alvoSelecionado}</strong>
            </p>

            <div className="rdo-card space-y-4">
              <div className="flex gap-2">
                <button
                  onClick={() => setTipoPeriodo("dia")}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${tipoPeriodo === "dia" ? "bg-primary text-white border-primary" : "bg-white text-muted-foreground border-border"}`}
                >
                  📅 Dia específico
                </button>
                <button
                  onClick={() => setTipoPeriodo("periodo")}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${tipoPeriodo === "periodo" ? "bg-primary text-white border-primary" : "bg-white text-muted-foreground border-border"}`}
                >
                  📆 Período
                </button>
              </div>

              {tipoPeriodo === "dia" ? (
                <div className="space-y-1.5">
                  <span className="rdo-label">Data</span>
                  <Input type="date" value={dataDia} onChange={e => setDataDia(e.target.value)} className="h-12 rounded-xl text-base" />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <span className="rdo-label">Data Inicial</span>
                    <Input type="date" value={dataIni} onChange={e => setDataIni(e.target.value)} className="h-11 rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <span className="rdo-label">Data Final</span>
                    <Input type="date" value={dataFim} onChange={e => setDataFim(e.target.value)} className="h-11 rounded-xl" />
                  </div>
                </div>
              )}

              <Button
                onClick={irParaRelatorio}
                disabled={tipoPeriodo === "dia" ? !dataDia : (!dataIni || !dataFim)}
                className="w-full h-12 rounded-xl font-display font-bold gap-2"
              >
                <BarChart3 className="w-5 h-5" /> Gerar Relatório
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
  return page;
}
