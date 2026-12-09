import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { AfericaoRow, ChecklistResumo, EntradaRow, SaidaRow } from "@/lib/combustivelAgg";

/**
 * Fonte única de dados de Combustível (Abastecimento) por período.
 * Usada pelo Dashboard Combustível (WF Dashboards) e pelo Relatório Combustível (WF Relatórios).
 */
export const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
export const addDias = (iso: string, d: number) => { const x = new Date(`${iso}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
export const fmtData = (d: string) => d.split("-").reverse().join("/");
export const brl = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

/** Lê todas as páginas (limite do PostgREST) com ordenação estável. */
export async function lerTudo<T>(montar: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await montar(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if ((data?.length || 0) < 1000) break;
  }
  return out;
}

export type ChecklistLinha = ChecklistResumo & { turno: string; resp: string };

export function useCombustivelPeriodo(companyId: string | null, opts: { checklists?: boolean } = {}) {
  const comChecklists = opts.checklists !== false; // Checklists têm dashboard próprio em WF Dashboards
  const hoje = hojeSP();
  const [ini, setIni] = useState(`${hoje.slice(0, 8)}01`);
  const [fim, setFim] = useState(hoje);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [saidas, setSaidas] = useState<SaidaRow[]>([]);
  const [entradas, setEntradas] = useState<EntradaRow[]>([]);
  const [afericoes, setAfericoes] = useState<AfericaoRow[]>([]);
  const [chkArea, setChkArea] = useState<ChecklistLinha[]>([]);
  const [chkComboio, setChkComboio] = useState<ChecklistLinha[]>([]);
  const [saldoTanque, setSaldoTanque] = useState<number | null>(null);
  const [pendentes, setPendentes] = useState<EntradaRow[]>([]);
  const [reposicoes, setReposicoes] = useState<{ litros: number; tanque_id: string | null }[]>([]);
  const [saldoComboio, setSaldoComboio] = useState<number | null>(null);

  const carregar = useCallback(async () => {
    if (!companyId || !ini || !fim) return;
    setLoading(true); setErro(null);
    try {
      const sb = supabase as any;
      const [s, e, a, ca, cc, sal, pend, rep, salCb] = await Promise.all([
        lerTudo<SaidaRow>((f, t) => sb.from("abastecimentos").select("id,data,hora,litros,fonte,equipment_fleet,equipment_type,horimetro,km_odometro,ogs,fornecedor,lubrificador,autorizado_por,terceiro_placa,terceiro_modelo,comboio_fleet").eq("company_id", companyId).gte("data", ini).lte("data", fim).order("data", { ascending: false }).order("id").range(f, t)),
        lerTudo<EntradaRow>((f, t) => sb.from("abastecimento_tanque_entradas").select("id,data,hora,litros,valor_unitario,valor_total,fornecedor,nfe").eq("company_id", companyId).gte("data", ini).lte("data", fim).order("data", { ascending: false }).order("id").range(f, t)),
        lerTudo<AfericaoRow>((f, t) => sb.from("abastecimento_tanque_afericoes").select("id,data,hora,saldo_sistema,litros_medido,diferenca,leitura_bomba,litros_balde").eq("company_id", companyId).gte("data", ini).lte("data", fim).order("data", { ascending: false }).order("id").range(f, t)),
        comChecklists ? lerTudo<any>((f, t) => sb.from("abastecimento_area_checklists").select("id,date,period,responsavel_name,status_final,abastecimento_area_checklist_entries(status)").eq("company_id", companyId).gte("date", ini).lte("date", fim).order("date", { ascending: false }).order("id").range(f, t)) : Promise.resolve([] as any[]),
        comChecklists ? lerTudo<any>((f, t) => sb.from("equipment_preop_checklists").select("id,date,period,equipment_fleet,operator_name,equipment_preop_checklist_entries(status)").eq("company_id", companyId).is("anulado_em", null).eq("truck_type", "Comboio").gte("date", ini).lte("date", fim).order("date", { ascending: false }).order("id").range(f, t)) : Promise.resolve([] as any[]),
        sb.from("abastecimento_tanque_saldos").select("saldo_atual").eq("company_id", companyId).limit(1),
        sb.from("abastecimento_tanque_entradas").select("id,data,hora,litros,valor_unitario,valor_total,fornecedor,nfe").eq("company_id", companyId).is("valor_unitario", null).order("data", { ascending: false }).limit(500),
        lerTudo<any>((f, t) => sb.from("comboio_reposicoes").select("id,litros,tanque_id").eq("company_id", companyId).gte("data", ini).lte("data", fim).order("id").range(f, t)),
        sb.from("comboio_saldo").select("saldo_atual").eq("company_id", companyId),
      ]);
      setSaidas(s.map((r) => ({ ...r, litros: Number(r.litros) })));
      setEntradas(e.map((r) => ({ ...r, litros: Number(r.litros), valor_unitario: r.valor_unitario == null ? null : Number(r.valor_unitario), valor_total: r.valor_total == null ? null : Number(r.valor_total) })));
      setAfericoes(a.map((r) => ({ ...r, saldo_sistema: Number(r.saldo_sistema), litros_medido: Number(r.litros_medido), diferenca: Number(r.diferenca), leitura_bomba: r.leitura_bomba == null ? null : Number(r.leitura_bomba), litros_balde: r.litros_balde == null ? null : Number(r.litros_balde) })));
      const conv = (rows: any[], emb: string, ref: (r: any) => string) => rows.map((r) => {
        const itens: { status: string }[] = r[emb] || [];
        return { id: r.id, data: r.date, ref: ref(r), turno: r.period, resp: r.responsavel_name || r.operator_name || "—", naoConforme: itens.some((i) => i.status === "nao_ok") || r.status_final === "nao_conforme" };
      });
      setChkArea(conv(ca, "abastecimento_area_checklist_entries", () => "Área de Abastecimento"));
      setChkComboio(conv(cc, "equipment_preop_checklist_entries", (r) => r.equipment_fleet));
      setSaldoTanque(sal.data?.[0]?.saldo_atual == null ? null : Number(sal.data[0].saldo_atual));
      setReposicoes(rep.map((r: any) => ({ litros: Number(r.litros) || 0, tanque_id: r.tanque_id ?? null })));
      setSaldoComboio(salCb.data?.length ? (salCb.data as any[]).reduce((t, r) => t + (Number(r.saldo_atual) || 0), 0) : null);
      setPendentes((pend.data || []).map((r: any) => ({ ...r, litros: Number(r.litros) })));
    } catch (err: any) {
      console.error("useCombustivelPeriodo", err);
      setErro(err?.message || "Falha ao carregar os dados.");
    } finally {
      setLoading(false);
    }
  }, [companyId, ini, fim, comChecklists]);

  useEffect(() => { void carregar(); }, [carregar]);

  const preset = (dias: number | "mes" | "ano") => {
    setFim(hoje);
    setIni(dias === "mes" ? `${hoje.slice(0, 8)}01` : dias === "ano" ? `${hoje.slice(0, 4)}-01-01` : addDias(hoje, -dias));
  };

  return { ini, setIni, fim, setFim, loading, erro, setErro, saidas, entradas, afericoes, chkArea, chkComboio, saldoTanque, pendentes, reposicoes, saldoComboio, carregar, preset };
}
