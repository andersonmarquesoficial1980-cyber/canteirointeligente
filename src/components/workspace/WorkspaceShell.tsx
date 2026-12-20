import { agruparPorArea } from "@/config/navigation";
import type { MouseEvent, ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Crown, LayoutDashboard, User } from "lucide-react";
import logo from "@/assets/logo-workflux.png";
import { useHubAccess, type HubAccess } from "@/hooks/useHubAccess";

export function WorkspaceShell({ access, children }: { access: HubAccess; children: ReactNode }) {
  const location = useLocation();
  const preserveCurrent = (event: MouseEvent<HTMLAnchorElement>, path: string) => {
    // Selecionar o hub já aberto não pode apagar busca, período ou estado de retorno.
    if (location.pathname === path && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) event.preventDefault();
  };
  const linkStyle = ({ isActive }: { isActive: boolean }) => `flex items-center gap-3 rounded-md px-3 py-2.5 min-h-11 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${isActive ? 'bg-[#164862] text-white font-semibold' : 'text-slate-200 hover:bg-white/10 hover:text-white'}`;
  return <div className="min-h-screen bg-page lg:pl-64 print:pl-0" data-workspace="desktop">
    <a href="#workspace-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-72 focus:z-50 focus:bg-background focus:p-3">Ir para o conteúdo</a>
    <aside className="fixed inset-y-0 left-0 z-30 flex w-64 flex-col bg-header-gradient text-white border-r border-white/10 print:hidden" aria-label="Navegação do Workflux">
      <div className="flex items-center gap-3 px-5 py-5 wf-stripe border-b border-white/10 shrink-0">
        <img src={logo} alt="" className="w-9 h-9 object-contain wf-mark" />
        <div><p className="text-xl font-bold tracking-tight">Workflux</p><p className="text-xs text-slate-300">Campo e gestão</p></div>
      </div>
      <nav aria-label="Módulos" className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 space-y-1">
        <NavLink to="/" end onClick={e => preserveCurrent(e, "/")} className={linkStyle}><LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />Início</NavLink>
        {access.loading ? <p role="status" className="px-3 py-4 text-sm text-slate-300">Carregando acessos…</p> : agruparPorArea(access.modules).map(grupo => <div key={grupo.id} role="group" aria-label={grupo.label} className="space-y-1">
          <p className="px-3 pt-5 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">{grupo.label}</p>
          {grupo.modules.map(mod => <NavLink key={mod.id} to={mod.route} onClick={e => preserveCurrent(e, mod.route)} className={linkStyle}><mod.icon className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="leading-snug">{mod.label}</span></NavLink>)}
        </div>)}
        {access.isSuperAdmin && !access.loading && <NavLink to="/super-admin" className={linkStyle}><Crown className="w-4 h-4 shrink-0" aria-hidden="true" />Super Admin</NavLink>}
      </nav>
      <div className="border-t border-white/10 px-3 py-3 shrink-0"><NavLink to="/perfil" className={linkStyle}><User className="w-4 h-4" aria-hidden="true" />Meu perfil</NavLink></div>
    </aside>
    <div id="workspace-content" tabIndex={-1} className="min-w-0 outline-none">{children}</div>
  </div>;
}

// Montado somente no desktop de Relatórios. O fluxo mobile não recebe novas consultas.
export function ReportsWorkspace({ children }: { children: ReactNode }) {
  const access = useHubAccess();
  return <WorkspaceShell access={access}>{children}</WorkspaceShell>;
}
