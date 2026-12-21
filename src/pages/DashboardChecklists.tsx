/**
 * WF Dashboards — Checklists
 * Todos os checklists feitos no Workflux: pré-operação de equipamentos, Comboio, Área de Abastecimento e inspeções SST.
 * Rota: /dashboards/checklists. Cobertura por diário e PDF/foto de cada checklist ficam em WF Relatórios → Checklist Pré-Operação.
 */
import { useNavState } from "@/hooks/useNavState";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronDown, ChevronRight, Download, Loader2 } from "lucide-react";
import { StorageImage } from "@/components/StorageMedia";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ExportButton } from "@/components/ui/export-button";
import { Grafico, Kpi } from "@/components/dashboards/DashKit";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSmartBack } from "@/hooks/useSmartBack";
import { fmtNum } from "@/lib/fmt";
import { addDias, fmtData, hojeSP } from "@/lib/combustivelDados";
import {
  ORIGENS_CHK, ORIGEM_CHK_COR, ORIGEM_CHK_LABEL, carregarChecklists, carregarItensChecklist, comNc, porDiaOrigem, porOrigemResultado, resumoChk, topItensNc, topRefNc,
  type ChecklistLinha, type DetalheChecklist, type OrigemChecklist,
} from "@/lib/checklistsDash";

const LIMITE_TABELA = 300;

