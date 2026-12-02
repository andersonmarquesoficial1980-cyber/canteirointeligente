import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { supabase } from "@/integrations/supabase/client";
import { ArrowLeft, ChevronRight, Loader2, Plus } from "lucide-react";

interface Item {
  id: string; ogs_number: string | null; data: string; status: string; rodovia: string | null; faixa: string | null;
  sentido: string | null; equipe: string | null; status_dia: string | null; qtd_planejada_cp: number | null; km_referencia: string | null; resultado: string | null;
  qtd_cps: number | null; qtd_pendulos: number | null; qtd_mancha_areia: number | null;
}

export default function EngRdoEnsaiosCPHistorico() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/engenharia");
  const [itens, setItens] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const { data: profile } = await (supabase as any).from("profiles").select("company_id").eq("user_id", user?.id).single();
      const { data, error } = await (supabase as any).from("rdo_ensaios_cp")
        .select("id, ogs_number, data, status, rodovia, faixa, sentido, equipe, status_dia, qtd_planejada_cp, km_referencia, resultado, qtd_cps, qtd_pendulos, qtd_mancha_areia")
        .eq("company_id", profile?.company_id).order("data", { ascending: false }).limit(200);
      if (error) setErro(error.message);
      setItens(data || []);
      setLoading(false);
    })();
  }, []);

  const resBadge = (r: string | null) => r === "aprovado"
    ? <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">Aprovado</span>
    : r === "reprovado"
      ? <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">Reprovado</span>
      : null;

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-4 pb-24">
      <div className="flex items-center gap-3">
        <button onClick={goBack} className="p-2 rounded-lg hover:bg-muted" aria-label="Voltar"><ArrowLeft className="w-5 h-5" /></button>
        <h1 className="text-lg font-bold flex-1">RDOs de Ensaios de CP</h1>
        <button onClick={() => navigate("/engenharia/ensaios-cp")} className="flex items-center gap-1 text-sm font-semibold text-primary"><Plus className="w-4 h-4" /> Novo</button>
      </div>
      {erro && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
      {loading ? <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin" /></div>
        : itens.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum RDO de ensaios lançado.</p>
        : itens.map(r => (
          <button key={r.id} onClick={() => navigate(`/engenharia/ensaios-cp/${r.id}`)}
            className="w-full flex items-center gap-3 p-4 rounded-2xl bg-white border border-border shadow-sm text-left">
            <div className="flex-1 space-y-1">
              <p className="text-sm font-semibold">
                OGS {r.ogs_number ?? "—"} · {new Date(r.data + "T12:00:00").toLocaleDateString("pt-BR")}
              </p>
              <p className="text-xs text-muted-foreground">
                {[r.equipe, r.rodovia, r.faixa && `Faixa ${r.faixa}`, r.sentido, r.km_referencia && `Km ${r.km_referencia}`].filter(Boolean).join(" · ") || "—"}
              </p>
              <p className="text-xs text-muted-foreground">
                {r.status_dia && r.status_dia !== "Trabalhou" ? r.status_dia : `${r.qtd_cps ?? 0}${r.qtd_planejada_cp ? `/${r.qtd_planejada_cp}` : ""} CP(s) · ${r.qtd_pendulos ?? 0} pêndulo(s) · ${r.qtd_mancha_areia ?? 0} mancha(s) de areia`}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              {resBadge(r.resultado)}
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${r.status === "enviado" ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"}`}>
                {r.status === "enviado" ? "Enviado" : "Rascunho"}
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          </button>
        ))}
    </div>
  );
}
