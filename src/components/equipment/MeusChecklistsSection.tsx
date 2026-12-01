import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, FileDown, Loader2, Ban, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useOgsReference } from "@/hooks/useOgsReference";
import { useToast } from "@/hooks/use-toast";
import { gerarChecklistPdf } from "@/lib/checklistPdf";

const fmt = (d: string) => d.split("-").reverse().join("/");

/** Checklists pré-op feitos pelo próprio usuário (últimos 15 dias) com PDF para enviar ao cliente. */
export default function MeusChecklistsSection({ userId, nome }: { userId: string | null; nome?: string | null }) {
  const [gerando, setGerando] = useState<string | null>(null);
  const qc = useQueryClient();
  const { toast } = useToast();
  const PATIO = "BASE / PÁTIO CENTRAL";
  const { data: ogsData = [] } = useOgsReference();
  const [editando, setEditando] = useState<any | null>(null);
  const [anulando, setAnulando] = useState<any | null>(null);
  const [motivo, setMotivo] = useState("");
  const [ogs, setOgs] = useState("");
  const [local, setLocal] = useState("");
  const [salvando, setSalvando] = useState(false);
  const ogsUnicas = (() => { const seen = new Set<string>(); return ((ogsData || []) as any[]).filter((o) => o.ogs_number && !seen.has(o.ogs_number) && seen.add(o.ogs_number)); })();
  const ogsSel = ((ogsData || []) as any[]).filter((o) => o.ogs_number === ogs);
  const enderecos = [...new Set(ogsSel.flatMap((o) => String(o.location_address || "").split(";").map((x) => x.trim()).filter(Boolean)))];

  const abrirEdicao = (h: any) => { setEditando(h); setOgs(h.ogs_number || (h.location_address === PATIO ? PATIO : "")); setLocal(h.location_address || ""); };
  const escolherOgs = (v: string) => {
    setOgs(v);
    if (v === PATIO) { setLocal(PATIO); return; }
    const ends = [...new Set(((ogsData || []) as any[]).filter((o) => o.ogs_number === v).flatMap((o) => String(o.location_address || "").split(";").map((x) => x.trim()).filter(Boolean)))];
    setLocal(ends.length === 1 ? ends[0] : "");
  };
  const salvarEdicao = async () => {
    if (!editando || !userId) return;
    if (!ogs || !local.trim()) { toast({ title: "Preencha OGS e local", variant: "destructive" }); return; }
    setSalvando(true);
    const cliente = ogs === PATIO ? null : (ogsSel[0]?.client_name || editando.client_name || null);
    const { data, error } = await (supabase as any).from("equipment_preop_checklists")
      .update({ ogs_number: ogs === PATIO ? null : ogs, client_name: cliente, location_address: local.trim() })
      .eq("id", editando.id).eq("created_by", userId).select("id");
    setSalvando(false);
    if (error || !data?.length) { toast({ title: "Não foi possível salvar", description: error?.message, variant: "destructive" }); return; }
    toast({ title: "Checklist atualizado" });
    setEditando(null); qc.invalidateQueries({ queryKey: ["meus-checklists-preop"] });
  };
  const confirmarAnulacao = async () => {
    if (!anulando) return;
    if (!motivo.trim()) { toast({ title: "Informe o motivo", variant: "destructive" }); return; }
    setSalvando(true);
    const { data, error } = await (supabase as any).rpc("anular_preop_checklist", { p_id: anulando.id, p_motivo: motivo.trim() });
    setSalvando(false);
    if (error || data !== true) { toast({ title: "Não foi possível anular", description: error?.message, variant: "destructive" }); return; }
    toast({ title: "Checklist anulado", description: "Você já pode fazer um novo para esta frota e turno." });
    setAnulando(null); setMotivo("");
    qc.invalidateQueries({ queryKey: ["meus-checklists-preop"] });
    qc.invalidateQueries({ queryKey: ["checklist-home-existente"] });
  };

  const { data: lista = [], isLoading } = useQuery({
    queryKey: ["meus-checklists-preop", userId],
    enabled: !!userId,
    queryFn: async () => {
      const ini = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10);
      const { data, error } = await (supabase as any).from("equipment_preop_checklists")
        .select("id, equipment_fleet, equipment_type, operator_name, date, period, submitted_at, ogs_number, client_name, location_address")
        .eq("created_by", userId).is("anulado_em", null).gte("date", ini).order("submitted_at", { ascending: false });
      if (error) throw error;
      return (data || []) as any[];
    },
  });

  const baixar = async (h: any) => {
    setGerando(h.id);
    try {
      const { data: ents } = await (supabase as any).from("equipment_preop_checklist_entries")
        .select("item_id, status, observation, photo_url").eq("preop_checklist_id", h.id);
      const ids = [...new Set((ents || []).map((e: any) => e.item_id))] as string[];
      const { data: items } = ids.length ? await (supabase as any).from("checklist_items_standard").select("id, item_name").in("id", ids) : { data: [] };
      const nomes: Record<string, string> = {};
      (items || []).forEach((i: any) => { nomes[i.id] = i.item_name; });
      const rows = (ents || []) as any[];
      await gerarChecklistPdf({
        frota: h.equipment_fleet, operador: h.operator_name || nome || "—", ogsNumber: h.ogs_number || "", clientName: h.client_name || "", local: h.location_address || "",
        usuarioNome: nome || h.operator_name || "—", data: h.date, submittedAt: h.submitted_at,
        totalItems: rows.length,
        okCount: rows.filter((e) => e.status === "ok").length,
        naoOkCount: rows.filter((e) => e.status === "nao_ok").length,
        naCount: rows.filter((e) => e.status === "na").length,
        entries: rows.map((e) => ({ itemName: nomes[e.item_id] || e.item_id, status: e.status, observation: e.observation, photoUrl: e.photo_url })),
      });
    } finally { setGerando(null); }
  };

  if (isLoading || lista.length === 0) return null;
  return (
    <div className="rdo-card space-y-2">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700">
        <ClipboardCheck className="w-4 h-4" /> Meus checklists (últimos 15 dias)
      </div>
      {lista.map((h) => (
        <div key={h.id} className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2">
          <div className="flex-1 min-w-0">
            <p className="font-display font-bold text-sm">{h.equipment_fleet} <span className="text-xs font-normal text-muted-foreground">{h.equipment_type}</span></p>
            <p className="text-[11px] text-muted-foreground">{fmt(h.date)} · {h.period === "noturno" ? "Noturno" : "Diurno"} · {h.ogs_number ? `OGS ${h.ogs_number} · ` : ""}enviado às {new Date(h.submitted_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}</p>
          </div>
          <Button size="icon" variant="ghost" onClick={() => abrirEdicao(h)} aria-label="Editar OGS e local"><Pencil className="w-4 h-4" /></Button>
          <Button size="icon" variant="ghost" onClick={() => { setMotivo(""); setAnulando(h); }} aria-label="Anular checklist" className="text-rose-600"><Ban className="w-4 h-4" /></Button>
          <Button size="sm" variant="outline" disabled={gerando === h.id} onClick={() => baixar(h)} className="gap-1.5 rounded-xl">
            {gerando === h.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />} PDF
          </Button>
        </div>
      ))}
      <Dialog open={!!editando} onOpenChange={(o) => !o && setEditando(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar {editando?.equipment_fleet} — OGS e local</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Para corrigir os itens marcados, anule este checklist e faça outro.</p>
            <Select value={ogs} onValueChange={escolherOgs}>
              <SelectTrigger><SelectValue placeholder="Selecione a OGS..." /></SelectTrigger>
              <SelectContent>
                <SelectItem value={PATIO}>🏠 {PATIO}</SelectItem>
                {ogsUnicas.map((o: any) => <SelectItem key={o.id} value={o.ogs_number}>{o.ogs_number} — {o.client_name}</SelectItem>)}
              </SelectContent>
            </Select>
            {enderecos.length > 1 && ogs !== PATIO ? (
              <Select value={local} onValueChange={setLocal}>
                <SelectTrigger><SelectValue placeholder="Selecione o local..." /></SelectTrigger>
                <SelectContent>{enderecos.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
              </Select>
            ) : <Input value={local} onChange={(e) => setLocal(e.target.value)} placeholder="Local da obra" />}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditando(null)}>Cancelar</Button>
            <Button onClick={salvarEdicao} disabled={salvando}>{salvando ? "Salvando..." : "Salvar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!anulando} onOpenChange={(o) => !o && setAnulando(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Anular checklist de {anulando?.equipment_fleet}?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{anulando && `${fmt(anulando.date)} · ${anulando.period === "noturno" ? "Noturno" : "Diurno"}. `}O checklist deixa de valer, mas fica guardado no histórico. Depois você pode fazer um novo para a mesma frota e turno.</p>
          <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (ex.: marquei item errado)" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAnulando(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmarAnulacao} disabled={salvando}>{salvando ? "Anulando..." : "Anular"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
