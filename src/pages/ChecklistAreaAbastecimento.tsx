import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Moon, Sun } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useToast } from "@/hooks/use-toast";
import { usePodeChecklistArea } from "@/hooks/useIsLubrificador";
import ChecklistSection, { type ChecklistResult } from "@/components/equipment/ChecklistSection";

const TZ = "America/Sao_Paulo";
export const AREA_ABASTECIMENTO_ITEMS_TYPE = "Área de Abastecimento";

function agoraSP() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value || "00";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, hour: Number(g("hour")) % 24 };
}
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Checklist da Área de Abastecimento (local/pista), separado do checklist de equipamento. Não bloqueia operação. */
export default function ChecklistAreaAbastecimento() {
  const goBack = useSmartBack("/checklist");
  const { toast } = useToast();
  const { session } = useAuth();
  const { profile } = useUserProfile();
  const companyId = profile?.company_id || null;
  const { pode: isLubrificador, loading: loadingLub } = usePodeChecklistArea();

  const now = useMemo(agoraSP, []);
  const [period, setPeriod] = useState<"diurno" | "noturno">(now.hour >= 16 || now.hour < 5 ? "noturno" : "diurno");
  const date = period === "noturno" && now.hour < 5 ? addDays(now.date, -1) : now.date;

  const [results, setResults] = useState<ChecklistResult[]>([]);
  const [statusFinal, setStatusFinal] = useState<"" | "conforme" | "nao_conforme">("");
  const [enviando, setEnviando] = useState(false);

  const { data: existente, refetch } = useQuery({
    queryKey: ["area-abast-checklist-existente", companyId, date, period],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await (supabase as any).from("abastecimento_area_checklists")
        .select("id, submitted_at").eq("company_id", companyId).eq("date", date).eq("period", period).maybeSingle();
      return data as { id: string; submitted_at: string } | null;
    },
  });

  const enviar = async () => {
    if (!session?.user?.id || !companyId) return;
    setEnviando(true);
    try {
      const valid = results.filter((r) => r.status != null && ["ok", "nao_ok", "na"].includes(r.status));
      if (valid.length === 0) { toast({ title: "Checklist vazio", description: "Marque os itens antes de enviar.", variant: "destructive" }); return; }
      if (valid.some((r) => r.status === "nao_ok" && !r.photoFile)) {
        toast({ title: "Foto obrigatória", description: "Todo item NÃO CONFORME exige foto.", variant: "destructive" }); return;
      }
      // INSERT (sem upsert): horário de envio é do servidor e o checklist não é sobrescrito.
      const { data: header, error: hErr } = await (supabase as any).from("abastecimento_area_checklists").insert({
        company_id: companyId, date, period, responsavel_name: profile?.nome_completo || null,
        status_final: statusFinal || null, created_by: session.user.id,
      }).select("id").single();
      if (hErr) {
        if ((hErr as any).code === "23505") { toast({ title: "Checklist já enviado", description: "A área já tem checklist neste turno.", variant: "destructive" }); refetch(); return; }
        throw hErr;
      }
      try {
        const rows: any[] = [];
        for (const r of valid) {
          let photoUrl: string | null = null;
          if (r.photoFile) {
            const path = `checklist/area-abastecimento/${header.id}/${r.itemId}_${Date.now()}.jpg`;
            const { error: upErr } = await supabase.storage.from("checklist-fotos").upload(path, r.photoFile, { contentType: "image/jpeg", upsert: true });
            if (upErr) throw new Error("Falha ao enviar foto: " + upErr.message);
            photoUrl = supabase.storage.from("checklist-fotos").getPublicUrl(path).data.publicUrl;
          }
          rows.push({ area_checklist_id: header.id, item_id: r.itemId, status: r.status, observation: r.observation || null, photo_url: photoUrl });
        }
        const { error: eErr } = await (supabase as any).from("abastecimento_area_checklist_entries").insert(rows);
        if (eErr) throw new Error("Falha ao salvar itens: " + eErr.message);
      } catch (inner) {
        // Não deixa cabeçalho sem itens
        await (supabase as any).from("abastecimento_area_checklists").delete().eq("id", header.id);
        throw inner;
      }
      toast({ title: "Checklist enviado", description: `Área de Abastecimento — ${period}` });
      setResults([]);
      setStatusFinal("");
      refetch();
    } catch (e: any) {
      console.error("[ChecklistAreaAbastecimento]", e);
      toast({ title: "Erro ao enviar checklist", description: e?.message || "Tente novamente.", variant: "destructive" });
    } finally {
      setEnviando(false);
    }
  };

  const horaEnvio = existente ? new Date(existente.submitted_at).toLocaleString("pt-BR", { timeZone: TZ }) : null;

  if (loadingLub) return <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">Carregando…</div>;
  if (!isLubrificador) {
    return (
      <div className="min-h-screen bg-[hsl(210_20%_98%)]">
        <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
          <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
          <p className="font-display font-extrabold text-sm text-primary-foreground">Checklist — Área de Abastecimento</p>
        </header>
        <div className="max-w-xl mx-auto px-4 py-6">
          <div className="rdo-card text-sm">Este checklist é feito pelos lubrificadores e pela administração.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[hsl(210_20%_98%)]">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">Checklist — Área de Abastecimento</p>
          <p className="text-[11px] text-primary-foreground/80">Verificação do local de abastecimento. Não bloqueia a operação.</p>
        </div>
      </header>

      <div className="max-w-xl mx-auto px-4 py-4 space-y-4">
        <div className="rdo-card space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(["diurno", "noturno"] as const).map((p) => (
              <button key={p} onClick={() => setPeriod(p)}
                className={`h-11 rounded-xl border font-display font-bold text-sm flex items-center justify-center gap-2 ${period === p ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>
                {p === "diurno" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}{p === "diurno" ? "Diurno" : "Noturno"}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Data: {date.split("-").reverse().join("/")} · Responsável: {profile?.nome_completo || "—"}. O horário de envio é registrado pelo servidor.
          </p>
        </div>

        {existente && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
            <div>
              <p className="text-sm font-bold text-emerald-600">Checklist da Área de Abastecimento já enviado neste turno</p>
              <p className="text-[11px] text-muted-foreground">{horaEnvio}</p>
            </div>
          </div>
        )}

        {!existente && (
          <div className="rdo-card space-y-4">
            <ChecklistSection
              equipmentType={AREA_ABASTECIMENTO_ITEMS_TYPE}
              results={results}
              onChange={setResults}
              showEnviarButton
              onEnviarChecklist={enviar}
              enviando={enviando}
            />
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase text-muted-foreground">Status final (opcional · definido por quem preenche)</p>
              <div className="grid grid-cols-2 gap-2">
                {([["conforme", "✔ CONFORME"], ["nao_conforme", "✖ NÃO CONFORME"]] as const).map(([v, l]) => (
                  <button key={v} onClick={() => setStatusFinal(statusFinal === v ? "" : v)}
                    className={`h-10 rounded-xl border text-xs font-display font-bold ${statusFinal === v ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>{l}</button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
