// CRITICAL CORE: DO NOT ALTER MODULE ARRAY, VERTICAL LAYOUT OR USER CREATION FLOW.
// @UI-LOCK: MANDATORY MODULES AND VERTICAL LAYOUT. DO NOT REMOVE.
import { UsageTracker } from "@/components/UsageTracker";
import { useDashboardsAcesso } from "@/hooks/useDashboardsAcesso";
import React, { useState, useEffect, Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { DesktopRouteFrame } from "@/components/workspace/DesktopRouteFrame";
import { useDesktopWorkspace } from "@/hooks/useDesktopWorkspace";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import OfflineIndicator from "@/components/OfflineIndicator";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { useAuth } from "@/hooks/useAuth";
import { NavMemoryProvider } from "@/hooks/useNavState";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import Home from "./pages/Home";
import Login from "./pages/Login";
import TrocarSenha from "./pages/TrocarSenha";
const Configurar2FA = lazy(() => import("./pages/Configurar2FA"));
import Verificar2FA from "./pages/Verificar2FA";
import UpdatePassword from "./pages/UpdatePassword";
import NotFound from "./pages/NotFound";
const Perfil = lazy(() => import("./pages/Perfil"));
const Index = lazy(() => import("./pages/Index"));
const AbastecimentoHome = lazy(() => import("./pages/AbastecimentoHome"));
const TanqueAbastecimento = lazy(() => import("./pages/TanqueAbastecimento"));
const AfericaoComboio = lazy(() => import("./pages/AfericaoComboio"));
const RefeicoesHome = lazy(() => import("./pages/RefeicoesHome"));
const AdminConfiguracoes = lazy(() => import("./pages/AdminConfiguracoes"));
const AdminLancamentos = lazy(() => import("./pages/AdminLancamentos"));
const BuscaEquipamentos = lazy(() => import("./pages/BuscaEquipamentos"));
const BuscaRdo = lazy(() => import("./pages/BuscaRdo"));
const DemandasHome = lazy(() => import("./pages/DemandasHome"));
const DetalhesDemanda = lazy(() => import("./pages/DetalhesDemanda"));
const Diretorio = lazy(() => import("./pages/Diretorio"));
const DocumentosHome = lazy(() => import("./pages/DocumentosHome"));
const DocumentosIntegracao = lazy(() => import("./pages/DocumentosIntegracao"));
const EquipmentDiaryForm = lazy(() => import("./pages/EquipmentDiaryForm"));
const EquipmentHome = lazy(() => import("./pages/EquipmentHome"));
const EspelhoPonto = lazy(() => import("./pages/EspelhoPonto"));
const PontoSolicitacoes = lazy(() => import("./pages/PontoSolicitacoes"));
const PontoAprovacoes = lazy(() => import("./pages/PontoAprovacoes"));
const BancoHoras = lazy(() => import("./pages/BancoHoras"));
const ExportarProtheus = lazy(() => import("./pages/ExportarProtheus"));
const FichaFuncionario = lazy(() => import("./pages/FichaFuncionario"));
const FilaManutencao = lazy(() => import("./pages/FilaManutencao"));
const FrotaNovo = lazy(() => import("./pages/FrotaNovo"));
const GestaoFrotasDashboardRdo = lazy(() => import("./pages/GestaoFrotasDashboardRdo"));
const GestaoFrotasHome = lazy(() => import("./pages/GestaoFrotasHome"));
const GestaoFrotasRastreamento = lazy(() => import("./pages/GestaoFrotasRastreamento"));
const ChecklistHome = lazy(() => import("./pages/ChecklistHome"));
const ChecklistAreaAbastecimento = lazy(() => import("./pages/ChecklistAreaAbastecimento"));
const GestaoFrotasChecklist = lazy(() => import("./pages/GestaoFrotasChecklist"));
const GestaoFrotasMultas = lazy(() => import("./pages/GestaoFrotasMultas"));
const GestaoFrotasVeiculo = lazy(() => import("./pages/GestaoFrotasVeiculo"));
const EquipamentoProntuario = lazy(() => import("./pages/EquipamentoProntuario"));
const EquipamentoOcorrencias = lazy(() => import("./pages/EquipamentoOcorrencias"));
const ManutencaoFalhas = lazy(() => import("./pages/ManutencaoFalhas"));
const GestaoFrotasProducao = lazy(() => import("./pages/GestaoFrotasProducao"));
const DashboardConfiabilidade = lazy(() => import("./pages/DashboardConfiabilidade"));
const ManutencaoHorarios = lazy(() => import("./pages/ManutencaoHorarios"));
const OcorrenciaDetalhe = lazy(() => import("./pages/OcorrenciaDetalhe"));
const MedicoesOndeEsta = lazy(() => import("./pages/MedicoesOndeEsta"));
const MedicoesTerceiros = lazy(() => import("./pages/MedicoesTerceiros"));
const GestaoPessoasDashboard = lazy(() => import("./pages/GestaoPessoasDashboard"));
const GestaoPessoasEquipe = lazy(() => import("./pages/GestaoPessoasEquipe"));
const GestaoPessoasCandidatos = lazy(() => import("./pages/GestaoPessoasCandidatos"));
const GestaoPessoasGerenciamentoPonto = lazy(() => import("./pages/GestaoPessoasGerenciamentoPonto"));
const GestaoPessoasPontoPdf = lazy(() => import("./pages/GestaoPessoasPontoPdf"));
const GestaoPessoasGerenciamentoVT = lazy(() => import("./pages/GestaoPessoasGerenciamentoVT"));
const GestaoPessoasPendencias = lazy(() => import("./pages/GestaoPessoasPendencias"));
const FichaCandidato = lazy(() => import("./pages/FichaCandidato"));
const ProgramacaoFerias = lazy(() => import("./pages/ProgramacaoFerias"));
const WhatsAppInbox = lazy(() => import("./pages/WhatsAppInbox"));
const SSTHome = lazy(() => import("./pages/SSTHome"));
const SSTInspecoes = lazy(() => import("./pages/SSTInspecoes"));
const SSTForm = lazy(() => import("./pages/SSTForm"));
const SSTIntegracaoHome = lazy(() => import("./pages/SSTIntegracaoHome"));
const SSTFuncionariosDocs = lazy(() => import("./pages/SSTFuncionariosDocs"));
const SSTObrasIntegracao = lazy(() => import("./pages/SSTObrasIntegracao"));
const SSTObrasVisualizacao = lazy(() => import("./pages/SSTObrasVisualizacao"));
const CarreteirosQRScan = lazy(() => import("./pages/CarreteirosQRScan"));
const CarreteirosQRPrint = lazy(() => import("./pages/CarreteirosQRPrint"));
const ManutencaoDocumentos = lazy(() => import("./pages/ManutencaoDocumentos"));
const ManutencaoHome = lazy(() => import("./pages/ManutencaoHome"));
const ManutencaoOS = lazy(() => import("./pages/ManutencaoOS"));
const MeusLancamentos = lazy(() => import("./pages/MeusLancamentos"));
const MinhasDemandas = lazy(() => import("./pages/MinhasDemandas"));
const OperadoresHabilitados = lazy(() => import("./pages/OperadoresHabilitados"));
const ProgramadorHome = lazy(() => import("./pages/ProgramadorHome"));
const ProgramacaoNoturna = lazy(() => import("./pages/ProgramacaoNoturna"));
const ProgramadorPendencias = lazy(() => import("./pages/ProgramadorPendencias"));
const RelatorioProgramacoes = lazy(() => import("./pages/RelatorioProgramacoes"));
const TransporteEquipamentos = lazy(() => import("./pages/TransporteEquipamentos"));
const RdoForm = lazy(() => import("./pages/RdoForm"));
const RegistrarPonto = lazy(() => import("./pages/RegistrarPonto"));
const RelatorioAbastecimento = lazy(() => import("./pages/RelatorioAbastecimento"));
const RelatorioEquipamento = lazy(() => import("./pages/RelatorioEquipamento"));
const RelatorioManutencao = lazy(() => import("./pages/RelatorioManutencao"));
const RelatorioRdo = lazy(() => import("./pages/RelatorioRdo"));
const RelatorioTransportes = lazy(() => import("./pages/RelatorioTransportes"));
const RelatoriosHome = lazy(() => import("./pages/RelatoriosHome"));
const SuperAdmin = lazy(() => import("./pages/SuperAdmin"));
const SuprimentosHome = lazy(() => import("./pages/SuprimentosHome"));
const MedicoesHome = lazy(() => import("./pages/MedicoesHome"));
const AdminRolesPage = lazy(() => import("./pages/AdminRolesPage"));
const RelatorioCarreteiros = lazy(() => import("./pages/RelatorioCarreteiros"));
const RelatorioFuncionario = lazy(() => import("./pages/RelatorioFuncionario"));
const RelatorioMdoPeriodo = lazy(() => import("./pages/RelatorioMdoPeriodo"));
const RelatorioPendenciasPessoal = lazy(() => import("./pages/RelatorioPendenciasPessoal"));
const RelatorioFuncionariosPersonalizado = lazy(() => import("./pages/RelatorioFuncionariosPersonalizado"));
const RelatorioEquipamentosPersonalizado = lazy(() => import("./pages/RelatorioEquipamentosPersonalizado"));
const RelatorioEquipamentosRdo = lazy(() => import("./pages/RelatorioEquipamentosRdo"));
const RelatorioNotasFiscais = lazy(() => import("./pages/RelatorioNotasFiscais"));
const RelatorioNotasFiscaisConcreto = lazy(() => import("./pages/RelatorioNotasFiscaisConcreto"));
const RelatorioProducaoInfra = lazy(() => import("./pages/RelatorioProducaoInfra"));
const RelatorioProducaoPavimentacao = lazy(() => import("./pages/RelatorioProducaoPavimentacao"));
const RelatorioProducaoFresagem = lazy(() => import("./pages/RelatorioProducaoFresagem"));
const RelatorioChecklist = lazy(() => import("./pages/RelatorioChecklist"));
const RelatorioCombustivel = lazy(() => import("./pages/RelatorioCombustivel"));
const RelatorioControleLancamentos = lazy(() => import("./pages/RelatorioControleLancamentos"));
const RelatorioDivergenciasRdoDiarios = lazy(() => import("./pages/RelatorioDivergenciasRdoDiarios"));
const RelatorioControleRdo = lazy(() => import("./pages/RelatorioControleRdo"));
const RelatorioRdoTecnicoDashboard = lazy(() => import("./pages/RelatorioRdoTecnicoDashboard"));
const TrajetoVT = lazy(() => import("./pages/TrajetoVT"));
const TruckerHome = lazy(() => import("./pages/TruckerHome"));
const ValeTransporte = lazy(() => import("./pages/ValeTransporte"));
const VisualizarLancamento = lazy(() => import("./pages/VisualizarLancamento"));
const VisualizarRdo = lazy(() => import("./pages/VisualizarRdo"));
const EngHome = lazy(() => import("./pages/EngHome"));
const EncHome = lazy(() => import("./pages/EncHome"));
const EncValidarRdo = lazy(() => import("./pages/EncValidarRdo"));
const DesbloqueioLogin = lazy(() => import("./pages/DesbloqueioLogin"));
const EncEquipamentos = lazy(() => import("./pages/EncEquipamentos"));
const EngValidarRdo = lazy(() => import("./pages/EngValidarRdo"));
const EngValidacoes = lazy(() => import("./pages/EngValidacoes"));
const EncValidacoes = lazy(() => import("./pages/EncValidacoes"));
const EngRdoTecnico = lazy(() => import("./pages/EngRdoTecnico"));
const EngRdoTecnicoHistorico = lazy(() => import("./pages/EngRdoTecnicoHistorico"));
const EngRdoTecnicoDetalhe = lazy(() => import("./pages/EngRdoTecnicoDetalhe"));
const EngRdoTecnicoEditar = lazy(() => import("./pages/EngRdoTecnicoEditar"));
const EngRdoEnsaiosCP = lazy(() => import("./pages/EngRdoEnsaiosCP"));
const EngRdoEnsaiosCPHistorico = lazy(() => import("./pages/EngRdoEnsaiosCPHistorico"));
const DashboardsHome = lazy(() => import("./pages/DashboardsHome"));
const DashboardCombustivel = lazy(() => import("./pages/DashboardCombustivel"));
const DashboardChecklists = lazy(() => import("./pages/DashboardChecklists"));
const DashboardFresagem = lazy(() => import("./pages/DashboardFresagem"));
const DashboardObras = lazy(() => import("./pages/DashboardObras"));
const CentralOperacoes = lazy(() => import("./pages/CentralOperacoes"));
const DashboardManutencao = lazy(() => import("./pages/DashboardManutencao"));
const DashboardFrota = lazy(() => import("./pages/DashboardFrotaAbas"));
const DashboardPessoas = lazy(() => import("./pages/DashboardPessoasAbas"));
const DashboardConferenciaPonto = lazy(() => import("./pages/DashboardConferenciaPonto"));
const OrcamentosHome = lazy(() => import("./pages/OrcamentosHome"));
const PlanejamentoHome = lazy(() => import("./pages/PlanejamentoHome"));

const queryClient = new QueryClient();

// Redirect correto que preserva o parâmetro :fleet
function RedirectEquipamento() {
  const { fleet } = useParams<{ fleet: string }>();
  const [searchParams] = useSearchParams();
  const ini = searchParams.get("ini");
  const fim = searchParams.get("fim");
  const mes = searchParams.get("mes");
  const ano = searchParams.get("ano");
  const returnTo = searchParams.get("returnTo");
  let to = `/relatorios/equipamento/${encodeURIComponent(fleet || "")}`;
  const params = new URLSearchParams();
  if (ini) params.set("ini", ini);
  if (fim) params.set("fim", fim);
  if (mes) params.set("mes", mes);
  if (ano) params.set("ano", ano);
  if (returnTo) params.set("returnTo", returnTo);
  if (params.toString()) to += `?${params.toString()}`;
  return <Navigate to={to} replace />;
}

// Gestão de Pessoas agora abre direto na conferência de ponto por PDF
function RedirectGestaoPessoasHome() {
  const location = useLocation();
  const to = `/gestao-pessoas/ponto-pdf${location.search || ""}`;
  return <Navigate to={to} replace />;
}

// Compat legado: antigo /rh/banco-horas -> novo /rh/conferencia-ponto-pdf
function RedirectRhBancoHorasLegacy() {
  const location = useLocation();
  const to = `/rh/conferencia-ponto-pdf${location.search || ""}`;
  return <Navigate to={to} replace />;
}

// Compat legado: redireciona preservando ?query (período, filtros, returnTo)
function RedirectPreservandoQuery({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search || ""}${location.hash || ""}`} replace />;
}
const DASHBOARDS_LEGADO = new Set(["obras", "manutencao", "confiabilidade", "frota"]);
function RedirectDashboardLegado() {
  const location = useLocation();
  const slug = location.pathname.split("/").filter(Boolean).pop() || "";
  const to = DASHBOARDS_LEGADO.has(slug) ? `/dashboards/${slug}` : "/dashboards";
  return <Navigate to={`${to}${location.search || ""}${location.hash || ""}`} replace />;
}

// Mapa module_id → chave em user_permissions
const MODULE_PERM_MAP: Record<string, string> = {
  obras: "modulo_obras",
  equipamentos: "modulo_equipamentos",
  rh: "modulo_rh",
  carreteiros: "modulo_carreteiros",
  programador: "modulo_programador",
  demandas: "modulo_demandas",
  manutencao: "modulo_manutencao",
  abastecimento: "modulo_abastecimento",
  documentos: "modulo_documentos",
  relatorios: "modulo_relatorios",
  dashboards: "modulo_dashboard",
  "gestao-frotas": "modulo_gestao_frotas",
  "gestao-pessoas": "modulo_gestao_pessoas",
  "medicoes": "modulo_medicoes",
  "suprimentos": "modulo_suprimentos",
  "sst": "modulo_sst",
  "engenharia": "modulo_engenharia",
  "encarregado": "modulo_encarregado",
  "orcamentos": "modulo_orcamentos",
  "planejamento": "modulo_planejamento",
  "refeicoes": "modulo_refeicoes",
  "checklist": "modulo_checklist",
};

function RequireModule({ moduleId, children }: { moduleId: string; children: JSX.Element }) {
  const { hasModule, loading: loadingModules, isSuperAdmin } = useCompanyModules();
  const { permissions, loading: loadingPerms } = usePermissions();

  if (loadingModules || loadingPerms) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  // Super-admin vê tudo
  if (isSuperAdmin) return children;

  // 1. Empresa precisa ter o módulo contratado
  if (!hasModule(moduleId)) return <Navigate to="/" replace />;

  // 2. Admin da empresa vê todos os módulos da empresa
  if (permissions?.is_admin && moduleId !== "refeicoes") return children;

  // 3. Usuário comum: verificar permissão individual
  const permKey = MODULE_PERM_MAP[moduleId];
  // WF Checklist: libera também para quem tem WF Equipamentos (operadores de diário)
  const checklistViaEquip = moduleId === "checklist" && !!(permissions as any)?.modulo_equipamentos;
  if (permKey && permissions && !checklistViaEquip && !(permissions as any)[permKey]) {
    return <Navigate to="/" replace />;
  }

  return children;
}

// WF Dashboards: além do módulo, valida o dashboard específico liberado ao usuário (dashboards_permitidos)
function RequireDashboard({ id, children }: { id: string; children: JSX.Element }) {
  const { loading, pode } = useDashboardsAcesso();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }
  if (!pode(id)) return <Navigate to="/dashboards" replace />;
  return children;
}

function RequireAuth({ children }: { children: JSX.Element }) {
  const { session, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }
  if (!session) return <Navigate to="/" replace />;
  return children;
}

function RequireAdminOrSuperAdmin({ children }: { children: JSX.Element }) {
  const { isAdmin, loading: loadingAdmin } = useIsAdmin();
  const { isSuperAdmin, loading: loadingModules } = useCompanyModules();
  const { permissions, loading: loadingPerms } = usePermissions();

  if (loadingAdmin || loadingModules || loadingPerms) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  // Permite acesso a: admin de role, superadmin, ou usuário com is_admin nas permissões individuais
  const hasAdminAccess = isAdmin || isSuperAdmin || permissions?.is_admin === true;
  if (!hasAdminAccess) {
    return <Navigate to="/" replace />;
  }

  return children;
}

function MobileLegacyLayout({ children }: { children: JSX.Element }) {
  const desktop = useDesktopWorkspace();
  return desktop ? children : <AppLayout>{children}</AppLayout>;
}

function AppRoutes() {
  const { session, loading, signOut } = useAuth();
  const [blocked, setBlocked] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [needs2FA, setNeeds2FA] = useState(false);
  const [mustSetup2FA, setMustSetup2FA] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(false);
  // Evita desmontar o app quando o token está sendo revalidado em background
  const [wasAuthenticated, setWasAuthenticated] = useState(false);
  const location = useLocation();

  useEffect(() => {
    if (session) setWasAuthenticated(true);
  }, [session]);

  // Check if user is active after session loads, and listen to MFA changes
  useEffect(() => {
    if (!session?.user?.id) { setBlocked(false); setMustChangePassword(false); setNeeds2FA(false); return; }
    
    const check = async () => {
      setCheckingAccess(true);
      try {
        const { data } = await supabase
          .from("profiles")
          .select("status, senha_temporaria")
          .eq("user_id", session.user.id)
          .maybeSingle();
        if (data && data.status === "inativo") {
          setBlocked(true);
          setMustChangePassword(false);
          signOut();
        } else {
          setBlocked(false);
          setMustChangePassword(Boolean((data as any)?.senha_temporaria));
          
          try {
            const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (aal?.currentLevel === "aal1" && aal?.nextLevel === "aal2") {
              // Tem 2FA configurado mas não validou ainda
              setNeeds2FA(true);
              setMustSetup2FA(false);
            } else if (aal?.currentLevel === "aal1" && aal?.nextLevel === "aal1") {
              // 2FA opcional — não obriga nenhum perfil
              setNeeds2FA(false);
              setMustSetup2FA(false);
            } else {
              setNeeds2FA(false);
              setMustSetup2FA(false);
            }
          } catch { setNeeds2FA(false); setMustSetup2FA(false); }
        }
      } catch {}
      setCheckingAccess(false);
    };
    
    check();

    // Fica escutando mudanças na sessão (como quando o 2FA é validado e o token é atualizado)
    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'MFA_CHALLENGE_VERIFIED') {
        check();
      }
    });

    return () => {
      authListener?.subscription.unsubscribe();
    };
  }, [session?.user?.id]);

  // Só mostra loading no primeiro carregamento — não quando revalidando token em background
  if ((loading || checkingAccess) && !wasAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (blocked) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background p-6 text-center gap-4">
        <p className="text-lg font-bold text-destructive">Acesso bloqueado</p>
        <p className="text-sm text-muted-foreground">Sua conta foi desativada. Procure o Administrador.</p>
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/update-password" element={<UpdatePassword />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }

  if (mustChangePassword && location.pathname !== "/trocar-senha") {
    return <Navigate to="/trocar-senha" replace />;
  }

  if (mustSetup2FA && location.pathname !== "/configurar-2fa") {
    return <Navigate to="/configurar-2fa?obrigatorio=1" replace />;
  }

  if (needs2FA && location.pathname !== "/verificar-2fa") {
    return <Navigate to="/verificar-2fa" replace />;
  }

  return (
    <ErrorBoundary fallbackMessage="Erro ao carregar a página. Tente recarregar.">
      <DesktopRouteFrame>
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-background"><p className="text-muted-foreground">Carregando...</p></div>}>
      <Routes>
        <Route path="/trocar-senha" element={<TrocarSenha />} />
        <Route path="/desbloqueio" element={<DesbloqueioLogin />} />
        <Route path="/verificar-2fa" element={<Verificar2FA />} />
        <Route path="/configurar-2fa" element={<Configurar2FA />} />

        {/* Hub — no sidebar/layout */}
        <Route path="/" element={<Home />} />
        <Route path="/perfil" element={<Perfil />} />

        {/* Obras module */}
        <Route path="/obras" element={<RequireModule moduleId="obras"><Index /></RequireModule>} />
        <Route path="/obras/rdo" element={<RequireModule moduleId="obras"><RdoForm /></RequireModule>} />

        {/* Equipamentos module */}
        <Route path="/equipamentos" element={<RequireModule moduleId="equipamentos"><EquipmentHome /></RequireModule>} />
        <Route path="/equipamentos/frota" element={<RequireModule moduleId="equipamentos"><MobileLegacyLayout><FrotaNovo /></MobileLegacyLayout></RequireModule>} />
        <Route path="/equipamentos/diario" element={<RequireModule moduleId="equipamentos"><EquipmentDiaryForm /></RequireModule>} />
        <Route path="/meus-lancamentos" element={<MeusLancamentos />} />
        <Route path="/visualizar-lancamento/:id" element={<VisualizarLancamento />} />
        <Route path="/visualizar-rdo/:id" element={<VisualizarRdo />} />
        <Route path="/engenharia" element={<EngHome />} />
        <Route path="/encarregado" element={<EncHome />} />
        <Route path="/encarregado/validacoes" element={<EncValidacoes />} />
        <Route path="/encarregado/validar/:id" element={<EncValidarRdo />} />
        <Route path="/encarregado/equipamentos" element={<EncEquipamentos />} />
        <Route path="/engenharia/validacoes" element={<EngValidacoes />} />
        <Route path="/engenharia/validar/:id" element={<EngValidarRdo />} />
        <Route path="/engenharia/ensaios-cp/historico" element={<EngRdoEnsaiosCPHistorico />} />
        <Route path="/engenharia/ensaios-cp/:id" element={<EngRdoEnsaiosCP />} />
        <Route path="/engenharia/ensaios-cp" element={<EngRdoEnsaiosCP />} />
        <Route path="/engenharia/rdo-tecnico/historico" element={<EngRdoTecnicoHistorico />} />
        <Route path="/engenharia/rdo-tecnico/editar/:id" element={<EngRdoTecnicoEditar />} />
        <Route path="/engenharia/rdo-tecnico/:id" element={<EngRdoTecnicoDetalhe />} />
        <Route path="/engenharia/rdo-tecnico" element={<EngRdoTecnico />} />
        <Route path="/equipamentos/exportar-protheus" element={<RequireModule moduleId="equipamentos"><ExportarProtheus /></RequireModule>} />
        <Route path="/manutencao" element={<RequireModule moduleId="manutencao"><ManutencaoHome /></RequireModule>} />
        <Route path="/manutencao/os/:id" element={<RequireModule moduleId="manutencao"><ManutencaoOS /></RequireModule>} />
        <Route path="/manutencao/documentos" element={<RequireModule moduleId="manutencao"><ManutencaoDocumentos /></RequireModule>} />
        <Route path="/abastecimento" element={<RequireModule moduleId="abastecimento"><AbastecimentoHome /></RequireModule>} />
        <Route path="/abastecimento/tanque" element={<RequireModule moduleId="abastecimento"><TanqueAbastecimento /></RequireModule>} />
        <Route path="/abastecimento/afericao-comboio" element={<RequireModule moduleId="abastecimento"><AfericaoComboio /></RequireModule>} />
        <Route path="/orcamentos" element={<RequireModule moduleId="orcamentos"><OrcamentosHome /></RequireModule>} />
        <Route path="/planejamento" element={<RequireModule moduleId="planejamento"><PlanejamentoHome /></RequireModule>} />
        <Route path="/refeicoes" element={<RequireModule moduleId="refeicoes"><RefeicoesHome /></RequireModule>} />
        <Route path="/relatorios" element={<RequireModule moduleId="relatorios"><RelatoriosHome /></RequireModule>} />
        <Route path="/relatorios/rdo/:ogs" element={<RequireModule moduleId="relatorios"><RelatorioRdo /></RequireModule>} />
        <Route path="/relatorios/abastecimento/:fleet" element={<RequireModule moduleId="relatorios"><RelatorioAbastecimento /></RequireModule>} />
        <Route path="/relatorios/manutencao/:fleet" element={<RequireModule moduleId="relatorios"><RelatorioManutencao /></RequireModule>} />
        <Route path="/relatorios/transportes" element={<RequireModule moduleId="relatorios"><RelatorioTransportes /></RequireModule>} />
        <Route path="/relatorios/busca-rdo" element={<RequireModule moduleId="relatorios"><BuscaRdo /></RequireModule>} />
        <Route path="/relatorios/busca-equipamentos" element={<RequireModule moduleId="relatorios"><BuscaEquipamentos /></RequireModule>} />
        {/* Rota correta usada pelo RelatoriosHome */}
        <Route path="/relatorio-equipamento/:fleet" element={<RedirectEquipamento />} />
        {/* Alias para compatibilidade */}
        <Route path="/relatorios/equipamento/:fleet" element={<RelatorioEquipamento />} />
        <Route path="/dashboard" element={<Navigate to="/dashboards" replace />} />
        {/* WF Dashboards — rotas canônicas. Ver /dashboards/* */}
        <Route path="/dashboards" element={<RequireModule moduleId="dashboards"><DashboardsHome /></RequireModule>} />
        <Route path="/dashboards/obras" element={<RequireModule moduleId="dashboards"><RequireDashboard id="obras"><DashboardObras /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/manutencao" element={<RequireModule moduleId="dashboards"><RequireDashboard id="manutencao"><DashboardManutencao /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/confiabilidade" element={<RequireModule moduleId="dashboards"><RequireDashboard id="manutencao"><DashboardConfiabilidade /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/pessoas" element={<RequireModule moduleId="dashboards"><RequireDashboard id="pessoas"><DashboardPessoas /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/conferencia-ponto" element={<RequireModule moduleId="dashboards"><RequireDashboard id="conferencia_ponto"><DashboardConferenciaPonto /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/frota" element={<RequireModule moduleId="dashboards"><RequireDashboard id="frota"><DashboardFrota /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/rdo-tecnico" element={<RequireModule moduleId="dashboards"><RequireDashboard id="rdo-tecnico"><RelatorioRdoTecnicoDashboard /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/rdo-tecnico-controle" element={<RequireModule moduleId="dashboards"><RequireDashboard id="rdo-tecnico-controle"><RelatorioRdoTecnicoDashboard modo="controle" /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/central-operacoes" element={<RequireModule moduleId="dashboards"><RequireDashboard id="central-operacoes"><CentralOperacoes /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/gestao-frotas" element={<Navigate to="/dashboards/frota?aba=reuniao" replace />} />
        <Route path="/dashboards/checklists" element={<RequireModule moduleId="dashboards"><RequireDashboard id="checklists"><DashboardChecklists /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/combustivel" element={<RequireModule moduleId="dashboards"><RequireDashboard id="combustivel"><DashboardCombustivel /></RequireDashboard></RequireModule>} />
        <Route path="/dashboards/fresagem" element={<RequireModule moduleId="dashboards"><RequireDashboard id="fresagem"><DashboardFresagem /></RequireDashboard></RequireModule>} />

        {/* Legacy — links/favoritos antigos redirecionam para WF Dashboards (sem telas duplicadas) */}
        <Route path="/relatorios/dashboards-obras" element={<RedirectPreservandoQuery to="/dashboards" />} />
        <Route path="/relatorios/dashboards-obras/:slug" element={<RedirectDashboardLegado />} />
        <Route path="/relatorios/central-operacoes" element={<RedirectPreservandoQuery to="/dashboards/central-operacoes" />} />
        <Route path="/relatorios/rdo-tecnico-dashboard" element={<RedirectPreservandoQuery to="/dashboards/rdo-tecnico" />} />
        <Route path="/relatorios/rdo-tecnico-controle" element={<RedirectPreservandoQuery to="/dashboards/rdo-tecnico-controle" />} />
        <Route path="/gestao-frotas/dashboard" element={<Navigate to="/dashboards/frota?aba=reuniao" replace />} />
        <Route path="/gestao-frotas/dashboard-rdo" element={<RequireModule moduleId="gestao-frotas"><GestaoFrotasDashboardRdo /></RequireModule>} />
        <Route path="/wf-dashboards" element={<RedirectPreservandoQuery to="/dashboards" />} />
        <Route path="/wf-dashboards/:slug" element={<RedirectDashboardLegado />} />

        {/* Legacy aliases — manter compatibilidade de links antigos */}
        <Route path="/super-admin" element={
          <RequireAdminOrSuperAdmin>
            <SuperAdmin />
          </RequireAdminOrSuperAdmin>
        } />
        <Route path="/gestao-frotas" element={<RequireModule moduleId="gestao-frotas"><GestaoFrotasHome /></RequireModule>} />
        <Route path="/gestao-frotas/veiculo/:id" element={<RequireModule moduleId="gestao-frotas"><GestaoFrotasVeiculo /></RequireModule>} />
        <Route path="/gestao-frotas/producao" element={<RequireModule moduleId="gestao-frotas"><GestaoFrotasProducao /></RequireModule>} />
        <Route path="/gestao-frotas/rastreamento" element={<RequireModule moduleId="gestao-frotas"><GestaoFrotasRastreamento /></RequireModule>} />
        <Route path="/checklist" element={<RequireModule moduleId="checklist"><ChecklistHome /></RequireModule>} />
        <Route path="/checklist/area-abastecimento" element={<RequireModule moduleId="checklist"><ChecklistAreaAbastecimento /></RequireModule>} />
        <Route path="/gestao-frotas/checklist" element={<RequireModule moduleId="gestao-frotas"><GestaoFrotasChecklist /></RequireModule>} />
        <Route path="/gestao-frotas/multas" element={<RequireModule moduleId="gestao-frotas"><GestaoFrotasMultas /></RequireModule>} />
        <Route path="/gestao-frotas/documentos" element={<RequireModule moduleId="gestao-frotas"><ManutencaoDocumentos /></RequireModule>} />
        <Route path="/equipamentos/prontuario/:id" element={<RequireModule moduleId="equipamentos"><EquipamentoProntuario /></RequireModule>} />
        <Route path="/manutencao/ocorrencias" element={<RequireModule moduleId="manutencao"><EquipamentoOcorrencias /></RequireModule>} />
        <Route path="/manutencao/falhas" element={<RequireModule moduleId="manutencao"><ManutencaoFalhas /></RequireModule>} />
        <Route path="/manutencao/horarios" element={<RequireModule moduleId="manutencao"><ManutencaoHorarios /></RequireModule>} />
        <Route path="/manutencao/ocorrencia/:id" element={<RequireModule moduleId="manutencao"><OcorrenciaDetalhe /></RequireModule>} />
        <Route path="/medicoes/onde-esta" element={<RequireModule moduleId="medicoes"><MedicoesOndeEsta /></RequireModule>} />
        <Route path="/medicoes/terceiros" element={<RequireModule moduleId="medicoes"><MedicoesTerceiros /></RequireModule>} />
        <Route path="/gestao-pessoas" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasDashboard /></RequireModule>} />
        <Route path="/gestao-pessoas/ponto-pdf" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasPontoPdf /></RequireModule>} />
        <Route path="/gestao-pessoas/dashboard" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasDashboard /></RequireModule>} />
        <Route path="/gestao-pessoas/gerenciamento-ponto" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasGerenciamentoPonto /></RequireModule>} />
        <Route path="/gestao-pessoas/gerenciamento-vt" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasGerenciamentoVT /></RequireModule>} />
        <Route path="/gestao-pessoas/pendencias" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasPendencias /></RequireModule>} />
        <Route path="/gestao-pessoas/equipe" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasEquipe /></RequireModule>} />
        <Route path="/gestao-pessoas/candidatos" element={<RequireModule moduleId="gestao-pessoas"><GestaoPessoasCandidatos /></RequireModule>} />
        <Route path="/gestao-pessoas/candidatos/novo" element={<RequireModule moduleId="gestao-pessoas"><FichaCandidato /></RequireModule>} />
        <Route path="/gestao-pessoas/candidatos/:id" element={<RequireModule moduleId="gestao-pessoas"><FichaCandidato /></RequireModule>} />
        <Route path="/gestao-pessoas/:id" element={<RequireModule moduleId="gestao-pessoas"><FichaFuncionario /></RequireModule>} />
        <Route path="/gestao-pessoas/ferias" element={<RequireModule moduleId="gestao-pessoas"><ProgramacaoFerias /></RequireModule>} />
        <Route path="/gestao-pessoas/whatsapp" element={<RequireModule moduleId="gestao-pessoas"><WhatsAppInbox /></RequireModule>} />
        <Route path="/sst" element={<RequireModule moduleId="sst"><SSTHome /></RequireModule>} />
        <Route path="/sst/inspecoes" element={<RequireModule moduleId="sst"><SSTInspecoes /></RequireModule>} />
        <Route path="/sst/nova" element={<RequireModule moduleId="sst"><SSTForm /></RequireModule>} />
        <Route path="/sst/:id" element={<RequireModule moduleId="sst"><SSTForm /></RequireModule>} />

        {/* SST — Integração (subpáginas) */}
        <Route path="/sst/integracao" element={<RequireModule moduleId="sst"><SSTIntegracaoHome /></RequireModule>} />
        <Route path="/sst/integracao/documentos-funcionarios" element={<RequireModule moduleId="sst"><SSTFuncionariosDocs /></RequireModule>} />
        <Route path="/sst/integracao/analise-ia" element={<RequireModule moduleId="sst"><DocumentosHome /></RequireModule>} />
        <Route path="/sst/integracao/analise-ia/:id" element={<RequireModule moduleId="sst"><DocumentosIntegracao /></RequireModule>} />
        <Route path="/sst/integracao/obras" element={<RequireModule moduleId="sst"><SSTObrasIntegracao /></RequireModule>} />

        {/* Visualização somente leitura para outros WFs — exige login mas não módulo SST */}
        <Route path="/integracao-obras" element={<RequireAuth><SSTObrasVisualizacao /></RequireAuth>} />

        {/* WF Documentos → redireciona para SST aba integração (sem quebrar links antigos) */}
        <Route path="/documentos" element={<Navigate to="/sst?tab=integracao" replace />} />
        <Route path="/documentos/:id" element={<RequireModule moduleId="sst"><DocumentosIntegracao /></RequireModule>} />

        {/* CRITICAL: DO NOT REMOVE CARRETEIROS OR ADMIN PANEL */}
        {/* Carreteiros module — standalone layout (NUNCA REMOVER) */}
        <Route path="/carreteiros" element={<RequireModule moduleId="carreteiros"><TruckerHome /></RequireModule>} />
        <Route path="/carreteiros/scan/:truckId" element={<CarreteirosQRScan />} />
        <Route path="/carreteiros/qrcodes" element={<RequireModule moduleId="carreteiros"><CarreteirosQRPrint /></RequireModule>} />

        {/* Diretório — busca global */}
        <Route path="/diretorio" element={<MobileLegacyLayout><Diretorio /></MobileLegacyLayout>} />

        {/* WF RH — redirecionado para Gestão de Pessoas */}
        <Route path="/rh" element={<Navigate to="/gestao-pessoas" replace />} />
        <Route path="/rh/trajeto-vt" element={<RequireModule moduleId="gestao-pessoas"><TrajetoVT /></RequireModule>} />
        <Route path="/rh/registrar-ponto" element={<RequireModule moduleId="rh"><RegistrarPonto /></RequireModule>} />
        <Route path="/rh/espelho-ponto" element={<RequireModule moduleId="rh"><EspelhoPonto /></RequireModule>} />
        <Route path="/rh/solicitacoes" element={<RequireModule moduleId="rh"><PontoSolicitacoes /></RequireModule>} />
        <Route path="/rh/aprovacoes" element={<RequireModule moduleId="rh"><PontoAprovacoes /></RequireModule>} />
        <Route path="/rh/conferencia-ponto-pdf" element={<RequireModule moduleId="rh"><BancoHoras /></RequireModule>} />
        <Route path="/rh/banco-horas" element={<RequireModule moduleId="rh"><RedirectRhBancoHorasLegacy /></RequireModule>} />

        {/* Vale Transporte */}
        <Route path="/vale-transporte" element={<RequireModule moduleId="gestao-pessoas"><ValeTransporte /></RequireModule>} />
        <Route path="/calculadora-fretes" element={<Navigate to="/suprimentos" replace />} />

        {/* Admin — Painel de Controle centralizado (standalone, sem AppLayout) (NUNCA REMOVER) */}
        <Route path="/admin/configuracoes" element={
          <RequireAdminOrSuperAdmin>
            <ErrorBoundary fallbackMessage="Erro ao carregar o Painel de Controle.">
              <AdminConfiguracoes />
            </ErrorBoundary>
          </RequireAdminOrSuperAdmin>
        } />
        <Route path="/admin/lancamentos" element={
          <RequireAdminOrSuperAdmin>
            <AdminLancamentos />
          </RequireAdminOrSuperAdmin>
        } />
        <Route
          path="/admin/operadores-habilitados"
          element={
            <RequireAdminOrSuperAdmin>
              <OperadoresHabilitados />
            </RequireAdminOrSuperAdmin>
          }
        />
        <Route path="/admin/roles" element={<RequireAdminOrSuperAdmin><AdminRolesPage /></RequireAdminOrSuperAdmin>} />


        {/* WF Programador */}
        <Route path="/programador" element={<RequireModule moduleId="programador"><ProgramadorHome /></RequireModule>} />
        <Route path="/programador/transportes" element={<RequireModule moduleId="programador"><TransporteEquipamentos /></RequireModule>} />
        <Route path="/programador/pendencias" element={<RequireModule moduleId="programador"><ProgramadorPendencias /></RequireModule>} />
        <Route path="/programador/programacao-noturna" element={<RequireModule moduleId="programador"><ProgramacaoNoturna /></RequireModule>} />
        <Route path="/programador/relatorio-programacoes" element={<RequireModule moduleId="programador"><RelatorioProgramacoes /></RequireModule>} />

        {/* WF Demandas */}
        <Route path="/demandas" element={<RequireModule moduleId="demandas"><DemandasHome /></RequireModule>} />
        <Route path="/demandas/:id" element={<DetalhesDemanda />} />
        <Route path="/minhas-demandas" element={<MinhasDemandas />} />
        <Route path="/manutencao/fila" element={<RequireModule moduleId="manutencao"><FilaManutencao /></RequireModule>} />

        {/* Suprimentos */}
        <Route path="/suprimentos" element={<RequireModule moduleId="suprimentos"><SuprimentosHome /></RequireModule>} />
        <Route path="/medicoes" element={<RequireModule moduleId="medicoes"><MedicoesHome /></RequireModule>} />
        <Route path="/relatorios/carreteiros" element={<RequireModule moduleId="carreteiros"><RelatorioCarreteiros /></RequireModule>} />
        <Route path="/relatorios/funcionario" element={<RequireModule moduleId="relatorios"><RelatorioFuncionario /></RequireModule>} />
        <Route path="/relatorios/mdo-periodo" element={<RequireModule moduleId="relatorios"><RelatorioMdoPeriodo /></RequireModule>} />
        <Route path="/relatorios/pendencias-pessoal" element={<RequireModule moduleId="relatorios"><RelatorioPendenciasPessoal /></RequireModule>} />
        <Route path="/relatorios/funcionarios-personalizado" element={<RequireModule moduleId="relatorios"><RelatorioFuncionariosPersonalizado /></RequireModule>} />
        <Route path="/relatorios/equipamentos-personalizado" element={<RequireModule moduleId="relatorios"><RelatorioEquipamentosPersonalizado /></RequireModule>} />
        <Route path="/relatorios/equipamentos-rdo" element={<RequireModule moduleId="relatorios"><RelatorioEquipamentosRdo /></RequireModule>} />
        <Route path="/relatorios/notas-fiscais" element={<RequireModule moduleId="relatorios"><RelatorioNotasFiscais /></RequireModule>} />
        <Route path="/relatorios/notas-fiscais-concreto" element={<RequireModule moduleId="relatorios"><RelatorioNotasFiscaisConcreto /></RequireModule>} />
        <Route path="/relatorios/producao-infra" element={<RequireModule moduleId="relatorios"><RelatorioProducaoInfra /></RequireModule>} />
        <Route path="/relatorios/producao-pavimentacao" element={<RequireModule moduleId="relatorios"><RelatorioProducaoPavimentacao /></RequireModule>} />
        <Route path="/relatorios/producao-fresagem" element={<RequireModule moduleId="relatorios"><RelatorioProducaoFresagem /></RequireModule>} />
        <Route path="/relatorios/checklist" element={<RequireModule moduleId="relatorios"><RelatorioChecklist /></RequireModule>} />
        <Route path="/relatorios/combustivel" element={<RequireModule moduleId="relatorios"><RelatorioCombustivel /></RequireModule>} />
        <Route path="/relatorios/controle-lancamentos" element={<RequireModule moduleId="relatorios"><RelatorioControleLancamentos /></RequireModule>} />
        <Route path="/relatorios/controle-rdo" element={<Navigate to="/dashboards/central-operacoes?aba=cobertura" replace />} />
        <Route path="/relatorios/divergencias-rdo-diarios" element={<Navigate to="/dashboards/central-operacoes?aba=divergencias" replace />} />

        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </DesktopRouteFrame>
    </ErrorBoundary>
  );
}

const App = () => {
  const { isOnline, pendingCount, syncing, lastSync } = useOfflineSync();

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <ImpersonationBanner />
          <UsageTracker />
          <OfflineIndicator
            isOnline={isOnline}
            pendingCount={pendingCount}
            syncing={syncing}
            lastSync={lastSync}
          />
          <NavMemoryProvider>
            <AppRoutes />
          </NavMemoryProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
