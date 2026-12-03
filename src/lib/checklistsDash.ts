/**
 * Agregação de checklists do Workflux para o Dashboard Checklists (WF Dashboards).
 * Fontes: pré-operação de equipamentos (inclui Comboio), checklist da Área de Abastecimento e inspeções SST.
 * Regra: NÃO CONFORME = entrada com status "nao_ok" (checklists) ou campo nao_conformidades preenchido (SST).
 */
import { supabase } from "@/integrations/supabase/client";
import { lerTudo } from "@/lib/combustivelDados";

export type OrigemChecklist = "equipamento" | "comboio" | "area" | "sst";
export const ORIGEM_CHK_LABEL: Record<OrigemChecklist, string> = {
  equipamento: "Pré-operação de equipamento",
  comboio: "Comboio",
  area: "Área de Abastecimento",
  sst: "Inspeção SST (obra)",
};
export const ORIGEM_CHK_COR: Record<OrigemChecklist, string> = { equipamento: "#2563eb", comboio: "#d97706", area: "#16a34a", sst: "#7c3aed" };
export const ORIGENS_CHK: OrigemChecklist[] = ["equipamento", "comboio", "area", "sst"];

export interface ChecklistLinha {
  id: string;
  rawId: string;
  origem: OrigemChecklist;
  data: string;
  turno: string;
  ref: string;
  tipo: string;
  responsavel: string;
  ogs: string;
  total: number;
  ok: number;
  nc: number;
  na: number;
  itensNc: string[];
}

export interface ChecklistsResultado { linhas: ChecklistLinha[]; nomesItens: Record<string, string> }

const chunk = <T,>(arr: T[], n: number) => { const o: T[][] = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };

function contar(entries: { status: string; item_id: string }[]) {
  let ok = 0, nc = 0, na = 0; const itensNc: string[] = [];
  for (const e of entries) {
    if (e.status === "nao_ok") { nc += 1; itensNc.push(e.item_id); } else if (e.status === "na") na += 1; else ok += 1;
  }
  return { total: entries.length, ok, nc, na, itensNc };
}

export async function carregarChecklists(companyId: string, ini: string, fim: string): Promise<ChecklistsResultado> {
  const sb = supabase as any;
  const [preop, area, sst] = await Promise.all([
    lerTudo<any>((f, t) => sb.from("equipment_preop_checklists")
      .select("id,date,period,equipment_fleet,equipment_type,truck_type,operator_name,ogs_number,equipment_preop_checklist_entries(status,item_id)")
      .eq("company_id", companyId).is("anulado_em", null).gte("date", ini).lte("date", fim)
      .order("date", { ascending: false }).order("id").range(f, t)),
    lerTudo<any>((f, t) => sb.from("abastecimento_area_checklists")
      .select("id,date,period,responsavel_name,abastecimento_area_checklist_entries(status,item_id)")
      .eq("company_id", companyId).gte("date", ini).lte("date", fim)
      .order("date", { ascending: false }).order("id").range(f, t)),
    lerTudo<any>((f, t) => sb.from("sst_inspections")
      .select("id,data_inspecao,nome_obra,tecnico_responsavel,nao_conformidades,status")
      .eq("company_id", companyId).gte("data_inspecao", ini).lte("data_inspecao", fim)
      .order("data_inspecao", { ascending: false }).order("id").range(f, t)),
  ]);

  const linhas: ChecklistLinha[] = [
    ...preop.map((r): ChecklistLinha => ({
      id: `p${r.id}`, rawId: r.id, origem: r.truck_type === "Comboio" ? "comboio" : "equipamento", data: r.date, turno: r.period || "—",
      ref: r.equipment_fleet || "—", tipo: r.truck_type || r.equipment_type || "—", responsavel: r.operator_name || "—", ogs: r.ogs_number || "",
      ...contar(r.equipment_preop_checklist_entries || []),
    })),
    ...area.map((r): ChecklistLinha => ({
      id: `a${r.id}`, rawId: r.id, origem: "area", data: r.date, turno: r.period || "—", ref: "Área de Abastecimento", tipo: "Área de Abastecimento",
      responsavel: r.responsavel_name || "—", ogs: "", ...contar(r.abastecimento_area_checklist_entries || []),
    })),
    ...sst.filter((r: any) => (r.status || "").toLowerCase() !== "rascunho").map((r: any): ChecklistLinha => {
      const temNc = Boolean((r.nao_conformidades || "").trim());
      return { id: `s${r.id}`, rawId: r.id, origem: "sst", data: r.data_inspecao, turno: "—", ref: r.nome_obra || "—", tipo: "Inspeção SST", responsavel: r.tecnico_responsavel || "—", ogs: "",
        total: 1, ok: temNc ? 0 : 1, nc: temNc ? 1 : 0, na: 0, itensNc: [] };
    }),
  ].sort((a, b) => b.data.localeCompare(a.data));

  const ids = [...new Set(linhas.flatMap((l) => l.itensNc))];
  const nomesItens: Record<string, string> = {};
  for (const grupo of chunk(ids, 150)) {
    const { data } = await sb.from("checklist_items_standard").select("id,item_name").in("id", grupo);
    for (const i of data || []) nomesItens[i.id] = i.item_name;
  }
  return { linhas, nomesItens };
}

