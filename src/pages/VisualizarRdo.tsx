import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import { ArrowLeft, Loader2, HardHat, CheckCircle2, XCircle, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { useNavigationTrail } from "@/hooks/useNavigationTrail";
import { NavigationTrail } from "@/components/navigation/NavigationTrail";

function fmtDate(value: string | null | undefined) {
  if (!value) return "-";
  const [y, m, d] = value.split("-");
  if (!y || !m || !d) return value;
  return `${d}/${m}/${y}`;
}

function fmtDateTime(value: string | null | undefined) {
  if (!value) return "-";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleDateString("pt-BR") + " " + dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function expandNomes(nome: string | null): string[] {
  if (!nome) return [];
  return nome.split("|||").map((n) => n.trim()).filter(Boolean);
}

function labelFrotaEquip(e: any): string {
  return e?.frota_label || e?.centro_custo || e?.frota || "-";
}

function labelModeloEquip(e: any): string {
  return e?.modelo_label || [e?.marca || e?.tipo_veiculo, e?.modelo_completo || e?.nome || e?.patrimonio].filter(Boolean).join(" ") || e?.nome || e?.patrimonio || "-";
}

export default function VisualizarRdo() {
  const goBack = useSmartBack("/relatorios");
  const { id } = useParams<{ id: string }>();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rdo, setRdo] = useState<any | null>(null);
  const [efetivo, setEfetivo] = useState<any[]>([]);
  const [efetivoTerceiros, setEfetivoTerceiros] = useState<Record<string, string[]>>({});
  const [equipamentos, setEquipamentos] = useState<any[]>([]);
  const [producao, setProducao] = useState<any[]>([]);
  const [nfMassa, setNfMassa] = useState<any[]>([]);
  const [nfConcreto, setNfConcreto] = useState<any[]>([]);
  const [sinalizacaoHorizontal, setSinalizacaoHorizontal] = useState<any[]>([]);
  const [informacoesDmt, setInformacoesDmt] = useState<any[]>([]);
  const naoUtilizados: { tipo: string; motivo: string; caminhao?: string }[] = Array.isArray(rdo?.equipamentos_nao_utilizados) ? rdo.equipamentos_nao_utilizados : [];
  const breadcrumbLabel = rdo?.obra_nome && rdo?.data
    ? `OGS ${rdo.obra_nome} ${fmtDate(rdo.data)}`
    : "Visualizar RDO";
  const { trail, goTo } = useNavigationTrail({ label: breadcrumbLabel });

  useEffect(() => {
    const load = async () => {
      if (!id) {
        setError("RDO não informado.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const [
          { data: rdoRow, error: rdoError },
          { data: efetivoRows, error: efetivoError },
          { data: tercRows },
          { data: equipRows },
          { data: prodRows },
          { data: nfRows },
          { data: nfConcretoRows },
          { data: sinalizacaoRows },
          { data: dmtRows },
        ] = await Promise.all([
          supabase.from("rdo_diarios").select("*").eq("id", id).maybeSingle(),
          supabase.from("rdo_efetivo").select("id,nome,funcao,matricula,entrada,saida,quantidade").eq("rdo_id", id).order("funcao", { ascending: true }),
          (supabase as any).from("rdo_efetivo_terceiros").select("empresa_nome,funcionario_nome").eq("rdo_id", id),
          (supabase as any).from("rdo_equipamentos").select("*").eq("rdo_id", id).order("frota", { ascending: true }),
          (supabase as any).from("rdo_producao").select("id,tipo_servico,sentido_faixa,sentido,faixa,estaca_inicial,estaca_final,comprimento_m,largura_m,espessura_cm,area_m2,volume_m3,densidade,tonelagem,is_retrabalho").eq("rdo_id", id),
          (supabase as any).from("rdo_nf_massa").select("id,nf,placa,usina,tonelagem,tipo_material").eq("rdo_id", id).order("nf", { ascending: true }),
          (supabase as any).from("rdo_nf_concreto").select("id,nf,equipamento,quantidade_m3,tipo_concreto,fornecedor,foto_url").eq("rdo_id", id).order("nf", { ascending: true }),
          (supabase as any).from("rdo_sinalizacao_horizontal").select("id,tipo,sentido,faixa,estaca_inicial,estaca_final,quantidade,quantidade_taxas,comprimento_m,largura_m").eq("rdo_id", id),
          (supabase as any).from("rdo_informacoes_dmt").select("id,dmt_usina_km,dmt_canteiro_km").eq("rdo_id", id),
        ]);

        if (rdoError) throw rdoError;
        if (efetivoError) throw efetivoError;
        if (!rdoRow) {
          setError("RDO não encontrado.");
          setRdo(null);
          return;
        }

        let localSelecionado = (rdoRow as any).local || null;
        if (!localSelecionado && (rdoRow as any).ogs_id) {
          const { data: ogsRef } = await (supabase as any)
            .from("ogs_reference")
            .select("location_address")
            .eq("id", (rdoRow as any).ogs_id)
            .maybeSingle();
          localSelecionado = ogsRef?.location_address || null;
        }

        setRdo({ ...(rdoRow as any), local: localSelecionado });

        // Expandir efetivo (nomes separados por |||)
        const expandido: any[] = [];
        (efetivoRows || []).forEach((ef: any) => {
          const nomes = expandNomes(ef.nome);
          if (nomes.length > 0) {
            const matriculas = ef.matricula ? ef.matricula.split("|||").map((m: string) => m.trim()) : [];
            nomes.forEach((nome, i) => {
              expandido.push({ nome, matricula: matriculas[i] || "-", funcao: ef.funcao || "-", entrada: ef.entrada || "-", saida: ef.saida || "-" });
            });
          } else {
            const qtd = Number(ef.quantidade) || 1;
            for (let i = 0; i < qtd; i++) {
              expandido.push({ nome: "-", matricula: "-", funcao: ef.funcao || "-", entrada: ef.entrada || "-", saida: ef.saida || "-" });
            }
          }
        });
        setEfetivo(expandido);

        // Terceirizados agrupados por empresa
        const tercAgrupado: Record<string, string[]> = {};
        (tercRows || []).forEach((t: any) => {
          if (!tercAgrupado[t.empresa_nome]) tercAgrupado[t.empresa_nome] = [];
          tercAgrupado[t.empresa_nome].push(t.funcionario_nome);
        });
        setEfetivoTerceiros(tercAgrupado);

        // Enriquecer equipamentos com empresa de 'equipamentos' quando empresa_dona é nulo
        let equipRowsEnriquecidos = equipRows || [];
        const frotasParaBuscar = (equipRows || []).map((e: any) => e.frota).filter(Boolean);
        if (frotasParaBuscar.length > 0) {
          const { data: equipEmpresas } = await (supabase as any)
            .from("equipamentos")
            .select("frota, empresa_proprietaria, condicao, centro_custo, marca, modelo_completo, serie, chassi, tipo_veiculo")
            .in("frota", frotasParaBuscar);
          const empresaMap: Record<string, {
            empresa: string | null;
            condicao: string | null;
            centro_custo: string | null;
            marca: string | null;
            modelo_completo: string | null;
            serie: string | null;
          }> = {};
          (equipEmpresas || []).forEach((m: any) => {
            if (m.frota) {
              empresaMap[m.frota] = {
                empresa: m.empresa_proprietaria || null,
                condicao: m.condicao || null,
                centro_custo: m.centro_custo || null,
                marca: m.marca || m.tipo_veiculo || null,
                modelo_completo: m.modelo_completo || null,
                serie: m.serie || m.chassi || null,
              };
            }
          });
          equipRowsEnriquecidos = equipRowsEnriquecidos.map((e: any) => {
            const info = empresaMap[e.frota];
            const empresaFallback = info?.empresa || (info?.condicao?.toUpperCase() === "PROPRIO" ? "PRÓPRIO" : null);
            return {
              ...e,
              empresa_dona: e.empresa_dona || empresaFallback,
              centro_custo: info?.centro_custo || null,
              marca: info?.marca || null,
              modelo_completo: info?.modelo_completo || null,
              serie: info?.serie || null,
              frota_label: info?.centro_custo || e.frota || "-",
              modelo_label: [info?.marca, info?.modelo_completo || e.nome || e.patrimonio].filter(Boolean).join(" ") || e.nome || e.patrimonio || "-",
            };
          });
        }

        setEquipamentos(equipRowsEnriquecidos);
        setProducao(prodRows || []);
        setNfMassa(nfRows || []);
        setNfConcreto(nfConcretoRows || []);
        setSinalizacaoHorizontal(sinalizacaoRows || []);
        setInformacoesDmt(dmtRows || []);
      } catch (err: any) {
        setError(err?.message || "Erro ao carregar RDO.");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [id]);

  const entradaGlobal = efetivo[0]?.entrada || "-";
  const saidaGlobal = efetivo[0]?.saida || "-";
  const totalArea = producao.reduce((s, p) => {
    if (p.area_m2 != null) return s + (parseFloat(String(p.area_m2)) || 0);
    const comp = parseFloat(String(p.comprimento_m || 0)) || 0;
    const larg = parseFloat(String(p.largura_m || 0)) || 0;
    return s + (comp && larg ? comp * larg : 0);
  }, 0);
  const totalTon = nfMassa.reduce((s, n) => s + (parseFloat(String(n.tonelagem || 0)) || 0), 0);
  const totalM3Concreto = nfConcreto.reduce((s, n) => s + (parseFloat(String(n.quantidade_m3 || 0)) || 0), 0);
  const totalAreaSinalizacao = sinalizacaoHorizontal.reduce((sum, s) => {
    const comp = parseFloat(String(s.comprimento_m || 0)) || 0;
    const larg = parseFloat(String(s.largura_m || 0)) || 0;
    return sum + (comp > 0 && larg > 0 ? comp * larg : 0);
  }, 0);
  const terceirosRows = Object.entries(efetivoTerceiros).flatMap(([empresa, nomes]) =>
    nomes.map((nome) => ({ empresa: empresa || "-", nome: nome || "-" })),
  );

  return (
    <div className="min-h-screen bg-page">
      <header className="px-4 py-3 bg-header-gradient shadow-lg space-y-2">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <LogoHomeButton className="h-10 object-contain" />
          <div className="flex-1 min-w-0">
            <span className="block font-display font-extrabold text-sm text-primary-foreground truncate">Visualizar RDO</span>
            <span className="block text-[11px] text-primary-foreground/80">Somente leitura</span>
          </div>
        </div>
        <NavigationTrail trail={trail} onSelect={goTo} />
      </header>

      <main className="max-w-4xl mx-auto p-4 space-y-4">
        {loading ? (
          <div className="rdo-card py-10 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
          </div>
        ) : error ? (
          <div className="rdo-card py-8 text-sm text-destructive">{error}</div>
        ) : !rdo ? (
          <div className="rdo-card py-8 text-sm text-muted-foreground">RDO não encontrado.</div>
        ) : (
          <>
            {/* Cabeçalho */}
            <div className="rounded-xl border border-blue-200 bg-blue-50 text-blue-900 px-4 py-3 text-sm font-medium">
              👁️ Visualização — RDO de {rdo.responsavel || rdo.encarregado || "Responsável"}
            </div>

            <div className="rdo-card space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <Info label="Obra / OGS" value={rdo.obra_nome || "-"} />
                <Info label="Local" value={(rdo as any).local || "-"} />
                <Info label="Data" value={fmtDate(rdo.data)} />
                <Info label="Turno" value={rdo.turno || "-"} />
                <Info label="Clima" value={rdo.clima || "-"} />
                <Info label="Encarregado" value={rdo.encarregado || rdo.responsavel || "-"} />
                <Info label="Engenheiro responsável" value={rdo.engenheiro_responsavel || "-"} />
                <Info label="Preenchido por" value={rdo.preenchido_por || "-"} />
                {rdo.editado_em && (
                  <Info
                    label="Última edição"
                    value={`por ${rdo.editado_por_nome || "usuário interno"} em ${fmtDateTime(rdo.editado_em)}`}
                  />
                )}
                <Info label="Tipo RDO" value={rdo.tipo_rdo || "-"} />
                {rdo.tipo_rdo === "INFRAESTRUTURA" && <Info label="Empreiteiro" value={rdo.empreiteiro || "-"} />}
                <Info label="Efetivo (pessoas)" value={String(efetivo.length)} />
              </div>
            </div>

            {/* Efetivo Fremix */}
            {efetivo.length > 0 && (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">
                  👷 EFETIVO <span className="text-operational">({efetivo.length})</span> — {entradaGlobal} ÀS {saidaGlobal}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/40 text-muted-foreground">
                        <th className="text-left p-2 border border-border w-8">#</th>
                        <th className="text-left p-2 border border-border">Nome</th>
                        <th className="text-left p-2 border border-border">Função</th>
                        <th className="text-left p-2 border border-border w-20">Entrada</th>
                        <th className="text-left p-2 border border-border w-20">Saída</th>
                      </tr>
                    </thead>
                    <tbody>
                      {efetivo.map((p, i) => (
                        <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-muted/10"}>
                          <td className="p-2 border border-border text-muted-foreground">{i + 1}</td>
                          <td className="p-2 border border-border font-medium">{p.nome}</td>
                          <td className="p-2 border border-border text-muted-foreground">{p.funcao}</td>
                          <td className="p-2 border border-border text-center">{p.entrada}</td>
                          <td className="p-2 border border-border text-center">{p.saida}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Efetivo Terceirizado */}
            <div className="rdo-card space-y-3">
              <p className="text-sm font-display font-bold flex items-center gap-2 text-amber-700">
                <HardHat className="w-4 h-4" /> Efetivo Terceirizado ({terceirosRows.length})
              </p>
              {terceirosRows.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">Nenhum efetivo terceirizado informado neste RDO.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-amber-200/90 text-amber-950">
                        <th className="text-left p-2 border border-amber-300 w-8">#</th>
                        <th className="text-left p-2 border border-amber-300">Empresa</th>
                        <th className="text-left p-2 border border-amber-300">Funcionário</th>
                      </tr>
                    </thead>
                    <tbody>
                      {terceirosRows.map((t, i) => (
                        <tr key={`${t.empresa}-${t.nome}-${i}`} className={i % 2 === 0 ? "bg-white" : "bg-amber-100/45"}>
                          <td className="p-2 border border-amber-300 text-muted-foreground">{i + 1}</td>
                          <td className="p-2 border border-amber-300 font-semibold text-amber-900">{t.empresa}</td>
                          <td className="p-2 border border-amber-300 text-foreground">{t.nome}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Equipamentos */}
            {equipamentos.length > 0 && (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">🚜 EQUIPAMENTOS <span className="text-operational">({equipamentos.length})</span></p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/40 text-muted-foreground">
                        <th className="text-left p-2 border border-border">Frota/CC</th>
                        <th className="text-left p-2 border border-border">Equipamento</th>
                        <th className="text-left p-2 border border-border">Modelo</th>
                        <th className="text-left p-2 border border-border">Empresa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {equipamentos.map((e, i) => (
                        <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-muted/10"}>
                          <td className="p-2 border border-border font-medium">{labelFrotaEquip(e)}</td>
                          <td className="p-2 border border-border">{e.sub_tipo || e.tipo || e.categoria || "-"}{e.caminhao_frota && <span className="block text-muted-foreground">veio no {e.caminhao_frota}</span>}</td>
                          <td className="p-2 border border-border text-muted-foreground">{labelModeloEquip(e)}</td>
                          <td className="p-2 border border-border text-muted-foreground">{e.empresa_dona || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {naoUtilizados.length > 0 && (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">EQUIPAMENTOS QUE NÃO VIERAM</p>
                <ul className="text-xs space-y-1">
                  {naoUtilizados.map((x, i) => <li key={i}><strong>{x.tipo}</strong>{x.caminhao && ` (caminhão ${x.caminhao})`}: {x.motivo}</li>)}
                </ul>
              </div>
            )}

            {/* NFs de Massa */}
            {nfMassa.length > 0 && (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">📋 NOTAS FISCAIS DE MASSA</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/40 text-muted-foreground">
                        <th className="text-left p-2 border border-border">NF</th>
                        <th className="text-left p-2 border border-border">Placa</th>
                        <th className="text-left p-2 border border-border">Usina</th>
                        <th className="text-right p-2 border border-border">Tonelagem</th>
                        <th className="text-left p-2 border border-border">Material</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nfMassa.map((n, i) => (
                        <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-muted/10"}>
                          <td className="p-2 border border-border font-medium">{n.nf || "-"}</td>
                          <td className="p-2 border border-border">{n.placa || "-"}</td>
                          <td className="p-2 border border-border text-muted-foreground">{n.usina || "-"}</td>
                          <td className="p-2 border border-border text-right">{n.tonelagem ?? "-"}</td>
                          <td className="p-2 border border-border text-muted-foreground">{n.tipo_material || "-"}</td>
                        </tr>
                      ))}
                      <tr className="bg-muted/40 font-bold">
                        <td colSpan={3} className="p-2 border border-border text-right">TOTAL</td>
                        <td className="text-operational-value p-2 border border-border text-right">{totalTon.toFixed(2)}</td>
                        <td className="p-2 border border-border" />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* NFs de Concreto */}
            {nfConcreto.length > 0 && (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">🏛️ NOTAS FISCAIS DE CONCRETO</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/40 text-muted-foreground">
                        <th className="text-left p-2 border border-border">NF</th>
                        <th className="text-left p-2 border border-border">Equipamento</th>
                        <th className="text-right p-2 border border-border">Quantidade (m³)</th>
                        <th className="text-left p-2 border border-border">Tipo Concreto</th>
                        <th className="text-left p-2 border border-border">Fornecedor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nfConcreto.map((n, i) => (
                        <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-muted/10"}>
                          <td className="p-2 border border-border font-medium">{n.nf || "-"}</td>
                          <td className="p-2 border border-border text-muted-foreground">{n.equipamento || "-"}</td>
                          <td className="p-2 border border-border text-right">{n.quantidade_m3 ?? "-"}</td>
                          <td className="p-2 border border-border text-muted-foreground">{n.tipo_concreto || "-"}</td>
                          <td className="p-2 border border-border text-muted-foreground">{n.fornecedor || "-"}</td>
                        </tr>
                      ))}
                      <tr className="bg-muted/40 font-bold">
                        <td colSpan={2} className="p-2 border border-border text-right">TOTAL</td>
                        <td className="text-operational-value p-2 border border-border text-right">{totalM3Concreto.toFixed(2)}</td>
                        <td className="p-2 border border-border" colSpan={2} />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Produção */}
            {producao.length > 0 && (() => {
              const isInfra = rdo.tipo_rdo === "INFRAESTRUTURA";
              return (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">🏗️ PRODUÇÃO DO DIA</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-muted/40 text-muted-foreground">
                        <th className="text-left p-2 border border-border">Serviço</th>
                        <th className="text-left p-2 border border-border">Sentido/Faixa</th>
                        {isInfra && <th className="text-center p-2 border border-border">Retrabalho</th>}
                        <th className="text-right p-2 border border-border">Comp(m)</th>
                        <th className="text-right p-2 border border-border">Larg(m)</th>
                        <th className="text-right p-2 border border-border">Área(m²)</th>
                        <th className="text-right p-2 border border-border">Esp(cm)</th>
                        <th className="text-right p-2 border border-border">Volume(m³)</th>
                        {!isInfra && <th className="text-right p-2 border border-border">Dens.</th>}
                        {!isInfra && <th className="text-right p-2 border border-border">Ton</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {producao.map((p, i) => {
                          const comp = parseFloat(String(p.comprimento_m || 0)) || 0;
                          const larg = parseFloat(String(p.largura_m || 0)) || 0;
                          const esp = parseFloat(String(p.espessura_cm || 0)) || 0;
                          const areaCalc = comp && larg ? Math.round(comp * larg * 100) / 100 : null;
                          const volCalc = areaCalc && esp ? Math.round(areaCalc * (esp / 100) * 1000) / 1000 : null;
                          const areaDisplay = p.area_m2 != null ? p.area_m2 : areaCalc;
                          const volDisplay = p.volume_m3 != null ? p.volume_m3 : volCalc;
                          return (
                        <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-muted/10"}>
                          <td className="p-2 border border-border font-medium">{p.tipo_servico || "-"}</td>
                          <td className="p-2 border border-border text-muted-foreground">{p.sentido_faixa || p.sentido || "-"}</td>
                          {isInfra && <td className="p-2 border border-border text-center font-semibold">{p.is_retrabalho ? "SIM" : "NÃO"}</td>}
                          <td className="p-2 border border-border text-right">{p.comprimento_m ?? "-"}</td>
                          <td className="p-2 border border-border text-right">{p.largura_m ?? "-"}</td>
                          <td className="p-2 border border-border text-right">{areaDisplay ?? "-"}</td>
                          <td className="p-2 border border-border text-right">{p.espessura_cm ?? "-"}</td>
                          <td className="p-2 border border-border text-right">{volDisplay ?? "-"}</td>
                          {!isInfra && <td className="p-2 border border-border text-right">{p.densidade ?? "-"}</td>}
                          {!isInfra && <td className="p-2 border border-border text-right">{p.tonelagem ?? "-"}</td>}
                        </tr>
                          );
                        })}
                      <tr className="bg-muted/40 font-bold">
                        <td colSpan={isInfra ? 5 : 4} className="p-2 border border-border text-right">TOTAL</td>
                        <td className="text-operational-value p-2 border border-border text-right">{totalArea.toFixed(2)}</td>
                        <td colSpan={isInfra ? 2 : 4} className="p-2 border border-border" />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              );
            })()}

            {/* Sinalização Horizontal */}
            {sinalizacaoHorizontal.length > 0 && (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">🛣️ SINALIZAÇÃO HORIZONTAL <span className="text-operational">({sinalizacaoHorizontal.length})</span></p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-blue-50 text-blue-900">
                        <th className="text-left p-2 border border-blue-200">Tipo</th>
                        <th className="text-left p-2 border border-blue-200">Sentido</th>
                        <th className="text-left p-2 border border-blue-200">Faixa</th>
                        <th className="text-left p-2 border border-blue-200">Est. Ini</th>
                        <th className="text-left p-2 border border-blue-200">Est. Fim</th>
                        <th className="text-right p-2 border border-blue-200">Qtd</th>
                        <th className="text-right p-2 border border-blue-200">Taxas</th>
                        <th className="text-right p-2 border border-blue-200">Comp(m)</th>
                        <th className="text-right p-2 border border-blue-200">Larg(m)</th>
                        <th className="text-right p-2 border border-blue-200">Área(m²)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sinalizacaoHorizontal.map((s, i) => {
                        const comp = parseFloat(String(s.comprimento_m || 0)) || 0;
                        const larg = parseFloat(String(s.largura_m || 0)) || 0;
                        const area = comp > 0 && larg > 0 ? comp * larg : null;
                        return (
                          <tr key={s.id || i} className={i % 2 === 0 ? "bg-white" : "bg-blue-50/40"}>
                            <td className="p-2 border border-blue-200 font-medium">{s.tipo || "-"}</td>
                            <td className="p-2 border border-blue-200">{s.sentido || "-"}</td>
                            <td className="p-2 border border-blue-200">{s.faixa || "-"}</td>
                            <td className="p-2 border border-blue-200">{s.estaca_inicial || "-"}</td>
                            <td className="p-2 border border-blue-200">{s.estaca_final || "-"}</td>
                            <td className="p-2 border border-blue-200 text-right">{s.quantidade ?? "-"}</td>
                            <td className="p-2 border border-blue-200 text-right">{s.quantidade_taxas ?? "-"}</td>
                            <td className="p-2 border border-blue-200 text-right">{s.comprimento_m ?? "-"}</td>
                            <td className="p-2 border border-blue-200 text-right">{s.largura_m ?? "-"}</td>
                            <td className="p-2 border border-blue-200 text-right">{area != null ? area.toFixed(2) : "-"}</td>
                          </tr>
                        );
                      })}
                      <tr className="bg-blue-100/70 font-bold">
                        <td colSpan={9} className="p-2 border border-blue-200 text-right">TOTAL ÁREA</td>
                        <td className="text-operational-value p-2 border border-blue-200 text-right">{totalAreaSinalizacao.toFixed(2)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Informações de DMT */}
            {informacoesDmt.length > 0 && (
              <div className="rdo-card space-y-2">
                <p className="text-sm font-display font-bold text-primary">📏 INFORMAÇÕES DE DMT</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-cyan-50 text-cyan-900">
                        <th className="text-left p-2 border border-cyan-200 w-8">#</th>
                        <th className="text-right p-2 border border-cyan-200">DMT Usina (km)</th>
                        <th className="text-right p-2 border border-cyan-200">DMT Canteiro (km)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {informacoesDmt.map((d, i) => (
                        <tr key={d.id || i} className={i % 2 === 0 ? "bg-white" : "bg-cyan-50/35"}>
                          <td className="p-2 border border-cyan-200">{i + 1}</td>
                          <td className="p-2 border border-cyan-200 text-right">{d.dmt_usina_km ?? "-"}</td>
                          <td className="p-2 border border-cyan-200 text-right">{d.dmt_canteiro_km ?? "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Observações Gerais */}
            <div className="rdo-card space-y-2">
              <p className="text-sm font-display font-bold text-primary">📝 Observações Gerais</p>
              <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm whitespace-pre-wrap">
                {rdo.observacoes_gerais?.trim() || "Nenhuma observação geral informada."}
              </div>
            </div>

            {/* Validações */}
            <div className="rdo-card space-y-3">
              <p className="text-sm font-display font-bold text-primary">Validações</p>
              <div className={`flex items-start gap-3 rounded-xl p-3 border text-sm ${
                rdo.validado_encarregado ? "bg-green-50 border-green-200"
                : rdo.nao_aprovado_encarregado ? "bg-red-50 border-red-200"
                : "bg-muted/30 border-border"
              }`}>
                <div className="mt-0.5">
                  {rdo.validado_encarregado ? <CheckCircle2 className="w-4 h-4 text-green-600" />
                  : rdo.nao_aprovado_encarregado ? <XCircle className="w-4 h-4 text-red-600" />
                  : <Clock className="w-4 h-4 text-operational-neutral" />}
                </div>
                <div className="flex-1">
                  <p className="font-semibold text-foreground">Encarregado</p>
                  <p className={`text-xs mt-0.5 ${rdo.validado_encarregado ? "text-green-700" : rdo.nao_aprovado_encarregado ? "text-red-700" : "text-operational-neutral"}`}>
                    {rdo.validado_encarregado ? "Aprovado" : rdo.nao_aprovado_encarregado ? "Não aprovado" : "Aguardando validação"}
                  </p>
                  {rdo.nao_aprovado_encarregado && rdo.motivo_rejeicao_enc && (
                    <p className="text-xs text-red-600 mt-1">Motivo: {rdo.motivo_rejeicao_enc}</p>
                  )}
                </div>
              </div>

              <div className={`flex items-start gap-3 rounded-xl p-3 border text-sm ${
                rdo.status_validacao === "validado" ? "bg-green-50 border-green-200"
                : rdo.status_validacao === "rejeitado" ? "bg-red-50 border-red-200"
                : "bg-muted/30 border-border"
              }`}>
                <div className="mt-0.5">
                  {rdo.status_validacao === "validado" ? <CheckCircle2 className="w-4 h-4 text-green-600" />
                  : rdo.status_validacao === "rejeitado" ? <XCircle className="w-4 h-4 text-red-600" />
                  : <Clock className="w-4 h-4 text-operational-neutral" />}
                </div>
                <div className="flex-1">
                  <p className="font-semibold text-foreground">Engenheiro</p>
                  <p className={`text-xs mt-0.5 ${rdo.status_validacao === "validado" ? "text-green-700" : rdo.status_validacao === "rejeitado" ? "text-red-700" : "text-operational-neutral"}`}>
                    {rdo.status_validacao === "validado" ? "Validado" : rdo.status_validacao === "rejeitado" ? "Rejeitado" : "Aguardando validação"}
                  </p>
                  {rdo.status_validacao === "rejeitado" && rdo.motivo_rejeicao_eng && (
                    <p className="text-xs text-red-600 mt-1">Motivo: {rdo.motivo_rejeicao_eng}</p>
                  )}
                  {rdo.validado_em && (
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {new Date(rdo.validado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <Button variant="outline" className="w-full" onClick={goBack}>
              ← Voltar
            </Button>
          </>
        )}
      </main>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/40 p-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="font-medium break-words">{value}</p>
    </div>
  );
}
