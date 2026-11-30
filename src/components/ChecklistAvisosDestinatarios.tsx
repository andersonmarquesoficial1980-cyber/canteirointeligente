import { useEffect, useState } from "react";
import { Trash2, Plus, Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useUserProfile } from "@/hooks/useUserProfile";

type Dest = { id: string; nome: string; whatsapp: string | null; email: string | null; via_whatsapp: boolean; via_email: boolean; ativo: boolean };

/** Quem recebe o resumo diário (07:30) de checklists por WhatsApp e/ou e-mail. */
export default function ChecklistAvisosDestinatarios() {
  const { toast } = useToast();
  const { profile } = useUserProfile();
  const [lista, setLista] = useState<Dest[]>([]);
  const [nome, setNome] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [salvando, setSalvando] = useState(false);
  const db = supabase as any;

  const carregar = async () => {
    const { data } = await db.from("checklist_avisos_destinatarios").select("*").order("nome");
    setLista((data || []) as Dest[]);
  };
  useEffect(() => { carregar(); }, []);

  const adicionar = async () => {
    const wa = whatsapp.replace(/\D/g, "");
    if (!nome.trim() || (!wa && !email.trim())) { toast({ title: "Informe nome e WhatsApp ou e-mail", variant: "destructive" }); return; }
    if (wa && (wa.length < 10 || wa.length > 13)) { toast({ title: "WhatsApp inválido", description: "Use DDD + número, ex.: 11999998888", variant: "destructive" }); return; }
    setSalvando(true);
    const { error } = await db.from("checklist_avisos_destinatarios").insert({
      company_id: profile?.company_id, nome: nome.trim(),
      whatsapp: wa ? (wa.startsWith("55") ? wa : `55${wa}`) : null, email: email.trim() || null,
      via_whatsapp: !!wa, via_email: !!email.trim(),
    });
    setSalvando(false);
    if (error) { toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); return; }
    setNome(""); setWhatsapp(""); setEmail(""); carregar();
  };
  const remover = async (id: string) => { await db.from("checklist_avisos_destinatarios").delete().eq("id", id); carregar(); };

  return (
    <div className="rdo-card space-y-3">
      <p className="flex items-center gap-2 text-sm font-bold"><Bell className="w-4 h-4" /> Aviso diário (07:30) — quem recebe</p>
      <p className="text-[11px] text-muted-foreground">Resumo de ontem: operaram sem checklist, fora do prazo e NÃO CONFORME abertos. Só é enviado se houver pendência.</p>
      {lista.map((d) => (
        <div key={d.id} className="flex items-center justify-between gap-2 text-xs border-b pb-1">
          <span><b>{d.nome}</b> {d.whatsapp && `• WhatsApp ${d.whatsapp}`} {d.email && `• ${d.email}`}</span>
          <button onClick={() => remover(d.id)} className="text-red-600" aria-label="Remover"><Trash2 className="w-4 h-4" /></button>
        </div>
      ))}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <Input placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
        <Input placeholder="WhatsApp (DDD+número)" inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
        <Input placeholder="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button onClick={adicionar} disabled={salvando}><Plus className="w-4 h-4 mr-1" />Adicionar</Button>
      </div>
    </div>
  );
}
