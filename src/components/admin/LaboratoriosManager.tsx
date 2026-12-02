import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, FlaskConical } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface Lab { id: string; nome: string; ativo: boolean }

/** Cadastro de laboratórios usados no RDO de Ensaios de CP (WF Engenharia). */
export default function LaboratoriosManager() {
  const { toast } = useToast();
  const [labs, setLabs] = useState<Lab[]>([]);
  const [loading, setLoading] = useState(true);
  const [nome, setNome] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function load() {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { data: profile } = await (supabase as any).from("profiles").select("company_id").eq("user_id", user?.id).single();
    const { data, error } = await (supabase as any).from("ci_laboratorios").select("id, nome, ativo")
      .eq("company_id", profile?.company_id).order("nome");
    if (error) toast({ title: "Erro ao carregar laboratórios", description: error.message, variant: "destructive" });
    setLabs(data || []);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function adicionar() {
    const n = nome.trim();
    if (!n) return;
    if (labs.some(l => l.nome.toLowerCase() === n.toLowerCase())) { toast({ title: "Laboratório já cadastrado", variant: "destructive" }); return; }
    setSalvando(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { data: profile } = await (supabase as any).from("profiles").select("company_id").eq("user_id", user?.id).single();
    const { error } = await (supabase as any).from("ci_laboratorios").insert({ company_id: profile?.company_id, nome: n });
    setSalvando(false);
    if (error) { toast({ title: "Erro ao adicionar", description: error.message, variant: "destructive" }); return; }
    setNome("");
    toast({ title: "Laboratório adicionado" });
    load();
  }

  async function alternar(l: Lab) {
    const { error } = await (supabase as any).from("ci_laboratorios").update({ ativo: !l.ativo }).eq("id", l.id);
    if (error) { toast({ title: "Erro ao atualizar", description: error.message, variant: "destructive" }); return; }
    setLabs(p => p.map(x => x.id === l.id ? { ...x, ativo: !x.ativo } : x));
  }

  async function excluir(l: Lab) {
    if (!window.confirm(`Excluir o laboratório ${l.nome}? RDOs já lançados mantêm o nome.`)) return;
    const { error } = await (supabase as any).from("ci_laboratorios").delete().eq("id", l.id);
    if (error) { toast({ title: "Erro ao excluir", description: error.message, variant: "destructive" }); return; }
    setLabs(p => p.filter(x => x.id !== l.id));
  }

  return (
    <div className="space-y-4 max-w-xl">
      <div className="flex items-center gap-2"><FlaskConical className="w-5 h-5 text-primary" /><h2 className="text-lg font-bold">Laboratórios</h2></div>
      <p className="text-sm text-muted-foreground">Laboratórios que aparecem para seleção no RDO de Ensaios de CP (WF Engenharia). Desativar esconde da lista sem apagar o histórico.</p>
      <div className="flex gap-2">
        <input value={nome} onChange={e => setNome(e.target.value)} onKeyDown={e => e.key === "Enter" && adicionar()} placeholder="Nome do laboratório"
          className="flex-1 h-10 rounded-lg border border-border bg-background px-3 text-sm" />
        <button type="button" onClick={adicionar} disabled={salvando || !nome.trim()}
          className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-semibold flex items-center gap-1 disabled:opacity-50"><Plus className="w-4 h-4" /> Adicionar</button>
      </div>
      {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : labs.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum laboratório cadastrado.</p> : (
        <ul className="space-y-2">
          {labs.map(l => (
            <li key={l.id} className="flex items-center gap-3 rounded-xl border border-border bg-white p-3">
              <span className={`flex-1 text-sm font-semibold ${l.ativo ? "" : "text-muted-foreground line-through"}`}>{l.nome}</span>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={l.ativo} onChange={() => alternar(l)} /> Ativo</label>
              <button type="button" onClick={() => excluir(l)} className="text-red-600 p-1" aria-label={`Excluir ${l.nome}`}><Trash2 className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
