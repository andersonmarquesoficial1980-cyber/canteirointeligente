import { useLocation, useNavigate } from "react-router-dom";

/** Abas do dashboard de Manutenção: cada aba continua sendo a sua própria tela (nada é misturado). */
const ABAS = [
  { rota: "/dashboards/manutencao", label: "OS e documentos" },
  { rota: "/dashboards/confiabilidade", label: "Disponibilidade e confiabilidade" },
];

export function ManutencaoAbas() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <nav aria-label="Abas de Manutenção" className="flex gap-1 rounded-lg bg-white/5 p-1">
      {ABAS.map((a) => {
        const ativa = pathname === a.rota;
        return (
          <button key={a.rota} type="button" aria-current={ativa ? "page" : undefined}
            onClick={() => !ativa && navigate(a.rota + search, { replace: true })}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${ativa ? "bg-white text-slate-900" : "text-slate-300 hover:bg-white/10 hover:text-white"}`}>
            {a.label}
          </button>
        );
      })}
    </nav>
  );
}
