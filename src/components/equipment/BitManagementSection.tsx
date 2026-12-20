import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Wrench } from "lucide-react";

export interface BitEntry {
  id: string;
  brand: string;
  quantity: string;
  status: string;
  horimeter: string;
}

interface Props {
  bits: BitEntry[];
  onChange: (bits: BitEntry[]) => void;
  meterInitial?: string;
}

const BIT_STATUS = ["Novo", "Meia Vida"];
const BIT_BRANDS = ["Wirtgen", "Kennametal", "Betek", "Bomag"];

export function createEmptyBit(): BitEntry {
  return { id: crypto.randomUUID(), brand: "", quantity: "1", status: "Novo", horimeter: "" };
}

function getHorimeterError(value: string, meterInitial?: string): string | null {
  if (!value || !meterInitial) return null;
  const v = Number(value);
  const mi = Number(meterInitial);
  if (isNaN(v) || isNaN(mi)) return null;
  if (v < mi || v > mi + 12) {
    return "Horímetro incoerente para o turno atual";
  }
  return null;
}

export default function BitManagementSection({ bits, onChange, meterInitial }: Props) {
  const update = (idx: number, field: keyof BitEntry, value: string) => {
    onChange(bits.map((b, i) => (i === idx ? { ...b, [field]: value } : b)));
  };

  const remove = (idx: number) => onChange(bits.filter((_, i) => i !== idx));
  const add = () => onChange([...bits, createEmptyBit()]);

  return (
    <div className="space-y-3">
      <h3 className="text-[1.0625rem] font-bold text-foreground tracking-tight border-b border-border pb-2 flex items-center gap-2">
        <Wrench className="w-4 h-4 text-primary" />
        Gestão de Bits
      </h3>

      {bits.map((bit, idx) => {
        const hError = getHorimeterError(bit.horimeter, meterInitial);
        return (
          <div key={bit.id} className="space-y-2 border border-border rounded-xl p-4 bg-card shadow-card">
            {/* Linha 1: Quantidade (40%) + Marca (60%) */}
            <div className="grid grid-cols-1 sm:grid-cols-[2fr_3fr_44px] gap-2 items-end">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-accent-foreground uppercase">Quantidade</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  value={bit.quantity}
                  onChange={(e) => update(idx, "quantity", e.target.value)}
                  className="bg-background border-input min-h-11 h-auto text-base"
                />
              </div>
              <div className="space-y-1">
                <span className="text-xs font-semibold text-accent-foreground uppercase">Marca</span>
                <Select value={bit.brand} onValueChange={(v) => update(idx, "brand", v)}>
                  <SelectTrigger className="bg-background border-input min-h-11 h-auto text-base">
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    {BIT_BRANDS.map((b) => (
                      <SelectItem key={b} value={b}>{b}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button variant="ghost" size="icon" aria-label="Remover troca de bits" className="h-11 w-11 justify-self-end text-muted-foreground hover:text-destructive" onClick={() => remove(idx)}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>

            {/* Linha 2: Status + Horímetro */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-end">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-accent-foreground uppercase">Status do Bits</span>
                <Select value={bit.status} onValueChange={(v) => update(idx, "status", v)}>
                  <SelectTrigger className="bg-background border-input min-h-11 h-auto text-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BIT_STATUS.map((s) => (
                      <SelectItem key={s} value={s}>{s}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <span className="text-xs font-semibold text-accent-foreground uppercase">Horímetro na Aplicação</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  value={bit.horimeter}
                  onChange={(e) => update(idx, "horimeter", e.target.value)}
                  placeholder="0"
                  className={`bg-secondary min-h-11 h-auto text-base ${hError ? "border-destructive ring-1 ring-destructive" : "border-border"}`}
                />
                {hError && (
                  <p className="text-xs text-destructive font-medium">{hError}</p>
                )}
              </div>
            </div>
          </div>
        );
      })}

      <Button type="button" variant="outline" size="sm" className="w-full min-h-11 h-auto whitespace-normal gap-1.5 text-sm border-dashed border-primary/50 text-primary font-semibold" onClick={add}>
        <Plus className="w-3.5 h-3.5" /> Inserir troca de bits
      </Button>
    </div>
  );
}
