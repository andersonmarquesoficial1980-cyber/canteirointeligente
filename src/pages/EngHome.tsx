import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { ClipboardCheck, ClipboardList, AlertTriangle, CheckCircle2, Clock, ChevronRight, HardHat, ArrowLeft, History, FlaskConical } from "lucide-react";
import ProgramacoesDoDia from "@/components/ProgramacoesDoDia";
import IntegracaoObrasCard from "@/components/IntegracaoObrasCard";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useDesktopWorkspace } from "@/hooks/useDesktopWorkspace";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";
import { loadEngineeringQueue, restrictEngineeringQueue, ENGINEERING_QUEUE_ERROR } from "@/lib/engineeringQueue";

interface RdoPendente {
  id: string;
  data: string;
  obra_nome: string;
  preenchido_por: string;
  status_validacao: string;
  engenheiro_responsavel?: string | null;
  engenheiro_responsavel_user_id?: string | null;
  ogs_number?: string;
}

interface MinhaOgs {
  id: string;
  ogs_number: string;
  client_name: string;
}

function DesktopEngHeader({ goBack }: { goBack: () => void }) {
  const { trail, goTo } = useNavigationTrail({ label: "WF Engenharia" });
  return <header className="bg-header-gradient text-primary-foreground">
    <div className="flex items-center gap-4 px-8 py-5">
      <button type="button" aria-label="Voltar" onClick={goBack} className="flex h-12 w-12 items-center justify-center rounded-lg hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><ArrowLeft className="h-5 w-5" /></button>
      <div><h1 className="text-2xl font-semibold">WF Engenharia</h1><p className="text-sm text-primary-foreground/90">Validação e lançamento técnico</p></div>
    </div>
    <div className="px-8 pb-3"><NavigationTrail trail={trail} onSelect={goTo} /></div>
  </header>;
}

