import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { equipamentoCombina, rotuloEquipamento, type EquipamentoCadastro } from "@/lib/rdoEquipamentoLista";
import { cn } from "@/lib/utils";

interface Props {
  opcoes: EquipamentoCadastro[];
  value: string;
  /** Frotas de outras linhas deste RDO. */
  jaLancadas: string[];
  onChange: (frota: string) => void;
}

export default function EquipamentoCombobox({ opcoes, value, jaLancadas, onChange }: Props) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const atual = opcoes.find((o) => o.frota === value);
  const rotuloAtual = atual && rotuloEquipamento(atual);
  const visiveis = opcoes.filter((o) => String(o.frota || "").trim() && equipamentoCombina(o, busca));

  return (
    <Popover open={aberto} onOpenChange={(v) => { setAberto(v); if (!v) setBusca(""); }}>
      <PopoverTrigger asChild>
        <button type="button" role="combobox" aria-expanded={aberto} aria-label="Equipamento (Frota)"
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-input bg-white px-3 py-2 text-left text-sm focus:outline-none focus:ring-2 focus:ring-ring">
          {value ? (
            <span className="min-w-0">
              <strong className="font-semibold">{rotuloAtual?.codigo || value}</strong>
              <span className="text-muted-foreground"> {rotuloAtual ? rotuloAtual.descricao && `— ${rotuloAtual.descricao}` : "— fora da lista de ativos"}</span>
            </span>
          ) : <span className="text-muted-foreground">Buscar equipamento</span>}
          <ChevronsUpDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[--radix-popover-trigger-width] p-0">
        <Command shouldFilter={false}>
          <CommandInput value={busca} onValueChange={setBusca} placeholder="Código, tipo, modelo ou placa" className="text-base" />
          <CommandList className="max-h-[260px]">
            <CommandEmpty>Nenhum equipamento encontrado.</CommandEmpty>
            {visiveis.map((o) => {
              const { codigo, descricao } = rotuloEquipamento(o);
              const repetida = o.frota !== value && jaLancadas.includes(String(o.frota));
              return (
                <CommandItem key={o.id} value={o.id} disabled={repetida} onSelect={() => { onChange(String(o.frota)); setAberto(false); setBusca(""); }} className="min-h-11 gap-2">
                  <Check aria-hidden className={cn("h-4 w-4 shrink-0", o.frota !== value && "opacity-0")} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{codigo}</span>
                    {descricao && <span className="block text-xs opacity-80">{descricao}</span>}
                  </span>
                  {repetida && <span className="text-xs">Já lançado</span>}
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
