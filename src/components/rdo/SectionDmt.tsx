import { NumericInput } from "@/components/ui/numeric-input";
import type { InformacoesDmtData } from "@/components/rdo/SectionSinalizacaoDmt";

interface Props {
  dmt: InformacoesDmtData;
  onChange: (data: InformacoesDmtData) => void;
}

export default function SectionDmt({ dmt, onChange }: Props) {
  const updateDmt = (field: keyof InformacoesDmtData, value: string) => onChange({ ...dmt, [field]: value });

  return (
      <div className="rdo-card">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="rdo-label">DMT Usina (km)</span>
            <NumericInput
              value={dmt.dmt_usina_km}
              onChange={(e) => updateDmt("dmt_usina_km", e.target.value)}
              className="h-11 bg-white border-border rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <span className="rdo-label">DMT Canteiro (km)</span>
            <NumericInput
              value={dmt.dmt_canteiro_km}
              onChange={(e) => updateDmt("dmt_canteiro_km", e.target.value)}
              className="h-11 bg-white border-border rounded-xl"
            />
          </div>
        </div>
      </div>
  );
}
