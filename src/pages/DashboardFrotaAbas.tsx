/**
 * Dashboard único de Frota & Equipamentos (reunião de eficiência).
 * Cada aba mantém a tela inteira que já existia; nada de consulta ou layout foi fundido.
 *  - Quadro de Equipes: o mesmo Kanban do Programador e da Gestão de Frotas (mover muda equipamentos.setor).
 *  - Reunião: status, terceiros/valores, filtros, apresentação, CSV, pauta e e-mail.
 *  - Hoje: diários em tempo real, operador, abastecimento.
 */
import { Suspense, useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Columns3, Presentation, Activity } from "lucide-react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { supabase } from "@/integrations/supabase/client";
import { useSmartBack } from "@/hooks/useSmartBack";
import { loadEquipesOcultas, equipeVisivel } from "@/lib/equipesOcultas";
import QuadroFrotas from "@/components/gestaoFrotas/QuadroFrotas";

const GestaoFrotasDashboard = lazy(() => import("@/pages/GestaoFrotasDashboard"));
const DashboardFrota = lazy(() => import("@/pages/DashboardFrota"));

type Aba = "quadro" | "reuniao" | "hoje";
const ABAS: { id: Aba; label: string; icon: any }[] = [
  { id: "quadro", label: "Quadro de Equipes", icon: Columns3 },
  { id: "reuniao", label: "Reunião de eficiência", icon: Presentation },
  { id: "hoje", label: "Hoje em tempo real", icon: Activity },
];

function QuadroAba() {
  const [equipamentos, setEquipamentos] = useState<any[]>([]);
  const [catalogo, setCatalogo] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const carregar = useCallback(async () => {
    const [eq, eqs] = await Promise.all([
      (supabase as any).from("equipamentos").select("*").order("tipo,frota"),
      (supabase as any).from("ci_equipes").select("nome").eq("ativa", true).order("nome"),
    ]);
    const ocultas = await loadEquipesOcultas();
    setEquipamentos(eq.data || []);
    setCatalogo((eqs.data || []).map((e: any) => (e?.nome || "").trim()).filter((n: string) => n && equipeVisivel(n, ocultas)));
    setLoading(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  if (loading) return <div className="p-10 text-center text-sm text-muted-foreground">Carregando quadro…</div>;
  return (
    <QuadroFrotas
      equipamentos={equipamentos}
      catalogo={catalogo}
      onAtualizarSetor={(id, setor) => setEquipamentos((prev) => prev.map((f) => (f.id === id ? { ...f, setor } : f)))}
      onAtualizarFicha={(id, patch) => setEquipamentos((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))}
    />
  );
}

export default function DashboardFrotaAbas() {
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
          <h1 className="text-primary-foreground font-extrabold text-base leading-tight">Frota &amp; Equipamentos</h1>
          <p className="text-primary-foreground/70 text-xs">Gerenciar equipes, reunião de eficiência e operação de hoje</p>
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
        {aba === "reuniao" && <GestaoFrotasDashboard embedded />}
        {aba === "hoje" && <div className="p-3 space-y-2">
          <div className="flex justify-end">
            <button type="button" onClick={() => navigate("/dashboards/central-operacoes")} className="rounded-lg border px-3 py-1.5 text-sm font-semibold hover:bg-muted">
              Abrir Central de Operações (equipamentos, pessoas e obras) →
            </button>
          </div>
          <DashboardFrota embedded />
        </div>}
      </Suspense>
    </div>
  );
}
