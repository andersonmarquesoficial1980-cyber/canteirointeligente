/**
 * WF Dashboards — Fresagem (grupo Obras).
 * Em cima, o quadro no modelo do controle do pessoal de frotas (KPIs, área por dia e fresadora, produção por fresadora,
 * leitura executiva), com a produção do RDO (decisão do Anderson, 11/12/2026). Embaixo, recolhidos, os detalhes pelo
 * diário do operador, para conferir: operação, obras, espessuras, bits e diesel.
 * Rota: /dashboards/fresagem. A conferência linha a linha fica em WF Relatórios → Produção de Fresagem.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FresagemQuadro } from "@/components/dashboards/FresagemQuadro";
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
  trocasDeBits,
} from "@/lib/fresagemDashboard";
import { fmtEsp, fmtNum as fmt, quadroFresagem, rotuloPeriodo } from "@/lib/fresagemQuadro";

const thL = "bg-[#1f2a44] px-2.5 py-2 text-left text-[11px] font-bold uppercase text-white whitespace-nowrap first:rounded-l-md last:rounded-r-md";
const thR = "bg-[#1f2a44] px-2.5 py-2 text-right text-[11px] font-bold uppercase text-white whitespace-nowrap first:rounded-l-md last:rounded-r-md";
const tdL = "px-2.5 py-1.5 whitespace-nowrap";
const tdR = "px-2.5 py-1.5 whitespace-nowrap text-right tabular-nums";
const zebra = (i: number) => (i % 2 === 0 ? "bg-[#eef2f8]" : "");
const tabela = "w-full border-separate border-spacing-0 text-xs text-[#1f2a44]";

const fimDoMes = (ym: string) => {
  const [a, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

function Secao({ titulo, sub, children }: { titulo: string; sub?: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-[#d5dbe5] bg-white shadow-[2px_3px_8px_rgba(15,23,42,0.10)]">
      <div className="px-4 pb-2 pt-3">
        <h3 className="text-[13px] font-extrabold uppercase tracking-wide text-[#1f2a44]">{titulo}</h3>
        {sub && <p className="text-[11px] text-[#5b6472]">{sub}</p>}
      </div>
      <div className="overflow-x-auto px-4 pb-4">{children}</div>
    </section>
  );
}

function Indicador({ rotulo, valor, sub }: { rotulo: string; valor: string; sub?: string }) {
  return (
    <div className="rounded-lg bg-[#eef2f8] px-3 py-2.5 shadow-[1px_2px_4px_rgba(15,23,42,0.12)]">
      <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#5b6472]">{rotulo}</p>
      <p className="text-lg font-extrabold text-[#1f2a44]">{valor}</p>
      {sub && <p className="text-[11px] text-[#5b6472]">{sub}</p>}
    </div>
  );
}

const Vazio = () => <p className="py-3 text-xs text-[#5b6472]">Sem dados no período.</p>;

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
  const detalhes = params.get("det") === "1";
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

  const meses = useMemo(() => {
    const [a, m] = hoje.split("-").map(Number);
    return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(a, m - 1 - i, 1)).toISOString().slice(0, 7));
  }, [hoje]);
  const mesSel = ini.endsWith("-01") && fim.slice(0, 7) === ini.slice(0, 7) && (fim === fimDoMes(ini.slice(0, 7)) || fim === hoje)
    ? ini.slice(0, 7) : "";
  const escolherMes = (ym: string) => {
    if (!ym) return;
    const f = fimDoMes(ym);
    mudar({ ini: `${ym}-01`, fim: f > hoje ? hoje : f });
  };

  const frotasDisponiveis = useMemo(() => {
    if (!dados) return [];
    const s = new Set([...dados.diarios.map((d) => normFrota(d.frota)), ...dados.abastecimentos.map((a) => normFrota(a.frota))].filter(Boolean));
    return [...s].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  }, [dados]);

  const vis = useMemo(() => (dados ? filtrarFresagem(dados, { frota, ogs }) : null), [dados, frota, ogs]);
  // Quadro pelo RDO: filtra só a obra (RDO com 2 fresadoras precisa do diário das duas); a fresadora vai como
  // parâmetro e todos os diários do período entram como peso da divisão.
  const visObra = useMemo(() => (dados ? filtrarFresagem(dados, { frota: "", ogs }) : null), [dados, ogs]);
  const quadro = useMemo(
    () => (visObra && dados ? quadroFresagem(visObra, ini, fim, frota, dados.diarios) : null),
    [visObra, dados, ini, fim, frota],
  );
  const resumo = useMemo(() => (vis && detalhes ? resumoFresagem(vis) : null), [vis, detalhes]);
  const fresadoras = useMemo(() => (vis && detalhes ? porFresadora(vis) : []), [vis, detalhes]);
  const obras = useMemo(() => (vis && detalhes ? porObra(vis) : []), [vis, detalhes]);
  const espessuras = useMemo(() => (vis && detalhes ? porEspessura(vis) : []), [vis, detalhes]);
  const bits = useMemo(() => (vis && detalhes ? trocasDeBits(vis) : []), [vis, detalhes]);
  const diesel = useMemo(() => (vis && detalhes ? dieselPorDia(vis) : []), [vis, detalhes]);

  const voltarAqui = `${location.pathname}${location.search}`;
  const abrir = (path: string) => navigate(`${path}?returnTo=${encodeURIComponent(voltarAqui)}`);
  const abrirConferencia = () => {
    const sp = new URLSearchParams({ ini, fim, run: "1", returnTo: voltarAqui });
    if (frota) sp.set("frota", frota);
    if (ogs) sp.set("ogs", ogs);
    navigate(`/relatorios/producao-fresagem?${sp.toString()}`);
  };

  return (
    <div className="min-h-screen bg-white">
      <header className="flex items-center gap-3 bg-header-gradient px-4 py-3 shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="rounded-lg p-2 text-primary-foreground hover:bg-white/15"><ArrowLeft className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-extrabold text-primary-foreground">Dashboard de Fresagem</p>
          <p className="text-[11px] text-primary-foreground/80">Produção das fresadoras pelo RDO · diário do operador nos Detalhes</p>
        </div>
        <Button variant="secondary" size="sm" onClick={abrirConferencia}>Conferência RDO × Diário →</Button>
      </header>

      <div className="mx-auto max-w-7xl space-y-4 px-4 py-4">
        <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-[#d5dbe5] bg-white p-3">
          <div>
            <span className="rdo-label">Mês</span>
            <select value={mesSel} onChange={(e) => escolherMes(e.target.value)} className="h-10 rounded-xl border border-border bg-background px-2 text-sm">
              <option value="">Período livre</option>
              {meses.map((ym) => <option key={ym} value={ym}>{rotuloPeriodo(`${ym}-01`, fimDoMes(ym)).titulo}</option>)}
            </select>
          </div>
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
              onKeyDown={(e) => { if (e.key === "Enter") mudar({ ogs: ogsDigitada.trim() || null }); }} placeholder="Todas" className="h-10 w-28 rounded-xl" />
          </div>
          {loading && <Loader2 className="h-4 w-4 animate-spin text-[#5b6472]" />}
        </div>
        {ini > fim && <p className="text-sm font-semibold text-red-700">A data inicial é maior que a final.</p>}
        {erro && <p className="text-sm font-semibold text-red-700">Erro ao carregar: {erro}</p>}
        {!quadro && loading && <p className="py-10 text-center text-sm text-[#5b6472]">Carregando…</p>}

        {quadro && <FresagemQuadro q={quadro} />}

        {quadro && (
          <button
            type="button"
            onClick={() => mudar({ det: detalhes ? null : "1" })}
            className="w-full rounded-xl border border-[#d5dbe5] bg-white px-4 py-2.5 text-left text-sm font-semibold text-[#1f2a44] hover:bg-[#eef2f8]"
          >
            {detalhes ? "▾" : "▸"} Detalhes pelo diário do operador, para conferir: operação, obras, espessuras, bits e diesel
          </button>
        )}

        {detalhes && resumo && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
              <Indicador rotulo="Horas (horímetro)" valor={`${fmt(resumo.horas, 1)} h`}
                sub={`${fmt(resumo.produtividade, 0)} m²/h${resumo.trabalhandoSemHorimetro ? ` · ${resumo.trabalhandoSemHorimetro} dia(s) trabalhando sem horímetro válido` : ""}`} />
              <Indicador rotulo="Bits trocados" valor={fmt(resumo.bitsQtd, 0)}
                sub={`${resumo.bitsTrocas} troca(s) · novos ${fmt(resumo.bitsNovos, 0)} · meia vida ${fmt(resumo.bitsMeiaVida, 0)}${resumo.bitsPorMilM2 != null ? ` · ${fmt(resumo.bitsPorMilM2, 1)} por 1.000 m²` : ""}`} />
              <Indicador rotulo="Diesel — WF Abastecimento" valor={`${fmt(resumo.dieselWf)} L`} sub={`${resumo.abastecimentosWf} abastecimento(s)`} />
              <Indicador rotulo="Diesel lançado no diário" valor={`${fmt(resumo.dieselDiario)} L`} sub={`${resumo.diariosComDiesel} diário(s) · separado, não somado ao WF`} />
              <Indicador rotulo="Conferência RDO × Diário" valor={`${resumo.conferencia.divergente} divergente(s)`}
                sub={`de ${resumo.conferencia.total} · ${resumo.conferencia.igual} igual · ${resumo.conferencia.semDiario} sem diário · ${resumo.conferencia.diarioSemArea} diário sem área`} />
              <Indicador rotulo="Frentes fora do padrão" valor={String(resumo.frentesAbaixoDe1 + resumo.frentesSemEspessura)}
                sub={`${resumo.frentesAbaixoDe1} abaixo de 1 cm (só microfresagem) · ${resumo.frentesSemEspessura} sem espessura`} />
            </div>

            <Secao titulo="Operação por fresadora" sub="Dias pela situação do diário · horas pelo horímetro · diesel do WF Abastecimento e do diário separados">
              {fresadoras.length === 0 ? <Vazio /> : (
                <table className={tabela}>
                  <thead><tr>
                    <th className={thL}>Fresadora</th><th className={thR}>Trabalhando</th><th className={thR}>Disposição</th><th className={thR}>Manutenção</th>
                    <th className={thR}>Folga</th><th className={thR}>Cancelou</th><th className={thR}>Outros</th><th className={thR}>Horas</th>
                    <th className={thR}>m²</th><th className={thR}>m³</th><th className={thR}>Esp. média (cm)</th><th className={thR}>m²/h</th>
                    <th className={thR}>Bits (qtd)</th><th className={thR}>Trocas</th><th className={thR}>Diesel WF (L)</th><th className={thR}>Diesel diário (L)</th>
                  </tr></thead>
                  <tbody>
                    {fresadoras.map((l, i) => (
                      <tr key={l.frota} className={zebra(i)}>
                        <td className={`${tdL} font-bold`}>{l.frota}</td><td className={tdR}>{l.trabalhando}</td><td className={tdR}>{l.disposicao}</td>
                        <td className={tdR}>{l.manutencao}</td><td className={tdR}>{l.folga}</td><td className={tdR}>{l.cancelou}</td><td className={tdR}>{l.outros}</td>
                        <td className={tdR}>{fmt(l.horas, 1)}</td><td className={tdR}>{fmt(l.area)}</td><td className={tdR}>{fmt(l.volume)}</td>
                        <td className={tdR}>{fmt(l.espMedia)}</td><td className={tdR}>{fmt(l.produtividade, 0)}</td><td className={tdR}>{fmt(l.bitsQtd, 0)}</td>
                        <td className={tdR}>{l.bitsTrocas}</td><td className={tdR}>{fmt(l.dieselWf)}</td><td className={tdR}>{fmt(l.dieselDiario)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Secao>

            <div className="grid gap-4 lg:grid-cols-2">
              <Secao titulo="Por obra (OGS)" sub="Produção do diário da fresadora, com o RDO do apontador ao lado">
                {obras.length === 0 ? <Vazio /> : (
                  <table className={tabela}>
                    <thead><tr>
                      <th className={thL}>OGS</th><th className={thR}>Dias</th><th className={thL}>Fresadoras</th><th className={thR}>m² diário</th>
                      <th className={thR}>m³ diário</th><th className={thR}>Esp. (cm)</th><th className={thR}>m² RDO</th><th className={thR}>m³ RDO</th>
                    </tr></thead>
                    <tbody>
                      {obras.map((l, i) => (
                        <tr key={l.ogs} className={zebra(i)}>
                          <td className={`${tdL} font-bold`}>{l.ogs}</td><td className={tdR}>{l.dias}</td><td className={tdL}>{l.fresadoras.join(", ") || "—"}</td>
                          <td className={tdR}>{fmt(l.area)}</td><td className={tdR}>{fmt(l.volume)}</td><td className={tdR}>{fmt(l.espMedia)}</td>
                          <td className={tdR}>{fmt(l.areaRdo)}</td><td className={tdR}>{fmt(l.volumeRdo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Secao>

              <Secao titulo="Espessuras" sub="Em centímetros. Abaixo de 1 cm (*) só em microfresagem.">
                {espessuras.length === 0 ? <Vazio /> : (
                  <table className={tabela}>
                    <thead><tr>
                      <th className={thL}>Espessura</th><th className={thR}>Frentes</th><th className={thR}>m² diário</th><th className={thR}>m³ diário</th><th className={thR}>m² RDO</th>
                    </tr></thead>
                    <tbody>
                      {espessuras.map((l, i) => (
                        <tr key={l.esp == null ? "sem" : l.esp} className={zebra(i)}>
                          <td className={`${tdL} font-bold`}>{l.esp == null ? "sem espessura *" : `${fmtEsp(l.esp)}${l.esp < 1 ? " *" : ""}`}</td>
                          <td className={tdR}>{l.frentes}</td><td className={tdR}>{fmt(l.area)}</td><td className={tdR}>{fmt(l.volume)}</td><td className={tdR}>{fmt(l.areaRdo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Secao>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Secao titulo={`Trocas de bits (${bits.length})`} sub="Lançadas no diário da fresadora">
                {bits.length === 0 ? <Vazio /> : (
                  <table className={tabela}>
                    <thead><tr>
                      <th className={thL}>Data</th><th className={thL}>Fresadora</th><th className={thL}>OGS</th><th className={thR}>Qtd</th>
                      <th className={thL}>Estado</th><th className={thL}>Marca</th><th className={thR}>Horímetro</th><th className={thL} />
                    </tr></thead>
                    <tbody>
                      {bits.map((b, i) => (
                        <tr key={`${b.diarioId}-${i}`} className={zebra(i)}>
                          <td className={tdL}>{fmtData(b.data)}</td><td className={`${tdL} font-bold`}>{b.frota}</td><td className={tdL}>{b.ogs || "—"}</td>
                          <td className={tdR}>{fmt(b.quantidade, 0)}</td><td className={tdL}>{b.estado || "—"}</td><td className={tdL}>{b.marca || "—"}</td>
                          <td className={tdR}>{b.horimetro || "—"}</td>
                          <td className={tdL}><button type="button" className="font-semibold text-[#1f4e8c] underline" onClick={() => abrir(`/visualizar-lancamento/${b.diarioId}`)}>Abrir diário</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Secao>

              <Secao titulo="Diesel por dia" sub="WF Abastecimento e litros lançados no diário lado a lado (não somados)">
                {diesel.length === 0 ? <Vazio /> : (
                  <table className={tabela}>
                    <thead><tr>
                      <th className={thL}>Data</th><th className={thL}>Fresadora</th><th className={thR}>WF Abastecimento (L)</th><th className={thR}>Abastecimentos</th><th className={thR}>Diário (L)</th>
                    </tr></thead>
                    <tbody>
                      {diesel.map((l, i) => (
                        <tr key={`${l.data}|${l.frota}`} className={zebra(i)}>
                          <td className={tdL}>{fmtData(l.data)}</td><td className={`${tdL} font-bold`}>{l.frota}</td>
                          <td className={tdR}>{l.litrosWf ? fmt(l.litrosWf) : "—"}</td><td className={tdR}>{l.abastecimentos || "—"}</td>
                          <td className={tdR}>{l.litrosDiario ? fmt(l.litrosDiario) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Secao>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
