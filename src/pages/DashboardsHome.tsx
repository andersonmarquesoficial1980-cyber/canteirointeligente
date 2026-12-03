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
    <div className="min-h-screen flex flex-col" style={{ background: "#0f172a" }}>
      <header className="flex items-center justify-between px-8 py-5 border-b border-white/10">
        <div className="flex items-center gap-4">
          <button onClick={goBack} aria-label="Voltar" className="text-slate-400 hover:text-white p-2 rounded-lg hover:bg-white/10 transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <img src={logoCi} alt="Workflux" className="h-8 opacity-90" />
          <div className="w-px h-8 bg-white/20" />
          <div>
            <h1 className="text-white font-black text-xl leading-none flex items-center gap-2">
              <LayoutDashboard className="w-5 h-5 text-indigo-400" />
              WF Dashboards
            </h1>
            <p className="text-slate-400 text-sm mt-0.5">Todos os painéis e indicadores do Workflux em um só lugar</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-slate-500 text-sm">
          <Monitor className="w-4 h-4" />
          {loading ? "Carregando…" : `${total} dashboards disponíveis`}
        </div>
      </header>

      <main className="flex-1 px-8 py-10">
        <div className="max-w-6xl mx-auto space-y-10">
          {!loading && total === 0 && (
            <p className="text-slate-300 text-sm text-center py-16">Você não tem nenhum dashboard liberado. Peça acesso ao administrador.</p>
          )}
          {grupos.map((g) => (
            <section key={g.id} aria-label={g.label}>
              <h2 className="text-white text-sm font-bold uppercase tracking-wider mb-4">{g.label}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {g.items.map((d) => {
                  const Icon = d.icon;
                  return (
                    <div key={d.id} className="relative rounded-2xl border border-white/10 p-5 group transition-all duration-300 hover:border-white/20"
                      style={{ background: `linear-gradient(135deg, ${d.color}18, transparent)` }}>
                      {d.badge && (
                        <div className="absolute top-4 right-4 text-[10px] font-bold px-2 py-0.5 rounded-full border"
                          style={{ color: d.color, borderColor: `${d.color}44`, background: `${d.color}15` }}>{d.badge}</div>
                      )}
                      <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-4" style={{ background: `${d.color}22` }}>
                        <Icon className="w-6 h-6" style={{ color: d.color }} />
                      </div>
                      <h3 className="text-white font-black text-lg leading-tight">{d.title}</h3>
                      <p className="text-slate-400 text-sm leading-relaxed mt-2 mb-5">{d.description}</p>
                      <div className="flex gap-2">
                        <button onClick={() => navigate(d.route)}
                          className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold border transition-all hover:brightness-110"
                          style={{ color: d.color, borderColor: `${d.color}44`, background: `${d.color}15` }}>
                          Ver Dashboard
                        </button>
                        {d.tv && (
                          <button onClick={() => openFullscreen(d.route)} aria-label={`Abrir ${d.title} em tela cheia (TV)`}
                            className="py-2.5 px-3 rounded-xl text-sm font-semibold transition-all flex items-center gap-1.5"
                            style={{ background: d.color, color: "#fff" }}>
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

          <div className="rounded-2xl border border-white/10 p-6" style={{ background: "rgba(255,255,255,0.03)" }}>
            <h3 className="text-white font-bold text-sm mb-2 flex items-center gap-2">
              <Monitor className="w-4 h-4 text-indigo-400" /> Como usar nas TVs
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm text-slate-400">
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
