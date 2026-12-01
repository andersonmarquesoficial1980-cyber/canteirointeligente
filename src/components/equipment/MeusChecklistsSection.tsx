import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, FileDown, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { gerarChecklistPdf } from "@/lib/checklistPdf";

const fmt = (d: string) => d.split("-").reverse().join("/");

/** Checklists pré-op feitos pelo próprio usuário (últimos 15 dias) com PDF para enviar ao cliente. */
export default function MeusChecklistsSection({ userId, nome }: { userId: string | null; nome?: string | null }) {
  const [gerando, setGerando] = useState<string | null>(null);
  const { data: lista = [], isLoading } = useQuery({
    queryKey: ["meus-checklists-preop", userId],
    enabled: !!userId,
    queryFn: async () => {
      const ini = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10);
      const { data, error } = await (supabase as any).from("equipment_preop_checklists")
        .select("id, equipment_fleet, equipment_type, operator_name, date, period, submitted_at, ogs_number, client_name, location_address")
        .eq("created_by", userId).gte("date", ini).order("submitted_at", { ascending: false });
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
          <Button size="sm" variant="outline" disabled={gerando === h.id} onClick={() => baixar(h)} className="gap-1.5 rounded-xl">
            {gerando === h.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />} PDF
          </Button>
        </div>
      ))}
    </div>
  );
}
