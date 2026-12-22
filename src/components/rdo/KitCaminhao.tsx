import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { EquipamentoEntry } from "@/components/rdo/SectionEquipamentos";
import {
  caminhoesDoRdo, chaveFrota, ligarAoCaminhao, MOTIVOS_AUSENCIA, situacaoDoKit, usadosEmOutroRdo,
  type AusenciaKit, type ItemKit, type SituacaoItem, type UsoNoDia,
} from "@/lib/rdoKitCaminhao";

interface Props {
  equipamentos: EquipamentoEntry[];
  onChange: (equipamentos: EquipamentoEntry[]) => void;
  kits: Map<string, ItemKit[]>;
  usosNoDia: UsoNoDia[];
  ausencias: AusenciaKit[];
  onAusencias: (ausencias: AusenciaKit[]) => void;
}

const novaLinha = (): EquipamentoEntry => ({
  id: crypto.randomUUID(), categoria: "", subTipo: "", frota: "", tipo: "", nome: "", patrimonio: "", empresa_dona: "", is_menor: false, fresadora_conica: "",
});

export default function KitCaminhao({ equipamentos, onChange, kits, usosNoDia, ausencias, onAusencias }: Props) {
  const caminhoes = caminhoesDoRdo(equipamentos);
  /** Outros caminhões deste RDO em que o item pode ter vindo. */
  const duvida = (i: ItemKit) => caminhoes.filter((c) => i.outros.includes(chaveFrota(c)));
  const cartoes = caminhoes
    .map((caminhao) => ({ caminhao, itens: situacaoDoKit(caminhao, kits.get(chaveFrota(caminhao)) || [], equipamentos, ausencias) }))
    .filter((c) => c.itens.length);
  const repetidos = usadosEmOutroRdo(equipamentos, usosNoDia);
  if (!cartoes.length && !repetidos.length) return null;

  const semAusencia = (itens: ItemKit[]) => ausencias.filter((a) => !a.frota || !itens.some((i) => chaveFrota(i.frota) === chaveFrota(a.frota)));
  const ligar = (caminhao: string, itens: ItemKit[]) => {
    onChange(ligarAoCaminhao(equipamentos, caminhao, itens, novaLinha));
    onAusencias(semAusencia(itens));
  };
  const retirar = (item: ItemKit) => onChange(equipamentos.filter((e) => chaveFrota(e.frota) !== chaveFrota(item.frota)));
  const justificar = (caminhao: string, item: SituacaoItem, motivo: string) => onAusencias([
    ...semAusencia([item]),
    ...(motivo ? [{ tipo: [item.frota, item.tipo && `(${item.tipo})`].filter(Boolean).join(" "), motivo, frota: item.frota, caminhao }] : []),
  ]);

  return (
    <div id="rdo-kit" tabIndex={-1} className="space-y-3 text-sm">
      {cartoes.map(({ caminhao, itens }) => {
        const faltam = itens.filter((i) => !i.presente && !i.motivo && !duvida(i).length);
        return (
          <section key={caminhao} aria-label={`Kit do caminhão ${caminhao}`} className="rounded-xl border border-input bg-card p-4 space-y-2">
            <h3 className="flex items-center gap-2 text-base font-bold"><Truck aria-hidden className="h-5 w-5 text-primary" /> Kit do caminhão {caminhao}</h3>
            <p className="text-muted-foreground">Marque o que veio com ele hoje. A lista vem dos RDOs dos últimos 30 dias.</p>
            <ul className="divide-y divide-border">
              {itens.map((i) => (
                <li key={i.frota} className="py-1">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3">
                    <Checkbox checked={i.presente} onCheckedChange={(v) => (v ? ligar(caminhao, [i]) : retirar(i))} />
                    <span><strong className="font-semibold">{i.frota}</strong>{i.tipo && <span className="text-muted-foreground"> · {i.tipo}</span>}
                      {!i.presente && duvida(i).length > 0 && <span className="block text-amber-900">Pode ter vindo no {duvida(i).join(" ou ")}. Marque só no caminhão certo.</span>}
                    </span>
                  </label>
                  {i.confirmado && !i.presente && (
                    <select aria-label={`Motivo de ${i.frota} não ter vindo`} value={i.motivo} onChange={(e) => justificar(caminhao, i, e.target.value)}
                      className={`mb-2 h-11 w-full rounded-lg border bg-white px-3 ${i.motivo ? "border-input" : "border-amber-500"}`}>
                      <option value="">Não veio? Escolha o motivo</option>
                      {MOTIVOS_AUSENCIA.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  )}
                </li>
              ))}
            </ul>
            {faltam.length > 1 && (
              <Button type="button" variant="outline" className="min-h-11 w-full font-semibold" onClick={() => ligar(caminhao, faltam)}>
                Marcar os {faltam.length} que faltam
              </Button>
            )}
          </section>
        );
      })}
      {repetidos.length > 0 && (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-1 text-amber-950">
          <p className="font-bold">Lançado também em outro RDO deste dia</p>
          <ul className="list-disc pl-5">
            {repetidos.map((u, n) => (
              <li key={n}><strong>{u.frota}</strong>: OGS {u.obra || "não informada"}{u.equipe && `, equipe ${u.equipe}`}{u.turno && `, turno ${u.turno}`}</li>
            ))}
          </ul>
          <p>Confira onde ele está. Se foi usado nos dois lugares, pode seguir.</p>
        </div>
      )}
    </div>
  );
}
