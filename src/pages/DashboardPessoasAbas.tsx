/**
 * Dashboard Gestão de Pessoas (reunião de eficiência de funcionários Fremix). Mesmo molde do dashboard de Frota:
 *  - Quadro de Equipes: o mesmo Quadro Pessoas do Programador (mover muda employees.equipe).
 *  - Reunião de eficiência: KPIs, filtros por função/equipe, status, apresentação.
 *  - Hoje em tempo real: Central de Operações (aba Pessoas).
 */
import { Suspense, useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Columns3, Presentation, Activity } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useUserProfile } from "@/hooks/useUserProfile";
import { loadEquipesOcultas, equipeVisivel } from "@/lib/equipesOcultas";
import QuadroPessoas from "@/components/gestaoPessoas/QuadroPessoas";
import ReuniaoPessoas from "@/components/dashboards/ReuniaoPessoas";

type Aba = "quadro" | "reuniao" | "hoje";
const ABAS: { id: Aba; label: string; icon: any }[] = [
  { id: "quadro", label: "Quadro de Equipes", icon: Columns3 },
  { id: "reuniao", label: "Reunião de eficiência", icon: Presentation },
  { id: "hoje", label: "Hoje em tempo real", icon: Activity },
];

function QuadroAba() {
  const { profile } = useUserProfile();
  const companyId = profile?.company_id || null;
  const [funcionarios, setFuncionarios] = useState<any[]>([]);
  const [catalogo, setCatalogo] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const carregar = useCallback(async () => {
    if (!companyId) return;
    const db = supabase as any;
    const [fu, eqs] = await Promise.all([
      db.from("employees").select("id, name, matricula, role, equipe, status, company_id, centro_custo").eq("company_id", companyId).eq("origem", "PROPRIO").order("name").limit(5000),
      db.from("ci_equipes").select("nome").eq("ativa", true).order("nome"),
    ]);
    const ocultas = await loadEquipesOcultas();
    setFuncionarios(fu.data || []);
    setCatalogo((eqs.data || []).map((e: any) => (e?.nome || "").trim()).filter((n: string) => n && equipeVisivel(n, ocultas)));
    setLoading(false);
  }, [companyId]);
  useEffect(() => { void carregar(); }, [carregar]);

  if (loading) return <div className="p-10 text-center text-sm text-muted-foreground">Carregando quadro…</div>;
  return (
    <QuadroPessoas
      funcionarios={funcionarios}
      catalogo={catalogo}
      onAtualizarEquipe={(id, equipe) => setFuncionarios((prev) => prev.map((f) => (f.id === id ? { ...f, equipe } : f)))}
      onAtualizarStatus={(id, status) => setFuncionarios((prev) => prev.map((f) => (f.id === id ? { ...f, status } : f)))}
    />
  );
}

export default function DashboardPessoasAbas() {
  const goBack = useSmartBack("/dashboards");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const pedida = params.get("aba") as Aba | null;
  const aba: Aba = ABAS.some((a) => a.id === pedida) ? (pedida as Aba) : "quadro";

  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center gap-3 px-4 py-2.5 bg-header-gradient shadow-md">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-1.5 rounded-lg" aria-label="Voltar">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-primary-foreground font-extrabold text-base leading-tight">Gestão de Pessoas</h1>
          <p className="text-primary-foreground/70 text-xs">Quadro de equipes, reunião de eficiência e operação de hoje</p>
        </div>
      </header>
      <nav className="flex border-b border-border bg-white">
        {ABAS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setParams({ aba: id }, { replace: true })}
            aria-current={aba === id ? "page" : undefined}
            className={`flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${aba === id ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"}`}>
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </nav>
      <Suspense fallback={<div className="p-10 text-center text-sm text-muted-foreground">Carregando…</div>}>
        {aba === "quadro" && <QuadroAba />}
        {aba === "reuniao" && <ReuniaoPessoas />}
        {aba === "hoje" && (
          <div className="p-6 space-y-3 max-w-2xl">
            <p className="text-sm text-muted-foreground">O acompanhamento em tempo real de pessoas (quem já registrou RDO/diário/ponto hoje e quem está sem registro há dias) fica na Central de Operações.</p>
            <button type="button" onClick={() => navigate("/dashboards/central-operacoes")} className="rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-muted">
              Abrir Central de Operações (aba Pessoas) →
            </button>
          </div>
        )}
      </Suspense>
    </div>
  );
}