export const comNc = (l: ChecklistLinha) => l.nc > 0;

export function resumoChk(linhas: ChecklistLinha[]) {
  const total = linhas.length;
  const nc = linhas.filter(comNc).length;
  const itensNc = linhas.reduce((n, l) => n + l.nc, 0);
  const equipamentos = new Set(linhas.filter((l) => l.origem === "equipamento" || l.origem === "comboio").map((l) => l.ref)).size;
  return { total, conformes: total - nc, comNc: nc, pctNc: total ? (nc / total) * 100 : 0, itensNc, equipamentos };
}

export function porDiaOrigem(linhas: ChecklistLinha[]) {
  const m = new Map<string, Record<string, any>>();
  for (const l of linhas) { const x = m.get(l.data) || { data: l.data }; x[l.origem] = (x[l.origem] || 0) + 1; m.set(l.data, x); }
  return [...m.values()].sort((a, b) => String(a.data).localeCompare(String(b.data)));
}

export function porOrigemResultado(linhas: ChecklistLinha[]) {
  return ORIGENS_CHK.map((o) => {
    const l = linhas.filter((x) => x.origem === o);
    const nc = l.filter(comNc).length;
    return { origem: o, nome: ORIGEM_CHK_LABEL[o], conformes: l.length - nc, naoConformes: nc, total: l.length };
  }).filter((x) => x.total > 0);
}

export function topItensNc(linhas: ChecklistLinha[], nomes: Record<string, string>, n = 10) {
  const m = new Map<string, number>();
  for (const l of linhas) for (const id of l.itensNc) m.set(id, (m.get(id) || 0) + 1);
  return [...m.entries()].map(([id, qtd]) => ({ nome: nomes[id] || "Item removido do catálogo", qtd })).sort((a, b) => b.qtd - a.qtd).slice(0, n);
}

export function topRefNc(linhas: ChecklistLinha[], n = 10) {
  const m = new Map<string, number>();
  for (const l of linhas.filter(comNc)) m.set(l.ref, (m.get(l.ref) || 0) + 1);
  return [...m.entries()].map(([nome, qtd]) => ({ nome, qtd })).sort((a, b) => b.qtd - a.qtd).slice(0, n);
}

export interface ItemChecklist { itemName: string; status: "ok" | "nao_ok" | "na"; observation: string | null; photoUrl: string | null }
export interface DetalheChecklist { itens: ItemChecklist[]; texto?: string }

/** Itens de um checklist (carregados só quando a linha é expandida). Não conformes primeiro, depois a ordem do catálogo. */
export async function carregarItensChecklist(l: ChecklistLinha): Promise<DetalheChecklist> {
  const sb = supabase as any;
  if (l.origem === "sst") {
    const { data, error } = await sb.from("sst_inspections").select("nao_conformidades,seg_obs,epi_obs").eq("id", l.rawId).maybeSingle();
    if (error) throw error;
    const partes = [data?.nao_conformidades, data?.seg_obs && `Segurança: ${data.seg_obs}`, data?.epi_obs && `EPI: ${data.epi_obs}`].filter(Boolean);
    return { itens: [], texto: partes.join("\n\n") || "Sem observações registradas." };
  }
  const tabela = l.origem === "area" ? "abastecimento_area_checklist_entries" : "equipment_preop_checklist_entries";
  const fk = l.origem === "area" ? "area_checklist_id" : "preop_checklist_id";
  const { data, error } = await sb.from(tabela).select("item_id,status,observation,photo_url").eq(fk, l.rawId);
  if (error) throw error;
  const rows: any[] = data || [];
  const nomes: Record<string, string> = {};
  const ids = [...new Set(rows.map((r) => r.item_id))] as string[];
  for (const grupo of chunk(ids, 150)) {
    const { data: it } = await sb.from("checklist_items_standard").select("id,item_name").in("id", grupo);
    for (const i of it || []) nomes[i.id] = i.item_name;
  }
  const ordem = { nao_ok: 0, ok: 1, na: 2 } as Record<string, number>;
  const itens = rows
    .map((r): ItemChecklist => ({ itemName: nomes[r.item_id] || "Item removido do catálogo", status: r.status, observation: r.observation, photoUrl: r.photo_url }))
    .sort((a, b) => (ordem[a.status] ?? 1) - (ordem[b.status] ?? 1) || a.itemName.localeCompare(b.itemName, "pt-BR"));
  return { itens };
}
