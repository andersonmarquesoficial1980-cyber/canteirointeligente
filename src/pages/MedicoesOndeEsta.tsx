/** WF Medições — Onde está cada equipamento locado. Rota: /medicoes/onde-esta */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, FileSpreadsheet, Loader2 } from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { currentCompanyId } from "@/config/company";
import { useDataDevolucao } from "@/hooks/useDataDevolucao";
import { useNavState } from "@/hooks/useNavState";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { gravarDevolucao } from "@/lib/devolucaoEquipamento";
import { dataBR, DIAS_EM_USO, hojeSaoPaulo, montarOndeEsta, type LinhaOndeEsta, type Situacao } from "@/lib/ondeEsta";
import { chaveFrota } from "@/lib/rdoKitCaminhao";

const db = supabase as any;
const SITUACOES: { id: Situacao; label: string; cor: string }[] = [
  { id: "em_uso", label: "Em uso", cor: "bg-green-100 text-green-900" },
  { id: "parado", label: `Sem uso há mais de ${DIAS_EM_USO} dias`, cor: "bg-amber-100 text-amber-900" },
  { id: "nunca", label: "Nunca lançado", cor: "bg-red-100 text-red-900" },
  { id: "sem_data", label: "Devolvido sem data", cor: "bg-red-100 text-red-900" },
  { id: "uso_apos", label: "Usado depois de devolvido", cor: "bg-red-100 text-red-900" },
  { id: "devolvido", label: "Devolvido", cor: "bg-slate-200 text-slate-800" },
];
const situacaoDe = (id: Situacao) => SITUACOES.find((s) => s.id === id)!;
const haDias = (n: number | null) => (n === null ? "" : n === 0 ? "hoje" : n === 1 ? "ontem" : `há ${n} dias`);
const diasAtras = (n: number) => new Date(Date.parse(`${hojeSaoPaulo()}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

async function carregar(companyId: string): Promise<LinhaOndeEsta[]> {
  const [eq, ap, lig] = await Promise.all([
    db.from("equipamentos").select("id,frota,tipo,nome,empresa_proprietaria,categoria_rdo,condicao,status,data_fim_locacao")
      .eq("company_id", companyId).eq("condicao", "TERCEIRO").order("frota"),
    db.rpc("equipamentos_ultimo_apontamento", { p_company_id: companyId }),
    db.from("rdo_equipamentos").select("frota,caminhao_frota,rdo_diarios!inner(data,company_id,status_validacao)")
      .not("caminhao_frota", "is", null).eq("rdo_diarios.company_id", companyId).neq("rdo_diarios.status_validacao", "rascunho")
      .gte("rdo_diarios.data", diasAtras(30)),
  ]);
  const erro = eq.error || ap.error || lig.error;
  if (erro) throw new Error(erro.message);
  return montarOndeEsta(eq.data || [], ap.data || [], (lig.data || []).map((l: any) => ({ frota: l.frota, caminhao: l.caminhao_frota, data: l.rdo_diarios.data })), hojeSaoPaulo());
}

type Dia = { id: string; data: string; obra: string; equipe: string; caminhao: string };
async function carregarDias(companyId: string, frota: string): Promise<Dia[]> {
  const { data, error } = await db.from("rdo_equipamentos").select("id,frota,caminhao_frota,rdo_diarios!inner(data,obra_nome,local,equipe,encarregado,company_id,status_validacao)")
    .ilike("frota", `%${frota}%`).eq("rdo_diarios.company_id", companyId).neq("rdo_diarios.status_validacao", "rascunho").gte("rdo_diarios.data", diasAtras(60));
  if (error) throw new Error(error.message);
  return (data || []).filter((l: any) => chaveFrota(l.frota) === chaveFrota(frota)).map((l: any) => ({
    id: l.id, data: l.rdo_diarios.data, obra: l.rdo_diarios.obra_nome || l.rdo_diarios.local || "Obra não informada",
    equipe: l.rdo_diarios.equipe || l.rdo_diarios.encarregado || "", caminhao: l.caminhao_frota || "",
  })).sort((a: Dia, b: Dia) => b.data.localeCompare(a.data));
}

function Dias({ companyId, frota }: { companyId: string; frota: string }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["onde-esta-dias", companyId, frota], queryFn: () => carregarDias(companyId, frota) });
  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando...</p>;
  if (error) return <p role="alert" className="text-sm text-destructive">Não foi possível carregar os dias.</p>;
  if (!data?.length) return <p className="text-sm text-muted-foreground">Nenhum RDO com ele nos últimos 60 dias.</p>;
  return (
    <ul className="max-h-72 divide-y divide-border overflow-y-auto text-sm">
      {data.map((d) => (
        <li key={d.id} className="py-2"><strong className="font-semibold tabular-nums">{dataBR(d.data)}</strong> · {d.obra}
          {(d.equipe || d.caminhao) && <span className="block text-muted-foreground">{[d.equipe, d.caminhao && `veio no ${d.caminhao}`].filter(Boolean).join(" · ")}</span>}
        </li>
      ))}
    </ul>
  );
}

export default function MedicoesOndeEsta() {
  const goBack = useSmartBack("/medicoes");
  const { toast } = useToast();
  const companyId = currentCompanyId() || "";
  const [busca, setBusca] = useNavState("OndeEsta.busca", "");
  const [empresa, setEmpresa] = useNavState("OndeEsta.empresa", "");
  const [porte, setPorte] = useNavState<"pequeno" | "todos">("OndeEsta.porte", "pequeno");
  const [situacao, setSituacao] = useNavState<Situacao | "">("OndeEsta.situacao", "");
  const [aberto, setAberto] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);
  const { pedir, dialogo } = useDataDevolucao();
  const { data: linhas = [], isLoading, error, refetch } = useQuery({
    queryKey: ["onde-esta", companyId], enabled: !!companyId, queryFn: () => carregar(companyId),
  });

  const doPorte = useMemo(() => linhas.filter((l) => porte === "todos" || l.pequenoPorte), [linhas, porte]);
  const empresas = useMemo(() => [...new Set(doPorte.map((l) => l.empresa).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")), [doPorte]);
  const base = useMemo(() => {
    const termo = busca.trim().toUpperCase();
    return doPorte.filter((l) => (!empresa || l.empresa === empresa)
      && (!termo || [l.frota, l.tipo, l.empresa, l.local, l.responsavel, l.equipes, l.caminhao].some((v) => v.toUpperCase().includes(termo))));
  }, [doPorte, empresa, busca]);
  const visiveis = situacao ? base.filter((l) => l.situacao === situacao) : base;

  const registrar = async (l: LinhaOndeEsta) => {
    const data = await pedir(l.frota, l.ultimaData);
    if (!data) return;
    setSalvando(l.id);
    try {
      await gravarDevolucao(db, [l.id], { status: "devolvido", data_fim_locacao: data });
      toast({ title: `${l.frota} devolvido em ${dataBR(data)}` });
      await refetch();
    } catch (e) {
      toast({ title: "Devolução não gravada", description: (e as Error).message, variant: "destructive" });
    } finally { setSalvando(null); }
  };

  const exportar = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ["Fornecedor", "Frota", "Tipo", "Situação", "Último lançamento", "Dias sem uso", "Obra / local", "Equipe", "Responsável", "Caminhão", "Devolvido em"],
      ...visiveis.map((l) => [l.empresa, l.frota, l.tipo, situacaoDe(l.situacao).label, l.ultimaData ? dataBR(l.ultimaData) : "", l.dias ?? "", l.local, l.equipes, l.responsavel, l.caminhao, l.dataDevolucao ? dataBR(l.dataDevolucao) : ""]),
    ]), "Onde está");
    XLSX.writeFile(wb, `Onde_esta_${hojeSaoPaulo()}.xlsx`);
  };

  const campo = "h-11 w-full rounded-lg border border-input bg-card px-3 text-sm";
  return (
    <div className="min-h-screen bg-page pb-10">
      <header className="flex items-center gap-3 bg-header-gradient px-4 py-4 text-primary-foreground lg:px-8">
        <button type="button" onClick={goBack} aria-label="Voltar" className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-white/15"><ArrowLeft className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1"><h1 className="text-xl font-semibold">Onde está</h1><p className="text-sm">Equipamentos locados pelo último lançamento</p></div>
        <Button type="button" variant="secondary" className="min-h-11 gap-2" disabled={!visiveis.length} onClick={exportar}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
      </header>
      <main className="mx-auto max-w-5xl space-y-4 p-4 lg:px-8">
        <div className="grid gap-3 sm:grid-cols-3">
          <Input aria-label="Buscar" placeholder="Frota, tipo, obra ou equipe" value={busca} onChange={(e) => setBusca(e.target.value)} className="h-11 bg-card" />
          <select aria-label="Fornecedor" value={empresa} onChange={(e) => setEmpresa(e.target.value)} className={campo}>
            <option value="">Todos os fornecedores</option>{[...new Set([...empresas, empresa].filter(Boolean))].map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
          <select aria-label="Porte" value={porte} onChange={(e) => setPorte(e.target.value as "pequeno" | "todos")} className={campo}>
            <option value="pequeno">Só pequeno porte</option><option value="todos">Todos os locados</option>
          </select>
        </div>
        <div role="group" aria-label="Filtrar por situação" className="flex flex-wrap gap-2">
          {[{ id: "" as const, label: "Todos" }, ...SITUACOES].map((s) => {
            const n = s.id ? base.filter((l) => l.situacao === s.id).length : base.length;
            if (!n && s.id && s.id !== situacao) return null;
            return <button key={s.id} type="button" aria-pressed={situacao === s.id} onClick={() => setSituacao(s.id)}
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${situacao === s.id ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card"}`}>{s.label} ({n})</button>;
          })}
        </div>
        {isLoading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando...</p>}
        {(error || !companyId) && <div role="alert" className="rounded-xl border border-destructive bg-card p-4 text-sm">Não foi possível carregar os equipamentos. <button type="button" className="font-semibold underline" onClick={() => refetch()}>Tentar de novo</button></div>}
        {!isLoading && !error && companyId && !visiveis.length && <p className="rounded-xl border border-border bg-card p-6 text-center text-sm">Nenhum equipamento com estes filtros.</p>}
        <ul className="space-y-3">
          {visiveis.map((l) => (
            <li key={l.id} aria-label={l.frota} className="space-y-3 rounded-xl border border-input bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><h2 className="break-words font-bold">{l.frota}</h2><p className="text-sm text-muted-foreground">{[l.tipo, l.empresa].filter(Boolean).join(" · ")}</p></div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${situacaoDe(l.situacao).cor}`}>{situacaoDe(l.situacao).label}</span>
              </div>
              <div className="text-sm">
                {l.ultimaData ? <>
                  <p><strong className="font-semibold">{l.local || "Local não informado"}</strong></p>
                  <p className="text-muted-foreground">{[`${dataBR(l.ultimaData)}, ${haDias(l.dias)}`, l.equipes, l.responsavel, l.caminhao && `veio no ${l.caminhao}`].filter(Boolean).join(" · ")}</p>
                </> : <p>Nenhum lançamento em RDO ou diário.</p>}
                {l.dataDevolucao && <p className="mt-1">Devolvido em <strong className="font-semibold">{dataBR(l.dataDevolucao)}</strong></p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="min-h-11" aria-expanded={aberto === l.id} onClick={() => setAberto(aberto === l.id ? null : l.id)}>{aberto === l.id ? "Fechar dias" : "Ver dias em obra"}</Button>
                {l.situacao !== "devolvido" && <Button type="button" variant="outline" className="min-h-11" disabled={salvando === l.id} onClick={() => registrar(l)}>
                  {salvando === l.id ? "Salvando..." : l.situacao === "sem_data" ? "Informar data de devolução" : l.situacao === "uso_apos" ? "Corrigir data" : "Registrar devolução"}
                </Button>}
              </div>
              {aberto === l.id && <Dias companyId={companyId} frota={l.frota} />}
            </li>
          ))}
        </ul>
      </main>
      {dialogo}
    </div>
  );
}
