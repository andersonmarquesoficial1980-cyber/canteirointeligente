/**
 * WF Dashboards — Combustível (Abastecimento)
 * Resumo do período: entradas, saídas por origem, saldo do tanque, aferição, consumo por equipamento/OGS e fornecedores.
 * Rota: /dashboards/combustivel. Os lançamentos, extrato do comboio e valores pendentes ficam em WF Relatórios → Combustível.
 */
import { erroBomba } from "@/lib/afericaoBomba";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Copy, Loader2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUserProfile } from "@/hooks/useUserProfile";
import { Grafico, Kpi } from "@/components/dashboards/DashKit";
import { useSmartBack } from "@/hooks/useSmartBack";
import { fmtNum } from "@/lib/fmt";
import { brl, fmtData, useCombustivelPeriodo } from "@/lib/combustivelDados";
import {
  ORIGENS, ORIGEM_LABEL, origemOf, ogsNum, consumoMedio, entradasPorMes, resumoEntradas, resumoTexto,
  saidasPorDia, terceirosPorPlaca, topPor, totaisPorOrigem, variacoesPreco, afericoesSerie, evolucaoValorUnitario,
} from "@/lib/combustivelAgg";

const CORES: Record<string, string> = { tanque: "#d97706", comboio: "#2563eb", terceiros: "#db2777", posto: "#16a34a", shelbox: "#7c3aed", manual: "#6b7280" };