export default function EngHome() {
  const isDesktop = useDesktopWorkspace();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const origem = searchParams.get("origem") || "";
  const goBack = useSmartBack(origem === "gestao-frotas" ? "/gestao-frotas" : "/");
  const origemQuery = origem ? `?origem=${encodeURIComponent(origem)}` : "";
  const [rdosPendentes, setRdosPendentes] = useState<RdoPendente[]>([]);
  const [minhasOgs, setMinhasOgs] = useState<MinhaOgs[]>([]);
  const [loading, setLoading] = useState(true);
  const [erroFila, setErroFila] = useState("");
  const [canViewValidacoes, setCanViewValidacoes] = useState(false);

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sessão não identificada");

      const [{ data: prof, error: erroPerfil }, { data: perms, error: erroPermissoes }] = await Promise.all([
        (supabase as any)
          .from("profiles")
          .select("company_id, nome_completo, perfil, role")
          .eq("user_id", user.id)
          .maybeSingle(),
        (supabase as any)
          .from("user_permissions")
          .select("is_admin")
          .eq("user_id", user.id)
          .maybeSingle(),
      ]);

      if (!prof?.company_id) { setLoading(false); return; }

      const perfilNorm = String(prof?.perfil || "").trim().toLowerCase();
      const roleNorm = String(prof?.role || "").trim().toLowerCase();
      const isAdmin =
        roleNorm === "admin" ||
        roleNorm === "superadmin" ||
        roleNorm === "super_admin" ||
        perfilNorm === "administrador" ||
        perfilNorm === "gerente" ||
        !!perms?.is_admin;

      const pendentes = await loadEngineeringQueue(supabase, prof.company_id);
      const visiveis = restrictEngineeringQueue(pendentes, {
        userId: user.id, name: String(prof.nome_completo || ""), isAdmin,
      });
      setRdosPendentes(visiveis as RdoPendente[]);
      setCanViewValidacoes(isAdmin || visiveis.length > 0);

      // Buscar OGSs vinculadas (via engenheiro_ogs, se houver)
      const { data: vinculos } = await (supabase as any)
        .from("engenheiro_ogs")
        .select("ogs_id, ogs_reference(id, ogs_number, client_name)")
        .eq("engenheiro_id", user.id)
        .eq("ativo", true);

      const ogs: MinhaOgs[] = (vinculos || []).map((v: any) => ({
        id: v.ogs_reference?.id,
        ogs_number: v.ogs_reference?.ogs_number,
        client_name: v.ogs_reference?.client_name,
      })).filter((o: MinhaOgs) => o.id);

      setMinhasOgs(ogs);
      setLoading(false);
    };
    load().catch(() => {
      setRdosPendentes([]);
      setErroFila(ENGINEERING_QUEUE_ERROR);
      setCanViewValidacoes(true);
    }).finally(() => setLoading(false));
  }, []);

  const statusBadge = (status: string) => {
    if (status === "aguardando_validacao") return (
      <span className="flex items-center gap-1 text-xs font-semibold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
        <Clock className="w-3 h-3" /> Aguardando
      </span>
    );
    if (status === "validado") return (
      <span className="flex items-center gap-1 text-xs font-semibold text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
        <CheckCircle2 className="w-3 h-3" /> Validado
      </span>
    );
    if (status === "rejeitado") return (
      <span className="flex items-center gap-1 text-xs font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded-full">
        <AlertTriangle className="w-3 h-3" /> Rejeitado
      </span>
    );
    return null;
  };

  return (
    <>
      {isDesktop && <DesktopEngHeader goBack={goBack} />}
      <main data-testid="engenharia-conteudo" className={isDesktop ? "max-w-6xl mx-auto px-8 py-8 space-y-6 pb-24" : "max-w-lg mx-auto px-4 py-6 space-y-6 pb-24"}>

        {/* Programações do dia */}
        <ProgramacoesDoDia />
        {/* Header mobile */}
        {!isDesktop && <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-2 rounded-lg hover:bg-muted">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <HardHat className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-foreground">RDO Engenharia</h1>
            <p className="text-xs text-muted-foreground">Validação e lançamento técnico</p>
          </div>
        </div>}

        <div data-testid="engenharia-paineis" className={isDesktop ? "grid grid-cols-1 lg:grid-cols-2 gap-6 items-start" : "space-y-6"}>
          <div className={isDesktop ? "space-y-4" : "space-y-6"}>
        {/* Ações rápidas */}
        <div className={`grid gap-3 ${canViewValidacoes ? "grid-cols-2" : "grid-cols-1"}`}>
          <button
            onClick={() => navigate(`/engenharia/rdo-tecnico${origemQuery}`)}
            className="flex flex-col items-start gap-2 p-4 rounded-2xl bg-primary text-white shadow-sm active:scale-95 transition-transform"
          >
            <ClipboardList className="w-5 h-5" />
            <span className="text-sm font-semibold">Novo RDO Técnico</span>
            <span className="text-xs opacity-80">Lançar produção do dia</span>
          </button>
          {canViewValidacoes && (
            <button
              onClick={() => navigate(`/engenharia/validacoes${origemQuery}`)}
              className="flex flex-col items-start gap-2 p-4 rounded-2xl bg-white border border-border shadow-sm active:scale-95 transition-transform relative"
            >
              <ClipboardCheck className="w-5 h-5 text-primary" />
              <span className="text-sm font-semibold text-foreground">Validar RDOs</span>
              <span className="text-xs text-muted-foreground">Aprovar ou rejeitar</span>
              {rdosPendentes.length > 0 && (
                <span className="absolute top-3 right-3 min-w-5 h-5 px-1 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center">
                  {rdosPendentes.length}
                </span>
              )}
            </button>
          )}
        </div>

        {/* RDO de Ensaios de CP (Qualidade) */}
        <button
          onClick={() => navigate(`/engenharia/ensaios-cp/historico${origemQuery}`)}
          className="w-full flex items-center gap-3 p-4 rounded-2xl bg-white border border-border shadow-sm active:scale-95 transition-transform"
        >
          <FlaskConical className="w-5 h-5 text-primary" />
          <div className="text-left">
            <span className="text-sm font-semibold text-foreground">RDO de Ensaios de CP</span>
            <p className="text-xs text-muted-foreground">Qualidade: extrações, mancha de areia e pêndulo</p>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground ml-auto" />
        </button>

        {/* Histórico RDO Técnico */}
        <button
          onClick={() => navigate(`/engenharia/rdo-tecnico/historico${origemQuery}`)}
          className="w-full flex items-center gap-3 p-4 rounded-2xl bg-white border border-border shadow-sm active:scale-95 transition-transform"
        >
          <History className="w-5 h-5 text-primary" />
          <div className="text-left">
            <span className="text-sm font-semibold text-foreground">Histórico RDO Técnico</span>
            <p className="text-xs text-muted-foreground">Visualizar, exportar PDF e Excel</p>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground ml-auto" />
        </button>
          </div>
          <div className={isDesktop ? "space-y-5" : "space-y-6"}>

        {erroFila && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{erroFila}</p>}

        {/* RDOs pendentes de validação */}
        {rdosPendentes.length > 0 && (
          <div>
            <h2 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-500" />
              Aguardando sua validação ({rdosPendentes.length})
            </h2>
            <p className="mb-2 text-xs text-muted-foreground">Fila acumulada desde 17/07/2026 até hoje, conforme seu acesso. Exibindo {Math.min(20, rdosPendentes.length)} de {rdosPendentes.length} pendências.</p>
            {rdosPendentes.length > 20 && <button onClick={() => navigate(`/engenharia/validacoes${origemQuery}`)} className="mb-3 text-sm font-semibold text-primary underline">Ver todas as pendências</button>}
            <div className="space-y-2">
              {rdosPendentes.slice(0, 20).map(rdo => (
                <button
                  key={rdo.id}
                  onClick={() => navigate(`/engenharia/validar/${rdo.id}${origemQuery}`)}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-white border border-amber-200 shadow-sm active:scale-95 transition-transform text-left"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-foreground">{rdo.obra_nome}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(rdo.data + "T12:00:00").toLocaleDateString("pt-BR")} · {rdo.preenchido_por || "Apontador"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {statusBadge(rdo.status_validacao)}
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Minhas obras */}
        <div>
          <h2 className="text-sm font-semibold text-foreground mb-3">Minhas Obras</h2>
          {loading ? (
            <p className="text-sm text-muted-foreground">Carregando...</p>
          ) : minhasOgs.length === 0 ? (
            <div className="p-4 rounded-xl bg-muted text-sm text-muted-foreground text-center">
              Nenhuma obra vinculada. Peça ao administrador para configurar suas OGSs.
            </div>
          ) : (
            <div className="space-y-2">
              {minhasOgs.map(ogs => (
                <div key={ogs.id} className="flex items-center justify-between p-3 rounded-xl bg-white border border-border shadow-sm">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{ogs.ogs_number}</p>
                    <p className="text-xs text-muted-foreground">{ogs.client_name}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                </div>
              ))}
            </div>
          )}
        </div>
        <IntegracaoObrasCard />
          </div>
        </div>
      </main>
    </>
  );
}
