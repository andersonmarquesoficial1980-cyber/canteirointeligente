import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, ChevronDown } from "lucide-react";
import type { ResumoBloco } from "@/lib/rdoResumo";
import { cn } from "@/lib/utils";

interface Props {
  id: string;
  titulo: string;
  resumo?: ResumoBloco;
  fechado: boolean;
  onAlternar: (id: string) => void;
  children: ReactNode;
}

/** Bloco numerado do RDO. A numeração vem do contador CSS de .rdo-blocos, então segue só o que está na tela. */
export default function RdoBloco({ id, titulo, resumo, fechado, onAlternar, children }: Props) {
  return (
    <section id={`rdo-bloco-${id}`} className="rdo-bloco">
      <h2>
        <button type="button" aria-expanded={!fechado} aria-controls={`rdo-bloco-${id}-corpo`} onClick={() => onAlternar(id)} className="rdo-bloco-topo">
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold leading-tight text-foreground">{titulo}</span>
            {resumo && (
              <span className={cn("mt-0.5 flex items-start gap-1 text-[.8125rem] font-medium leading-snug",
                resumo.estado === "ok" ? "text-success" : resumo.estado === "pendente" ? "text-amber-800" : "text-muted-foreground")}>
                {resumo.estado === "ok" && <CheckCircle2 aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                {resumo.estado === "pendente" && <AlertCircle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                <span>{resumo.texto}</span>
              </span>
            )}
          </span>
          <ChevronDown aria-hidden className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", !fechado && "rotate-180")} />
        </button>
      </h2>
      {/* Fica montado mesmo fechado, para não perder o que cada seção guarda na tela. */}
      <div id={`rdo-bloco-${id}-corpo`} hidden={fechado}>
        <div className="space-y-4 p-3 sm:p-4">{children}</div>
      </div>
    </section>
  );
}
