/**
 * WF Dashboards → Conferência de Ponto (id conferencia_ponto, restrito: concessão individual).
 * A rota é guardada por RequireDashboard; os números dependem da regra do servidor (ver pontoDashboardFonte).
 */
import { Suspense, lazy } from "react";
import { ArrowLeft } from "lucide-react";
import { useSmartBack } from "@/hooks/useSmartBack";

const ConferenciaPontoAba = lazy(() => import("@/components/dashboards/ConferenciaPontoDashboard"));

export default function DashboardConferenciaPonto() {
  const goBack = useSmartBack("/dashboards");
  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center gap-3 px-4 py-2.5 bg-header-gradient shadow-md">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-1.5 rounded-lg" aria-label="Voltar">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-primary-foreground font-extrabold text-base leading-tight">Conferência de Ponto</h1>
          <p className="text-primary-foreground/70 text-xs">HE por equipe, liderança, pendências de vínculo e avisos de batidas</p>
        </div>
      </header>
      <Suspense fallback={<div className="p-10 text-center text-sm text-muted-foreground">Carregando…</div>}>
        <ConferenciaPontoAba />
      </Suspense>
    </div>
  );
}