function BarrasHorizontais({ dados }: { dados: { nome: string; litros: number }[] }) {
  if (dados.length === 0) return <p className="text-xs text-muted-foreground">Sem dados no período.</p>;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={dados} layout="vertical" margin={{ left: 20 }}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis type="number" /><YAxis type="category" dataKey="nome" width={90} tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v: number) => `${fmtNum(v, 2)} L`} />
        <Bar dataKey="litros" fill="#2563eb" />
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function DashboardCombustivel() {
  const goBack = useSmartBack("/dashboards");
  const navigate = useNavigate();
  const { profile } = useUserProfile();
  const companyId = (profile as any)?.company_id || null;
  const { ini, setIni, fim, setFim, loading, erro, saidas, entradas, afericoes, saldoTanque, reposicoes, saldoComboio, preset } = useCombustivelPeriodo(companyId, { checklists: false });

  const porOrigem = useMemo(() => totaisPorOrigem(saidas), [saidas]);
  const resEnt = useMemo(() => resumoEntradas(entradas), [entradas]);
  const consumo = useMemo(() => consumoMedio(saidas), [saidas]);
  const terceiros = useMemo(() => terceirosPorPlaca(saidas), [saidas]);
  const variacoes = useMemo(() => variacoesPreco(entradas), [entradas]);
  const serieAfericoes = useMemo(() => afericoesSerie(afericoes), [afericoes]);
  const ultimaAfer = useMemo(() => { const a = afericoes.find((x) => x.leitura_bomba != null); const e = a ? erroBomba(a.leitura_bomba, a.litros_balde) : null; return a && e ? { ...e, data: a.data } : null; }, [afericoes]);
  const serieValor = useMemo(() => evolucaoValorUnitario(entradas), [entradas]);
  const origensComDado = ORIGENS.filter((o) => porOrigem[o]);
  const soma = (v: number[]) => Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100;
  // Comboio: entra o que é carregado nele; sai o que ele abastece nos equipamentos.
  const entradasComboio = soma(reposicoes.map((r) => r.litros));
  // Terceiros abastecido pelo comboio sai do comboio; os antigos (lançados no tanque) continuam no tanque.
  const tercComboio = soma(saidas.filter((r) => origemOf(r) === "terceiros" && r.comboio_fleet).map((r) => Number(r.litros) || 0));
  const tercTanque = soma([(porOrigem.terceiros || 0) - tercComboio]);
  const saidasComboio = soma([porOrigem.comboio || 0, tercComboio]);
  // Tanque: entra a compra (NF); sai o que abastece direto + terceiros + o que é carregado no comboio.
  const cargasComboio = soma(reposicoes.filter((r) => r.tanque_id).map((r) => r.litros));
  const saidasTanque = soma([porOrigem.tanque || 0, tercTanque, cargasComboio]);

  return (
    <div className="min-h-screen bg-[hsl(210_20%_98%)]">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">Dashboard Combustível</p>
          <p className="text-[11px] text-primary-foreground/80">Entradas, saídas, saldo do tanque, consumo e fornecedores</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate("/relatorios/combustivel")}>Lançamentos e extrato →</Button>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-card border rounded-2xl p-3 flex flex-wrap items-end gap-2">
          <div><span className="rdo-label">De</span><Input type="date" value={ini} onChange={(e) => setIni(e.target.value)} className="h-10 rounded-xl" /></div>
          <div><span className="rdo-label">Até</span><Input type="date" value={fim} onChange={(e) => setFim(e.target.value)} className="h-10 rounded-xl" /></div>
          {([["Mês atual", "mes"], ["90 dias", 90], ["Ano", "ano"]] as const).map(([l, v]) => <Button key={l} variant="outline" size="sm" onClick={() => preset(v as any)}>{l}</Button>)}
          {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        </div>
        {erro && <p className="text-sm text-red-600 font-semibold">Erro ao carregar: {erro}</p>}

      <div className="space-y-4">
        <div className="flex justify-end">
          <Button variant="outline" size="sm" className="gap-2" onClick={() => { void navigator.clipboard.writeText(resumoTexto({ ini, fim, porOrigem, entradas: resEnt, saldo: saldoTanque })); toast.success("Resumo copiado. Cole no WhatsApp."); }}>
            <Copy className="w-4 h-4" /> Copiar resumo para WhatsApp
          </Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Kpi titulo="🚛 Entradas do comboio (L)" valor={fmtNum(entradasComboio, 2)} sub="Carregado no comboio no período" />
          <Kpi titulo="⛽ Saídas do comboio (L)" valor={fmtNum(saidasComboio, 2)} sub="Abastecido nos equipamentos e terceiros" />
          <Kpi titulo="💧 Saldo do comboio agora (L)" valor={saldoComboio == null ? "—" : fmtNum(saldoComboio, 2)} sub="Saldo atual, não do período" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Kpi titulo="🛢️ Entradas do tanque (L)" valor={fmtNum(resEnt.litros, 2)} sub="Compras com NF no período" />
          <Kpi titulo="⛽ Saídas do tanque (L)" valor={fmtNum(saidasTanque, 2)} sub={`Direto ${fmtNum(porOrigem.tanque || 0, 2)} + terceiros ${fmtNum(tercTanque, 2)} + cargas ao comboio ${fmtNum(cargasComboio, 2)}`} />
          <Kpi titulo="💧 Saldo do tanque agora (L)" valor={saldoTanque == null ? "—" : fmtNum(saldoTanque, 2)} sub="Saldo atual, não do período — confira medindo o tanque" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Kpi titulo="🏷️ Preço médio (R$/L)" valor={brl(resEnt.precoMedio)} />
          <Kpi titulo="💰 Valor total das entradas" valor={brl(resEnt.valorTotal)} sub={resEnt.pendentes ? `${resEnt.pendentes} entrada(s) sem valor` : undefined} />
          <Kpi titulo="📏 Última aferição da bomba · erro" valor={ultimaAfer ? `${fmtNum(ultimaAfer.pct, 2)}%` : "—"} sub={ultimaAfer ? `${fmtData(ultimaAfer.data)} · bomba − balde = ${fmtNum(ultimaAfer.dif, 2)} L · ${ultimaAfer.ok ? "dentro" : "FORA"} da tolerância` : "sem aferição no formato novo"} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {ORIGENS.filter((o) => o !== "shelbox" && o !== "manual").map((o) => <Kpi key={o} titulo={`Saída — ${ORIGEM_LABEL[o]} (L)`} valor={fmtNum(porOrigem[o] || 0, 2)} />)}
        </div>

        <div className="grid md:grid-cols-2 gap-3">
          <Grafico titulo="Saídas por dia e origem (L)">
            {saidas.length === 0 ? <p className="text-xs text-muted-foreground">Sem dados no período.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={saidasPorDia(saidas).map((d) => ({ ...d, data: fmtData(String(d.data)).slice(0, 5) }))}>
                  <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="data" tick={{ fontSize: 10 }} /><YAxis /><Tooltip /><Legend />
                  {origensComDado.map((o) => <Bar key={o} dataKey={o} name={ORIGEM_LABEL[o]} stackId="a" fill={CORES[o]} />)}
                </BarChart>
              </ResponsiveContainer>
            )}
          </Grafico>
          <Grafico titulo="Entradas x saídas do tanque por mês (L)">
            {entradas.length + saidas.length === 0 ? <p className="text-xs text-muted-foreground">Sem dados no período.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={entradasPorMes(entradas, saidas)}>
                  <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="mes" /><YAxis /><Tooltip /><Legend />
                  <Bar dataKey="entradas" name="Entradas" fill="#16a34a" /><Bar dataKey="saidas" name="Saídas (tanque + terceiros)" fill="#d97706" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Grafico>
          <Grafico titulo="Consumo por equipamento (L)"><BarrasHorizontais dados={topPor(saidas.filter((r) => origemOf(r) !== "terceiros"), (r) => r.equipment_fleet || "—", (r) => Number(r.litros) || 0)} /></Grafico>
          <Grafico titulo="Consumo por OGS (L)"><BarrasHorizontais dados={topPor(saidas, (r) => ogsNum(r.ogs), (r) => Number(r.litros) || 0)} /></Grafico>
          <Grafico titulo="Fornecedores de combustível (L comprados)"><BarrasHorizontais dados={topPor(entradas, (e) => e.fornecedor || "Sem fornecedor", (e) => e.litros)} /></Grafico>
          <Grafico titulo="Aferições da bomba · bomba − balde (L)">
            {serieAfericoes.length === 0 ? <p className="text-xs text-muted-foreground">Sem aferições no período.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serieAfericoes}>
                  <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="rotulo" tick={{ fontSize: 10 }} /><YAxis /><ReferenceLine y={0} stroke="#6b7280" />
                  <Tooltip formatter={(v: number) => `${fmtNum(v, 2)} L`} labelFormatter={(_, p) => (p?.[0]?.payload?.data ? fmtData(p[0].payload.data) : "")} />
                  <Bar dataKey="diferenca" name="Diferença (L)" fill="#dc2626" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Grafico>
          <Grafico titulo="Evolução do valor unitário (R$/L)">
            {serieValor.length === 0 ? <p className="text-xs text-muted-foreground">Sem entradas com valor informado no período.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={serieValor}>
                  <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="rotulo" tick={{ fontSize: 10 }} /><YAxis domain={["auto", "auto"]} tickFormatter={(v) => fmtNum(Number(v), 2)} />
                  <Tooltip formatter={(v: number) => brl(v)} labelFormatter={(_, p) => (p?.[0]?.payload?.data ? fmtData(p[0].payload.data) : "")} />
                  <Line type="monotone" dataKey="valor" name="R$/L" stroke="#2563eb" strokeWidth={2} dot />
                </LineChart>
              </ResponsiveContainer>
            )}
          </Grafico>
        </div>

        <div className="grid md:grid-cols-2 gap-3">
          <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
            <p className="text-xs font-bold uppercase text-muted-foreground mb-2">Consumo médio por equipamento</p>
            <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Equipamento</th><th>Abast.</th><th>Litros</th><th>Δ medidor</th><th>L por h/km</th></tr></thead>
              <tbody>{consumo.map((c) => <tr key={c.frota} className="border-t"><td>{c.frota}</td><td>{c.abastecimentos}</td><td>{fmtNum(c.litros, 2)}</td><td>{c.delta ? `${fmtNum(c.delta)} ${c.unidade}` : "—"}</td><td>{c.consumo == null ? "—" : fmtNum(c.consumo, 2)}</td></tr>)}</tbody></table>
            <p className="text-[11px] text-muted-foreground mt-2">Litros após o 1º abastecimento ÷ diferença do horímetro/odômetro no período. Exige 2+ abastecimentos com medidor.</p>
          </div>
          <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
            <p className="text-xs font-bold uppercase text-muted-foreground mb-2">Abastecimento de terceiros</p>
            {terceiros.length === 0 ? <p className="text-xs text-muted-foreground">Sem abastecimento de terceiros no período.</p> : (
              <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Placa</th><th>Modelo</th><th>Abast.</th><th>Litros</th></tr></thead>
                <tbody>{terceiros.map((t) => <tr key={t.placa} className="border-t"><td>{t.placa}</td><td>{t.modelo}</td><td>{t.abastecimentos}</td><td>{fmtNum(t.litros, 2)}</td></tr>)}</tbody></table>
            )}
          </div>
          <div className="bg-card border rounded-2xl p-3 overflow-x-auto">
            <p className="text-xs font-bold uppercase text-muted-foreground mb-2">Variações de preço (R$/L)</p>
            {variacoes.length === 0 ? <p className="text-xs text-muted-foreground">Sem variação de preço no período.</p> : (
              <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Data</th><th>Anterior</th><th>Novo</th><th>Variação</th></tr></thead>
                <tbody>{variacoes.map((v) => <tr key={v.data} className="border-t"><td>{fmtData(v.data)}</td><td>{brl(v.anterior)}</td><td>{brl(v.novo)}</td><td>{fmtNum(v.variacaoPct, 2)}%</td></tr>)}</tbody></table>
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
