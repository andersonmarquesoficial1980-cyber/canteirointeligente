import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { dataBR, erroDataDevolucao, hojeSaoPaulo } from "@/lib/ondeEsta";

type Pedido = { titulo: string; ultimoUso?: string | null };

/** Pergunta a data de devolução. `pedir` resolve com a data, ou null se a pessoa desistir. */
export function useDataDevolucao() {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [data, setData] = useState("");
  const [erro, setErro] = useState("");
  const responder = useRef<((d: string | null) => void) | null>(null);

  const pedir = useCallback((titulo: string, ultimoUso?: string | null) => new Promise<string | null>((resolve) => {
    // Em tela cheia (apresentação) a janela ficaria escondida.
    if (document.fullscreenElement) void document.exitFullscreen?.();
    responder.current?.(null);
    responder.current = resolve;
    setData(""); setErro(""); setPedido({ titulo, ultimoUso });
  }), []);
  const fechar = (d: string | null) => { responder.current?.(d); responder.current = null; setPedido(null); };
  const confirmar = () => { const e = erroDataDevolucao(data, hojeSaoPaulo()); if (e) setErro(e); else fechar(data); };

  const ultimoUso = pedido?.ultimoUso;
  const dialogo = (
    <Dialog open={!!pedido} onOpenChange={(aberto) => { if (!aberto) fechar(null); }}>
      <DialogContent className="w-[calc(100%-2rem)] z-[10060] rounded-xl">
        <DialogTitle>Data de devolução · {pedido?.titulo}</DialogTitle>
        <DialogDescription>A medição conta a locação até este dia.</DialogDescription>
        <div className="space-y-2">
          <label htmlFor="data-devolucao" className="text-sm font-semibold">Devolvido em</label>
          <Input id="data-devolucao" type="date" value={data} max={hojeSaoPaulo()} className="h-11"
            aria-invalid={!!erro} onChange={(e) => { setData(e.target.value); setErro(""); }} />
          {ultimoUso && (
            <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => { setData(ultimoUso); setErro(""); }}>
              Usar o último lançamento ({dataBR(ultimoUso)})
            </Button>
          )}
          {ultimoUso && data && data < ultimoUso && (
            <p className="text-sm text-amber-900">Atenção: ele foi lançado em {dataBR(ultimoUso)}, depois desta data.</p>
          )}
          {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => fechar(null)}>Cancelar</Button>
          <Button type="button" className="min-h-11" onClick={confirmar}>Confirmar devolução</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return { pedir, dialogo };
}
