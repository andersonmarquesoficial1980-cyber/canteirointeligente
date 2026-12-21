import type { ReactNode } from "react";

/** Blocos visuais compartilhados pelos dashboards claros do WF Dashboards. */
export function Kpi({ titulo, valor, sub, destaque }: { titulo: string; valor: string; sub?: string; destaque?: "ok" | "alerta" }) {
  const cor = destaque === "alerta" ? "text-red-600" : destaque === "ok" ? "text-green-700" : "text-operational-value";
  return (
    <div className="bg-card border rounded-2xl p-3">
      <p className="text-[11px] text-muted-foreground font-semibold uppercase">{titulo}</p>
      <p className={`text-lg font-bold ${cor}`}>{valor}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function Grafico({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <div className="bg-card border rounded-2xl p-3"><p className="text-xs font-bold uppercase text-muted-foreground mb-2">{titulo}</p><div className="h-64">{children}</div></div>;
}
