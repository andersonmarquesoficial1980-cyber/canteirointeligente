import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { UltimoRdo } from "@/hooks/useUltimoRdoEquipe";
import { contarPessoas } from "@/lib/rdoRepetir";

export type PartesRdo = { equipamentos: boolean; efetivo: boolean; terceirizados: boolean };

interface Props {
  ultimo: UltimoRdo;
  obraAtual: string;
  /** Partes que já têm algo preenchido e seriam substituídas. */
  preenchidas: PartesRdo;
  /** Copia as partes e devolve o que ficou de fora; null quando não foi possível copiar. */
  onRepetir: (partes: PartesRdo) => Promise<string[] | null>;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const dataBR = (d: string) => d.split("-").reverse().join("/");

export default function RepetirUltimoRdo({ ultimo, obraAtual, preenchidas, onRepetir }: Props) {
  const pessoas = contarPessoas(ultimo.efetivo);
  const opcoes = ([
    ["equipamentos", ultimo.equipamentos.length, plural(ultimo.equipamentos.length, "equipamento", "equipamentos")],
    ["efetivo", ultimo.efetivo.length, plural(pessoas, "pessoa da equipe", "pessoas da equipe")],
    ["terceirizados", ultimo.terceiros.length, plural(ultimo.terceiros.length, "terceirizado", "terceirizados")],
  ] as [keyof PartesRdo, number, string][]).filter(([, n]) => n > 0);

  const [partes, setPartes] = useState<PartesRdo>({ equipamentos: true, efetivo: true, terceirizados: true });
  const [copiando, setCopiando] = useState(false);
  const [fora, setFora] = useState<string[] | null>(null);
  // Nova busca (outra equipe ou data) recomeça o cartão.
  useEffect(() => { setFora(null); setPartes({ equipamentos: true, efetivo: true, terceirizados: true }); }, [ultimo.id]);

  const marcadas = opcoes.filter(([p]) => partes[p]);
  const substitui = marcadas.some(([p]) => preenchidas[p]);

  const repetir = async () => {
    setCopiando(true);
    try {
      const resultado = await onRepetir(Object.fromEntries((["equipamentos", "efetivo", "terceirizados"] as const)
        .map((p) => [p, marcadas.some(([m]) => m === p)])) as PartesRdo);
      if (resultado) setFora(resultado);
    } finally { setCopiando(false); }
  };

  return (
    <section aria-labelledby="rdo-repetir" className="mx-2 sm:mx-4 rounded-xl border border-input bg-card p-4 space-y-3 text-sm">
      <div>
        <h2 id="rdo-repetir" className="text-base font-bold">Repetir o último RDO</h2>
        <p className="text-muted-foreground">
          {dataBR(ultimo.data)}, OGS {ultimo.obra_nome}, {ultimo.origem}.
          {!!obraAtual && obraAtual !== ultimo.obra_nome && <strong className="font-semibold text-amber-800"> É de outra obra: confira os itens.</strong>}
        </p>
      </div>
      {fora ? (
        <div role="status" className="space-y-1">
          <p className="font-semibold text-green-800">Copiado. Confira abaixo e ajuste o que mudou hoje.</p>
          {fora.length > 0 && <p className="text-amber-900"><strong>Não copiados:</strong> {fora.join(", ")}.</p>}
          <button type="button" className="min-h-11 font-semibold text-primary hover:underline" onClick={() => setFora(null)}>Copiar de novo</button>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:gap-x-6">
            {opcoes.map(([p, , rotulo]) => (
              <label key={p} className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
                <Checkbox checked={partes[p]} onCheckedChange={(v) => setPartes((a) => ({ ...a, [p]: !!v }))} />
                {rotulo}
              </label>
            ))}
          </div>
          {substitui && <p className="text-amber-900">O que já foi preenchido nas partes marcadas será substituído.</p>}
          <Button type="button" className="min-h-12 w-full gap-2 text-base font-bold" disabled={!marcadas.length || copiando} onClick={() => void repetir()}>
            <Copy aria-hidden className="h-4 w-4" /> {copiando ? "Copiando..." : "Repetir"}
          </Button>
          <p className="text-xs text-muted-foreground">Horários, notas, produção e observações não são copiados.</p>
        </>
      )}
    </section>
  );
}
