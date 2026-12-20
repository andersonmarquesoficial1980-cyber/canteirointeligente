import { Layers, Route, Construction, Factory, CircleDot, Shovel, Warehouse, Check } from "lucide-react";
// PV module active v2

interface RdoTipoSelectorProps {
  value: string;
  onChange: (value: string) => void;
}

const TIPOS = [
  { value: "CAUQ", label: "PAVIMENTAÇÃO", icon: Route, desc: "Concreto Asfáltico" },
  { value: "INFRAESTRUTURA", label: "Infra", icon: Construction, desc: "Infraestrutura" },
  { value: "CANTEIRO", label: "Canteiro", icon: Factory, desc: "Canteiro / Insumos" },
  { value: "PV", label: "PV", icon: CircleDot, desc: "Poço de Visita" },
  { value: "AEROPAV", label: "Drenagem & Terrap.", icon: Shovel, desc: "Drenagem & Terraplanagem" },
  { value: "PATIO", label: "Pátio Central", icon: Warehouse, desc: "Equipamentos na base" },
];

export default function RdoTipoSelector({ value, onChange }: RdoTipoSelectorProps) {
  return (
    <div className="rdo-card space-y-4">
      <h2 className="rdo-section-title">
        <Layers className="w-5 h-5 text-primary" />
        Tipo de RDO
      </h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(9rem,30%)),1fr))] gap-3">
        {TIPOS.map(t => (
          <button
            key={t.value}
            type="button"
            onClick={() => onChange(t.value)}
            aria-pressed={value === t.value}
            className={`group relative flex flex-col gap-1 items-center justify-center min-w-0 px-2 py-3 sm:p-4 [overflow-wrap:anywhere] rounded-lg border text-center transition-all duration-200 ${
              value === t.value
                ? "bg-[#0a344e] text-primary-foreground border-[#0a344e] shadow-card"
                : "bg-white text-foreground border-border hover:border-primary/40 hover:shadow-sm"
            }`}
          >
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-accent text-primary group-aria-pressed:bg-[#164862] group-aria-pressed:text-[#6fefff]">
              <t.icon aria-hidden="true" className="w-6 h-6" strokeWidth={1.8} />
            </span>
            {value === t.value && (
              <Check aria-hidden="true" strokeWidth={3} className="absolute right-2 top-2 rounded-full bg-[var(--brand-yellow)] text-foreground p-[3px] w-[18px] h-[18px]" />
            )}
            <span className="text-sm font-display font-bold block">{t.label}</span>
            <span className="text-[.8125rem] leading-snug text-muted-foreground group-aria-pressed:text-[#d2eaf1]">{t.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