function Barras({ dados }: { dados: { nome: string; qtd: number }[] }) {
  if (dados.length === 0) return <p className="text-xs text-muted-foreground">Sem dados no período.</p>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={dados} layout="vertical" margin={{ left: 20 }}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="nome" width={150} tick={{ fontSize: 10 }} />
        <Tooltip /><Bar dataKey="qtd" name="Não conformidades" fill="#dc2626" />
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function DashboardChecklists() {
  const goBack = useSmartBack("/dashboards");
  const navigate = useNavigate();
  const { profile } = useUserProfile();
  const companyId = (profile as any)?.company_id || null;

  const hoje = hojeSP();
  const [ini, setIni] = useNavState("DashboardChecklists.ini", `${hoje.slice(0, 8)}01`);
  const [fim, setFim] = useNavState("DashboardChecklists.fim", hoje);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<ChecklistLinha[]>([]);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [origem, setOrigem] = useNavState<"" | OrigemChecklist>("DashboardChecklists.origem", "");
  const [resultado, setResultado] = useNavState<"" | "nc" | "ok">("DashboardChecklists.resultado", "");
  const [busca, setBusca] = useNavState("DashboardChecklists.busca", "");
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [detalhes, setDetalhes] = useState<Record<string, DetalheChecklist | "carregando" | "erro">>({});

  const alternar = (l: ChecklistLinha) => {
    setAbertos((prev) => { const n = new Set(prev); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; });
    if (detalhes[l.id] && detalhes[l.id] !== "erro") return;
    setDetalhes((d) => ({ ...d, [l.id]: "carregando" }));
    carregarItensChecklist(l)
      .then((r) => setDetalhes((d) => ({ ...d, [l.id]: r })))
      .catch((e) => { console.error("[DashboardChecklists] itens", e); setDetalhes((d) => ({ ...d, [l.id]: "erro" })); });
  };

  const carregar = useCallback(async () => {
    if (!companyId || !ini || !fim) return;
    setLoading(true); setErro(null);
    try {
      const r = await carregarChecklists(companyId, ini, fim);
      setLinhas(r.linhas); setNomes(r.nomesItens);
    } catch (e: any) {
      console.error("[DashboardChecklists]", e);
      setErro(e?.message || "Falha ao carregar os checklists.");
    } finally { setLoading(false); }
  }, [companyId, ini, fim]);
  useEffect(() => { void carregar(); }, [carregar]);

  const preset = (dias: number | "mes" | "ano") => {
    setFim(hoje);
    setIni(dias === "mes" ? `${hoje.slice(0, 8)}01` : dias === "ano" ? `${hoje.slice(0, 4)}-01-01` : addDias(hoje, -dias));
  };

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return linhas.filter((l) =>
      (!origem || l.origem === origem)
      && (!resultado || (resultado === "nc" ? comNc(l) : !comNc(l)))
      && (!q || [l.ref, l.responsavel, l.ogs, l.tipo].some((x) => (x || "").toLowerCase().includes(q))));
  }, [linhas, origem, resultado, busca]);

  const r = useMemo(() => resumoChk(filtradas), [filtradas]);
  const dia = useMemo(() => porDiaOrigem(filtradas).map((d) => ({ ...d, data: fmtData(String(d.data)).slice(0, 5) })), [filtradas]);
  const porOrigem = useMemo(() => porOrigemResultado(filtradas), [filtradas]);
  const itens = useMemo(() => topItensNc(filtradas, nomes), [filtradas, nomes]);
  const refs = useMemo(() => topRefNc(filtradas), [filtradas]);
  const origensComDado = ORIGENS_CHK.filter((o) => filtradas.some((l) => l.origem === o));

  function exportarCsv() {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const cab = ["Data", "Origem", "Turno", "Equipamento / Referência", "Responsável", "OGS", "Itens", "Conformes", "Não conformes", "N/A", "Resultado"];
    const rows = filtradas.map((l) => [fmtData(l.data), ORIGEM_CHK_LABEL[l.origem], l.turno, l.ref, l.responsavel, l.ogs, String(l.total), String(l.ok), String(l.nc), String(l.na), comNc(l) ? "NÃO CONFORME" : "CONFORME"]);
    const csv = "\uFEFF" + [cab, ...rows].map((x) => x.map(esc).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `checklists_${ini}_${fim}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">Dashboard Checklists</p>
          <p className="text-[11px] text-primary-foreground/80">Todos os checklists do Workflux: equipamentos, Comboio, Área de Abastecimento e SST</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate("/relatorios/checklist")}>Detalhe, fotos e PDF →</Button>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-card border rounded-2xl p-3 flex flex-wrap items-end gap-2">
          <div><span className="rdo-label">De</span><Input type="date" value={ini} onChange={(e) => setIni(e.target.value)} className="h-10 rounded-xl" /></div>
          <div><span className="rdo-label">Até</span><Input type="date" value={fim} onChange={(e) => setFim(e.target.value)} className="h-10 rounded-xl" /></div>
          {([["Mês atual", "mes"], ["30 dias", 30], ["90 dias", 90], ["Ano", "ano"]] as const).map(([l, v]) => <Button key={l} variant="outline" size="sm" onClick={() => preset(v as any)}>{l}</Button>)}
          <div className="min-w-[180px]"><span className="rdo-label">Origem</span>
            <select value={origem} onChange={(e) => setOrigem(e.target.value as any)} aria-label="Origem" className="w-full h-10 rounded-xl border bg-background px-2 text-sm">
              <option value="">Todas</option>{ORIGENS_CHK.map((o) => <option key={o} value={o}>{ORIGEM_CHK_LABEL[o]}</option>)}
            </select>
          </div>
          <div className="min-w-[150px]"><span className="rdo-label">Resultado</span>
            <select value={resultado} onChange={(e) => setResultado(e.target.value as any)} aria-label="Resultado" className="w-full h-10 rounded-xl border bg-background px-2 text-sm">
              <option value="">Todos</option><option value="nc">Com não conformidade</option><option value="ok">Conformes</option>
            </select>
          </div>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        </div>
        {erro && <p className="text-sm text-red-600 font-semibold">Erro ao carregar: {erro}</p>}

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          <Kpi titulo="Checklists no período" valor={fmtNum(r.total, 0)} />
          <Kpi titulo="Conformes" valor={fmtNum(r.conformes, 0)} destaque="ok" />
          <Kpi titulo="Com não conformidade" valor={fmtNum(r.comNc, 0)} destaque={r.comNc ? "alerta" : undefined} />
          <Kpi titulo="% com não conformidade" valor={`${fmtNum(r.pctNc, 1)}%`} />
          <Kpi titulo="Itens não conformes" valor={fmtNum(r.itensNc, 0)} />
          <Kpi titulo="Equipamentos checados" valor={fmtNum(r.equipamentos, 0)} sub="Pré-operação + Comboio" />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {ORIGENS_CHK.map((o) => {
            const l = filtradas.filter((x) => x.origem === o);
            return <Kpi key={o} titulo={ORIGEM_CHK_LABEL[o]} valor={fmtNum(l.length, 0)} sub={`${l.filter(comNc).length} com não conformidade`} />;
          })}
        </div>

        <div className="grid md:grid-cols-2 gap-3">
          <Grafico titulo="Checklists por dia e origem">
            {dia.length === 0 ? <p className="text-xs text-muted-foreground">Sem dados no período.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dia}>
                  <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="data" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} /><Tooltip /><Legend />
                  {origensComDado.map((o) => <Bar key={o} dataKey={o} name={ORIGEM_CHK_LABEL[o]} stackId="a" fill={ORIGEM_CHK_COR[o]} />)}
                </BarChart>
              </ResponsiveContainer>
            )}
          </Grafico>
          <Grafico titulo="Conformes × não conformes por origem">
            {porOrigem.length === 0 ? <p className="text-xs text-muted-foreground">Sem dados no período.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={porOrigem}>
                  <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="nome" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} /><Tooltip /><Legend />
                  <Bar dataKey="conformes" name="Conformes" stackId="r" fill="#16a34a" /><Bar dataKey="naoConformes" name="Com não conformidade" stackId="r" fill="#dc2626" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Grafico>
          <Grafico titulo="Itens mais reprovados (não conforme)"><Barras dados={itens} /></Grafico>
          <Grafico titulo="Equipamentos / locais com mais não conformidades"><Barras dados={refs} /></Grafico>
        </div>

        <div className="bg-card border rounded-2xl p-3 space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1"><span className="rdo-label">Buscar</span><Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="equipamento, responsável, OGS…" className="h-10" /></div>
            <ExportButton variant="outline" size="sm" className="gap-2" disabled={filtradas.length === 0} onClick={exportarCsv}><Download className="w-4 h-4" /> CSV</ExportButton>
          </div>
          <p className="text-xs text-operational-neutral">{filtradas.length} checklist(s) · {fmtData(ini)} a {fmtData(fim)}{filtradas.length > LIMITE_TABELA ? ` · mostrando os ${LIMITE_TABELA} mais recentes (o CSV traz todos)` : ""}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-muted-foreground"><th className="pr-3 pb-1">Data</th><th className="pr-3">Origem</th><th className="pr-3">Turno</th><th className="pr-3">Equipamento / Referência</th><th className="pr-3">Responsável</th><th className="pr-3">OGS</th><th className="pr-3">Itens</th><th>Resultado</th></tr></thead>
              <tbody>
                {filtradas.slice(0, LIMITE_TABELA).map((l) => {
                  const aberto = abertos.has(l.id);
                  const det = detalhes[l.id];
                  return (
                    <Fragment key={l.id}>
                      <tr className="border-t cursor-pointer hover:bg-muted/40" onClick={() => alternar(l)}>
                        <td className="pr-3 py-1 whitespace-nowrap">{fmtData(l.data)}</td>
                        <td className="pr-3 whitespace-nowrap">{ORIGEM_CHK_LABEL[l.origem]}</td>
                        <td className="pr-3">{l.turno}</td>
                        <td className="pr-3 whitespace-nowrap">
                          <button type="button" aria-expanded={aberto} aria-label={`${aberto ? "Recolher" : "Expandir"} itens de ${l.ref}`} onClick={(e) => { e.stopPropagation(); alternar(l); }}
                            className="inline-flex items-center gap-1 font-semibold hover:underline">
                            {aberto ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}{l.ref}
                          </button>
                        </td>
                        <td className="pr-3 whitespace-nowrap">{l.responsavel}</td>
                        <td className="pr-3">{l.ogs || "—"}</td>
                        <td className="pr-3 whitespace-nowrap">{l.origem === "sst" ? "—" : `${l.ok} ok · ${l.nc} NC · ${l.na} N/A`}</td>
                        <td className={`font-semibold ${comNc(l) ? "text-red-600" : "text-green-700"}`}>{comNc(l) ? "NÃO CONFORME" : "CONFORME"}</td>
                      </tr>
                      {aberto && (
                        <tr className="bg-muted/30">
                          <td colSpan={8} className="px-3 py-2">
                            {det === "carregando" || det === undefined ? <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando itens…</p>
                              : det === "erro" ? <p className="text-xs text-red-600">Não foi possível carregar os itens. Clique na linha para tentar de novo.</p>
                              : det.texto !== undefined ? <p className="text-xs whitespace-pre-wrap">{det.texto}</p>
                              : det.itens.length === 0 ? <p className="text-xs text-muted-foreground">Este checklist não tem itens registrados.</p>
                              : (
                                <ul className="grid md:grid-cols-2 gap-x-6 gap-y-1" aria-label={`Itens do checklist de ${l.ref}`}>
                                  {det.itens.map((it, k) => (
                                    <li key={k} className={`text-xs rounded-lg px-2 py-1 ${it.status === "nao_ok" ? "bg-red-50 border border-red-200" : ""}`}>
                                      <div className="flex items-start gap-2">
                                        <span className={`shrink-0 font-bold w-14 ${it.status === "nao_ok" ? "text-red-600" : it.status === "ok" ? "text-green-700" : "text-operational-neutral"}`}>
                                          {it.status === "nao_ok" ? "NÃO CONF." : it.status === "ok" ? "OK" : "N/A"}
                                        </span>
                                        <span className="flex-1">{it.itemName}</span>
                                      </div>
                                      {it.status === "nao_ok" && (it.observation || it.photoUrl) && (
                                        <div className="pl-16 mt-1 space-y-1">
                                          {it.observation && <p className="italic text-muted-foreground">{it.observation}</p>}
                                          {it.photoUrl && <StorageImage src={it.photoUrl} alt="Foto da não conformidade" className="w-24 h-24 object-cover rounded-lg border cursor-pointer hover:opacity-80" onClick={(ev) => window.open(ev.currentTarget.src, "_blank", "noopener,noreferrer")} />}
                                        </div>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {filtradas.length === 0 && !loading && <p className="text-xs text-muted-foreground py-2">Nenhum checklist encontrado.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
