/**
 * WF Dashboards — Hub único de dashboards do Workflux.
 * Todo dashboard operacional vive sob /dashboards/*; os módulos de origem não duplicam entradas.
 */
import { useNavigate } from "react-router-dom";
import { Monitor, Maximize2, ArrowLeft, LayoutDashboard } from "lucide-react";
import logoCi from "@/assets/logo-workflux.png";
import { useSmartBack } from "@/hooks/useSmartBack";
import { DASHBOARD_GROUPS } from "@/config/dashboards";
import { useDashboardsAcesso } from "@/hooks/useDashboardsAcesso";

export { DASHBOARD_GROUPS };

export default function DashboardsHome() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/");
  const { loading, pode } = useDashboardsAcesso();
  const grupos = DASHBOARD_GROUPS.map((g) => ({ ...g, items: g.items.filter((d) => pode(d.id)) })).filter((g) => g.items.length > 0);
  const total = grupos.reduce((n, g) => n + g.items.length, 0);

  const openFullscreen = (route: string) => {
    navigate(route);
    setTimeout(() => { document.documentElement.requestFullscreen?.(); }, 300);
  };

  return (
    <div className="min-h-screen flex flex-col bg-header-gradient">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-8 py-5 wf-stripe">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-4 min-w-0">
          <button onClick={goBack} aria-label="Voltar" className="text-slate-300 hover:text-white p-2 rounded-lg hover:bg-white/10 transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <img src={logoCi} alt="Workflux" className="h-8 wf-mark" />
          <div className="w-px h-8 bg-white/20" />
          <div className="min-w-0 basis-full sm:basis-auto [overflow-wrap:anywhere]">
            <h1 className="text-white font-bold text-xl leading-tight flex items-center gap-2">
              <LayoutDashboard className="w-5 h-5 text-[var(--brand-cyan)]" />
              WF Dashboards
            </h1>
            <p className="text-slate-300 text-sm mt-0.5">Todos os painéis e indicadores do Workflux em um só lugar</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-slate-300 text-sm">
          <Monitor className="w-4 h-4" />
          {loading ? "Carregando…" : `${total} dashboards disponíveis`}
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-8 py-10">
        <div className="max-w-6xl mx-auto space-y-10">
          {!loading && total === 0 && (
            <p className="text-slate-300 text-sm text-center py-16">Você não tem nenhum dashboard liberado. Peça acesso ao administrador.</p>
          )}
          {grupos.map((g) => (
            <section key={g.id} aria-label={g.label}>
              <h2 className="text-white text-sm font-bold uppercase tracking-wider mb-4">{g.label}</h2>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(17rem,30%)),1fr))] gap-5">
                {g.items.map((d) => {
                  const Icon = d.icon;
                  return (
                    <div key={d.id} className="relative min-w-0 [overflow-wrap:anywhere] rounded-xl border border-white/10 p-4 sm:p-5 group transition-all duration-300 hover:border-white/20"
                      style={{ background: `linear-gradient(135deg, ${d.color}18, transparent)` }}>
                      {d.badge && (
                        <div className="absolute top-4 right-4 text-xs font-bold px-2 py-0.5 rounded-full bg-accent text-accent-foreground">{d.badge}</div>
                      )}
                      <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-4" style={{ background: `${d.color}22` }}>
                        <Icon className="w-6 h-6" style={{ color: d.color }} />
                      </div>
                      <h3 className="text-white font-bold text-lg leading-tight">{d.title}</h3>
                      <p className="text-slate-300 text-sm leading-relaxed mt-2 mb-5">{d.description}</p>
                      <div className="flex flex-wrap gap-2">
                        <button onClick={() => navigate(d.route)}
                          className="flex-auto py-2.5 px-3 rounded-lg text-sm font-semibold border border-cyan-300/40 text-cyan-100 bg-cyan-300/10 hover:bg-cyan-300/20">
                          Ver Dashboard
                        </button>
                        {d.tv && (
                          <button onClick={() => openFullscreen(d.route)} aria-label={`Abrir ${d.title} em tela cheia (TV)`}
                            className="py-2.5 px-3 rounded-lg text-sm font-semibold flex items-center gap-1.5 bg-primary text-white hover:bg-primary/90">
                            <Maximize2 className="w-3.5 h-3.5" /> TV
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          <div className="rounded-xl border border-white/10 p-6" style={{ background: "rgba(255,255,255,0.03)" }}>
            <h3 className="text-white font-bold text-sm mb-2 flex items-center gap-2">
              <Monitor className="w-4 h-4 text-[var(--brand-cyan)]" /> Como usar nas TVs
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm text-slate-300">
              <div><p className="text-white text-xs font-bold mb-1">1. Abrir o link</p><p className="text-xs">No computador da TV, acesse o Workflux e abra WF Dashboards.</p></div>
              <div><p className="text-white text-xs font-bold mb-1">2. Tela cheia</p><p className="text-xs">Use o botão "TV" dos painéis marcados ou F11 no navegador.</p></div>
              <div><p className="text-white text-xs font-bold mb-1">3. Atualização automática</p><p className="text-xs">Os painéis de TV atualizam sozinhos, sem precisar recarregar.</p></div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
