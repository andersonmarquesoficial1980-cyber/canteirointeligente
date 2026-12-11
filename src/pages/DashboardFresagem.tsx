/**
 * WF Dashboards — Fresagem (grupo Obras).
 * Produção das fresadoras por equipamento e por obra, espessuras e volumes, troca de bits, diesel e conferência RDO × diário.
 * Rota: /dashboards/fresagem. A conferência linha a linha fica em WF Relatórios → Produção de Fresagem.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Grafico, Kpi } from "@/components/dashboards/DashKit";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useUserProfile } from "@/hooks/useUserProfile";
import { addDias, fmtData, hojeSP } from "@/lib/combustivelDados";
import { normFrota } from "@/lib/fresagemConferencia";
import { carregarFresagem, type DadosFresagem } from "@/lib/fresagemDados";
import {
  dieselPorDia,
  filtrarFresagem,
  porEspessura,
  porFresadora,
  porObra,
  resumoFresagem,
  serieDiaria,
  trocasDeBits,
} from "@/lib/fresagemDashboard";

const CORES = ["#2563eb", "#16a34a", "#d97706", "#db2777", "#7c3aed", "#0891b2", "#dc2626", "#65a30d"];
const fmt = (n: number | null | undefined, dec = 2) =>
  n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const fmtCm = (e: number | null) => (e == null ? "sem espessura" : fmt(e, Number.isInteger(e) ? 0 : 2));
const th = "text-left px-2 py-2 border-b font-semibold whitespace-nowrap";
const thN = "text-right px-2 py-2 border-b font-semibold whitespace-nowrap";
const td = "px-2 py-1.5 border-b border-border/50 whitespace-nowrap";
const tdN = "px-2 py-1.5 border-b border-border/50 whitespace-nowrap text-right";

function Secao({ titulo, sub, children }: { titulo: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border rounded-2xl overflow-hidden">
      <div className="px-3 py-2 border-b">
        <p className="text-xs font-bold uppercase text-muted-foreground">{titulo}</p>
        {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </div>
  );
}
const Vazio = () => <p className="p-4 text-xs text-muted-foreground">Sem dados no período.</p>;

export default function DashboardFresagem() {
  const goBack = useSmartBack("/dashboards");
  const navigate = useNavigate();
  const location = useLocation();
  const { profile } = useUserProfile();
  const companyId = (profile as any)?.company_id || null;
  const [params, setParams] = useSearchParams();

  const hoje = hojeSP();
  const ini = params.get("ini") || `${hoje.slice(0, 8)}01`;
  const fim = params.get("fim") || hoje;
  const frota = params.get("frota") || "";
  const ogs = params.get("ogs") || "";
  const [ogsDigitada, setOgsDigitada] = useState(ogs);

  const [dados, setDados] = useState<DadosFresagem | null>(null);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const req = useRef(0);

  const mudar = (m: Record<string, string | null>) => {
    const sp = new URLSearchParams(params);
    for (const [k, v] of Object.entries(m)) { if (v) sp.set(k, v); else sp.delete(k); }
    setParams(sp, { replace: true });
  };

  useEffect(() => {
    if (!companyId || !ini || !fim || ini > fim) return;
    const meu = ++req.current;
    setLoading(true);
    setErro(null);
    carregarFresagem(companyId, ini, fim, { completo: true })
      .then((d) => { if (meu === req.current) setDados(d); })
      .catch((e) => {
        if (meu !== req.current) return;
        console.error("[Dashboard Fresagem]", e);
        setErro(e?.message || "Erro ao carregar");
        setDados(null);
      })
      .finally(() => { if (meu === req.current) setLoading(false); });
    return () => { req.current++; };
  }, [companyId, ini, fim]);

  const frotasDisponiveis = useMemo(() => {
    if (!dados) return [];
    const s = new Set([...dados.diarios.map((d) => normFrota(d.frota)), ...dados.abastecimentos.map((a) => normFrota(a.frota))].filter(Boolean));
    return [...s].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  }, [dados]);

  const vis = useMemo(() => (dados ? filtrarFresagem(dados, { frota, ogs }) : null), [dados, frota, ogs]);
  const resumo = useMemo(() => (vis ? resumoFresagem(vis) : null), [vis]);
  const fresadoras = useMemo(() => (vis ? porFresadora(vis) : []), [vis]);
  const obras = useMemo(() => (vis ? porObra(vis) : []), [vis]);
  const espessuras = useMemo(() => (vis ? porEspessura(vis) : []), [vis]);
  const bits = useMemo(() => (vis ? trocasDeBits(vis) : []), [vis]);
  const diesel = useMemo(() => (vis ? dieselPorDia(vis) : []), [vis]);
  const serie = useMemo(() => (vis ? serieDiaria(vis) : { dados: [], frotas: [] }), [vis]);

  const voltarAqui = `${location.pathname}${location.search}`;
  const abrir = (path: string) => navigate(`${path}?returnTo=${encodeURIComponent(voltarAqui)}`);
  const abrirConferencia = () => {
    const sp = new URLSearchParams({ ini, fim, run: "1", returnTo: voltarAqui });
    if (frota) sp.set("frota", frota);
    if (ogs) sp.set("ogs", ogs);
    navigate(`/relatorios/producao-fresagem?${sp.toString()}`);
  };

  return (
    <div className="min-h-screen bg-[hsl(210_20%_98%)]">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">Dashboard de Fresagem</p>
          <p className="text-[11px] text-primary-foreground/80">Produção por fresadora e por obra, espessuras, bits e diesel</p>
        </div>
        <Button variant="secondary" size="sm" onClick={abrirConferencia}>Conferência RDO × Diário →</Button>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-card border rounded-2xl p-3 flex flex-wrap items-end gap-2">
          <div><span className="rdo-label">De</span><Input type="date" value={ini} onChange={(e) => mudar({ ini: e.target.value })} className="h-10 rounded-xl" /></div>
          <div><span className="rdo-label">Até</span><Input type="date" value={fim} onChange={(e) => mudar({ fim: e.target.value })} className="h-10 rounded-xl" /></div>
          <Button variant="outline" size="sm" onClick={() => mudar({ ini: `${hoje.slice(0, 8)}01`, fim: hoje })}>Mês atual</Button>
          <Button variant="outline" size="sm" onClick={() => mudar({ ini: addDias(hoje, -29), fim: hoje })}>30 dias</Button>
          <Button variant="outline" size="sm" onClick={() => mudar({ ini: addDias(hoje, -89), fim: hoje })}>90 dias</Button>
          <div>
            <span className="rdo-label">Fresadora</span>
            <select value={frota} onChange={(e) => mudar({ frota: e.target.value || null })} className="h-10 rounded-xl border border-border bg-background px-2 text-sm">
              <option value="">Todas</option>
              {frotasDisponiveis.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <div>
            <span className="rdo-label">OGS</span>
            <Input value={ogsDigitada} onChange={(e) => setOgsDigitada(e.target.value)} onBlur={() => mudar({ ogs: ogsDigitada.trim() || null })}
              onKeyDown={(e) => { if (e.key === "Enter") mudar({ ogs: ogsDigitada.trim() || null }); }} placeholder="Todas" className="h-10 rounded-xl w-28" />
          </div>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        </div>
        {ini > fim && <p className="text-sm text-red-600 font-semibold">A data inicial é maior que a final.</p>}
        {erro && <p className="text-sm text-red-600 font-semibold">Erro ao carregar: {erro}</p>}

        {resumo && vis && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <Kpi titulo="🧱 Área fresada (m²)" valor={fmt(resumo.area)} sub={`Diário do operador · RDO: ${fmt(resumo.areaRdo)} m²`} />
              <Kpi titulo="📦 Volume fresado (m³)" valor={fmt(resumo.volume)} sub={`Diário · RDO: ${fmt(resumo.volumeRdo)} m³`} />
              <Kpi titulo="📏 Espessura média (cm)" valor={fmt(resumo.espMedia)}
                sub={resumo.frentesAbaixoDe1 || resumo.frentesSemEspessura
                  ? `⚠ ${resumo.frentesAbaixoDe1} frente(s) abaixo de 1 cm · ${resumo.frentesSemEspessura} sem espessura`
                  : "Ponderada pela área"}
                destaque={resumo.frentesAbaixoDe1 || resumo.frentesSemEspessura ? "alerta" : undefined} />
              <Kpi titulo="⏱️ Horas (horímetro)" valor={fmt(resumo.horas, 1)}
                sub={`${fmt(resumo.produtividade, 0)} m²/h${resumo.trabalhandoSemHorimetro ? ` · ${resumo.trabalhandoSemHorimetro} dia(s) trabalhando sem horímetro válido` : ""}`} />
              <Kpi titulo="🔩 Bits trocados" valor={fmt(resumo.bitsQtd, 0)}
                sub={`${resumo.bitsTrocas} troca(s) · novos ${fmt(resumo.bitsNovos, 0)} · meia vida ${fmt(resumo.bitsMeiaVida, 0)}${resumo.bitsPorMilM2 != null ? ` · ${fmt(resumo.bitsPorMilM2, 1)} por 1.000 m²` : ""}`} />
              <Kpi titulo="⛽ Diesel — WF Abastecimento (L)" valor={fmt(resumo.dieselWf)} sub={`${resumo.abastecimentosWf} abastecimento(s)`} />
              <Kpi titulo="📝 Diesel lançado no diário (L)" valor={fmt(resumo.dieselDiario)} sub={`${resumo.diariosComDiesel} diário(s) · separado, não somado ao WF`} />
              <Kpi titulo="✅ Conferência RDO × Diário" valor={`${resumo.conferencia.divergente} divergente(s)`}
                sub={`de ${resumo.conferencia.total} · ${resumo.conferencia.igual} igual · ${resumo.conferencia.semDiario} sem diário · ${resumo.conferencia.diarioSemArea} diário sem área`}
                destaque={resumo.conferencia.divergente ? "alerta" : resumo.conferencia.total ? "ok" : undefined} />
            </div>

            <Grafico titulo="Área fresada por dia (m², diário)">
              {serie.dados.length === 0 ? <Vazio /> : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={serie.dados}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="data" tickFormatter={(d: string) => fmtData(d).slice(0, 5)} tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip labelFormatter={(d: string) => fmtData(d)} formatter={(v: number) => `${fmt(v)} m²`} />
                    <Legend />
                    {serie.frotas.map((f, i) => <Bar key={f} dataKey={f} stackId="a" fill={CORES[i % CORES.length]} />)}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Grafico>

            <Secao titulo="Por fresadora" sub="Dias pelo diário · horas pelo horímetro · diesel do WF Abastecimento e do diário separados">
              {fresadoras.length === 0 ? <Vazio /> : (
                <table className="w-full text-xs border-collapse">
                  <thead><tr className="bg-muted/50 text-muted-foreground">
                    <th className={th}>Fresadora</th><th className={thN}>Trabalhando</th><th className={thN}>Disposição</th><th className={thN}>Manutenção</th>
                    <th className={thN}>Folga</th><th className={thN}>Cancelou</th><th className={thN}>Outros</th><th className={thN}>Horas</th>
                    <th className={thN}>m²</th><th className={thN}>m³</th><th className={thN}>Esp. média (cm)</th><th className={thN}>m²/h</th>
                    <th className={thN}>Bits (qtd)</th><th className={thN}>Trocas</th><th className={thN}>Diesel WF (L)</th><th className={thN}>Diesel diário (L)</th>
                  </tr></thead>
                  <tbody>
                    {fresadoras.map((l) => (
                      <tr key={l.frota} className="hover:bg-muted/30">
                        <td className={`${td} font-semibold`}>{l.frota}</td><td className={tdN}>{l.trabalhando}</td><td className={tdN}>{l.disposicao}</td>
                        <td className={tdN}>{l.manutencao}</td><td className={tdN}>{l.folga}</td><td className={tdN}>{l.cancelou}</td><td className={tdN}>{l.outros}</td>
                        <td className={tdN}>{fmt(l.horas, 1)}</td><td className={tdN}>{fmt(l.area)}</td><td className={tdN}>{fmt(l.volume)}</td>
                        <td className={tdN}>{fmt(l.espMedia)}</td><td className={tdN}>{fmt(l.produtividade, 0)}</td><td className={tdN}>{fmt(l.bitsQtd, 0)}</td>
                        <td className={tdN}>{l.bitsTrocas}</td><td className={tdN}>{fmt(l.dieselWf)}</td><td className={tdN}>{fmt(l.dieselDiario)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Secao>

            <Secao titulo="Por obra (OGS)" sub="Produção do diário da fresadora, com o RDO do apontador ao lado">
              {obras.length === 0 ? <Vazio /> : (
                <table className="w-full text-xs border-collapse">
                  <thead><tr className="bg-muted/50 text-muted-foreground">
                    <th className={th}>OGS</th><th className={thN}>Dias</th><th className={th}>Fresadoras</th><th className={thN}>m² diário</th>
                    <th className={thN}>m³ diário</th><th className={thN}>Esp. média (cm)</th><th className={thN}>m² RDO</th><th className={thN}>m³ RDO</th>
                  </tr></thead>
                  <tbody>
                    {obras.map((l) => (
                      <tr key={l.ogs} className="hover:bg-muted/30">
                        <td className={`${td} font-semibold`}>{l.ogs}</td><td className={tdN}>{l.dias}</td><td className={td}>{l.fresadoras.join(", ") || "—"}</td>
                        <td className={tdN}>{fmt(l.area)}</td><td className={tdN}>{fmt(l.volume)}</td><td className={tdN}>{fmt(l.espMedia)}</td>
                        <td className={tdN}>{fmt(l.areaRdo)}</td><td className={tdN}>{fmt(l.volumeRdo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Secao>

            <Secao titulo="Espessuras" sub="Espessura em centímetros. Abaixo de 1 cm só em microfresagem; confira as linhas em amarelo.">
              {espessuras.length === 0 ? <Vazio /> : (
                <table className="w-full text-xs border-collapse">
                  <thead><tr className="bg-muted/50 text-muted-foreground">
                    <th className={th}>Espessura (cm)</th><th className={thN}>Frentes (diário)</th><th className={thN}>m² diário</th><th className={thN}>m³ diário</th><th className={thN}>m² RDO</th>
                  </tr></thead>
                  <tbody>
                    {espessuras.map((l) => {
                      const alerta = l.esp == null || l.esp < 1;
                      return (
                        <tr key={l.esp == null ? "sem" : l.esp} className={alerta ? "bg-amber-50" : "hover:bg-muted/30"}>
                          <td className={`${td} font-semibold ${alerta ? "text-amber-800" : ""}`}>{fmtCm(l.esp)}{l.esp != null && l.esp < 1 ? " ⚠" : ""}</td>
                          <td className={tdN}>{l.frentes}</td><td className={tdN}>{fmt(l.area)}</td><td className={tdN}>{fmt(l.volume)}</td><td className={tdN}>{fmt(l.areaRdo)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </Secao>

            <Secao titulo={`Trocas de bits (${bits.length})`} sub="Lançadas no diário da fresadora">
              {bits.length === 0 ? <Vazio /> : (
                <table className="w-full text-xs border-collapse">
                  <thead><tr className="bg-muted/50 text-muted-foreground">
                    <th className={th}>Data</th><th className={th}>Fresadora</th><th className={th}>OGS</th><th className={thN}>Qtd</th>
                    <th className={th}>Estado</th><th className={th}>Marca</th><th className={thN}>Horímetro</th><th className={th} />
                  </tr></thead>
                  <tbody>
                    {bits.map((b, i) => (
                      <tr key={`${b.diarioId}-${i}`} className="hover:bg-muted/30">
                        <td className={td}>{fmtData(b.data)}</td><td className={`${td} font-semibold`}>{b.frota}</td><td className={td}>{b.ogs || "—"}</td>
                        <td className={tdN}>{fmt(b.quantidade, 0)}</td><td className={td}>{b.estado || "—"}</td><td className={td}>{b.marca || "—"}</td>
                        <td className={tdN}>{b.horimetro || "—"}</td>
                        <td className={td}><button type="button" className="text-primary underline font-semibold" onClick={() => abrir(`/visualizar-lancamento/${b.diarioId}`)}>Abrir diário</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Secao>

            <Secao titulo="Diesel por dia" sub="WF Abastecimento e litros lançados no diário lado a lado (não somados)">
              {diesel.length === 0 ? <Vazio /> : (
                <table className="w-full text-xs border-collapse">
                  <thead><tr className="bg-muted/50 text-muted-foreground">
                    <th className={th}>Data</th><th className={th}>Fresadora</th><th className={thN}>WF Abastecimento (L)</th><th className={thN}>Abastecimentos</th><th className={thN}>Diário (L)</th>
                  </tr></thead>
                  <tbody>
                    {diesel.map((l) => (
                      <tr key={`${l.data}|${l.frota}`} className="hover:bg-muted/30">
                        <td className={td}>{fmtData(l.data)}</td><td className={`${td} font-semibold`}>{l.frota}</td>
                        <td className={tdN}>{l.litrosWf ? fmt(l.litrosWf) : "—"}</td><td className={tdN}>{l.abastecimentos || "—"}</td>
                        <td className={tdN}>{l.litrosDiario ? fmt(l.litrosDiario) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Secao>
          </>
        )}
      </div>
    </div>
  );
}
