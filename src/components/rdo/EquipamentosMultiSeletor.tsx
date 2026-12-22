import { useMemo, useState } from "react";
import { ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CATEGORIAS, classificarEquipamento } from "@/lib/rdoEquipamentoCategoria";
import { equipamentoCombina, rotuloEquipamento, type EquipamentoCadastro } from "@/lib/rdoEquipamentoLista";
import { cn } from "@/lib/utils";

export type EquipamentoEscolhido = EquipamentoCadastro & { empresa_proprietaria?: string | null; categoria: string; subTipo: string };

interface Props {
  maquinas: (EquipamentoCadastro & { categoria_rdo?: string | null; empresa_proprietaria?: string | null })[];
  jaLancadas: string[];
  onAdicionar: (escolhidos: EquipamentoEscolhido[]) => void;
  /** Modo kit do caminhão: só pequeno porte; `noutro` diz em qual outro caminhão deste RDO a frota já está. */
  kit?: { caminhao: string; noutro: Map<string, string> };
}

const chave = (v: unknown) => String(v ?? "").trim().toUpperCase();

export default function EquipamentosMultiSeletor({ maquinas, jaLancadas, onAdicionar, kit }: Props) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [marcadas, setMarcadas] = useState<string[]>([]);

  const soPequenos = !!kit;
  const todos = useMemo(() => {
    const vistas = new Set<string>();
    return maquinas.flatMap((m): EquipamentoEscolhido[] => {
      const classe = classificarEquipamento(m);
      if (!classe || (soPequenos && classe.categoria !== "PEQUENO PORTE") || !chave(m.frota) || vistas.has(chave(m.frota))) return [];
      vistas.add(chave(m.frota));
      return [{ ...m, ...classe }];
    }).sort((a, b) => (soPequenos ? String(a.tipo || "").localeCompare(String(b.tipo || "")) : 0));
  }, [maquinas, soPequenos]);
  const lancadas = new Set(jaLancadas.map(chave));
  const visiveis = todos.filter((m) => (!categoria || m.categoria === categoria) && equipamentoCombina(m, busca));
  const grupos = CATEGORIAS.map((c) => ({ categoria: c, itens: visiveis.filter((m) => m.categoria === c) })).filter((g) => g.itens.length);

  const alternarDialogo = (v: boolean) => { setAberto(v); if (!v) { setBusca(""); setCategoria(""); setMarcadas([]); } };

  return (
    <Dialog open={aberto} onOpenChange={alternarDialogo}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="min-h-12 w-full gap-2 rounded-xl text-base font-bold" disabled={!todos.length}>
          <ListChecks aria-hidden className="h-5 w-5" /> {kit ? `Escolher equipamentos para o ${kit.caminhao}` : "Marcar vários da lista"}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[90dvh] w-[calc(100%-1.5rem)] max-w-xl flex-col gap-3 overflow-hidden rounded-xl p-4">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{kit ? `Kit do caminhão ${kit.caminhao}` : "Marcar equipamentos"}</DialogTitle>
          <DialogDescription>{kit ? "Marque os equipamentos de pequeno porte que vão com ele." : "Marque tudo o que foi para a obra e adicione de uma vez."}</DialogDescription>
        </DialogHeader>
        <Input value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar equipamento" placeholder="Código, tipo, modelo ou placa" className="h-12 shrink-0 text-base" />
        {!kit && <div role="group" aria-label="Filtrar por categoria" className="flex shrink-0 gap-2 overflow-x-auto pb-1">
          {["", ...CATEGORIAS].map((c) => (
            <button key={c || "todas"} type="button" aria-pressed={categoria === c} onClick={() => setCategoria(c)}
              className={cn("min-h-11 shrink-0 rounded-lg border px-3 text-xs font-semibold", categoria === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
              {c || "TODAS"}
            </button>
          ))}
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border">
          {!grupos.length && <p className="p-4 text-sm text-muted-foreground">Nenhum equipamento encontrado.</p>}
          {grupos.map((g) => (
            <section key={g.categoria} aria-label={g.categoria}>
              <h3 className="sticky top-0 bg-muted px-3 py-2 text-xs font-bold">{g.categoria}</h3>
              {g.itens.map((m) => {
                const { codigo, descricao } = rotuloEquipamento(m);
                const noutro = kit?.noutro.get(chave(m.frota));
                const lancada = lancadas.has(chave(m.frota)) || !!noutro;
                return (
                  <label key={m.id} className={cn("flex min-h-12 items-center gap-3 border-b border-border/60 px-3 py-2 text-sm", lancada ? "opacity-60" : "cursor-pointer")}>
                    <Checkbox checked={(lancada && !noutro) || marcadas.includes(m.id)} disabled={lancada}
                      onCheckedChange={(v) => setMarcadas((a) => (v ? [...a, m.id] : a.filter((id) => id !== m.id)))} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{codigo}</span>
                      {descricao && <span className="block text-xs text-muted-foreground">{descricao}</span>}
                    </span>
                    {lancada && <span className="text-xs">{noutro ? `Está no ${noutro}` : kit ? "Já no kit" : "Já lançado"}</span>}
                  </label>
                );
              })}
            </section>
          ))}
        </div>
        <Button type="button" className="min-h-12 shrink-0 text-base font-bold" disabled={!marcadas.length}
          onClick={() => { onAdicionar(todos.filter((m) => marcadas.includes(m.id))); alternarDialogo(false); }}>
          {marcadas.length ? `Adicionar ${marcadas.length} ${marcadas.length === 1 ? "equipamento" : "equipamentos"}` : "Marque os equipamentos"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
