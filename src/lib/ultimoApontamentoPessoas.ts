/**
 * Último apontamento por pessoa — MESMA regra da Central de Operações (aba Pessoas):
 * presença = citado no RDO enviado (efetivo, inclusive nomes agrupados "|||" e o encarregado), operador/motorista
 * em diário de equipamento enviado e manual, engenheiro no RDO Técnico ou alocado no Programador.
 * RDO rascunho ou automático não conta.
 */
import { addDaysLocalISO, toSaoPauloISODate } from "@/lib/date-local";
import { norm, ogsKey, situacaoPessoas, type EmployeeBase, type FontePresenca, type PresencaRdo } from "@/lib/centralOperacoes";

export const JANELA_APONTAMENTO_DIAS = 30;
export type UltimoApontamento = { data: string; fonte: FontePresenca | null; obra: string };

async function readAll<T = any>(build: (from: number, to: number) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if ((data || []).length < 1000) return out;
    if (out.length >= 50000) throw new Error("Volume de dados acima do limite do painel.");
  }
}
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function carregarUltimoApontamento(sb: any, companyId: string, pessoas: EmployeeBase[]): Promise<Record<string, UltimoApontamento>> {
  const hoje = toSaoPauloISODate();
  const ini = addDaysLocalISO(new Date(`${hoje}T12:00:00`), -JANELA_APONTAMENTO_DIAS);
  const [diarios, rdos, ogs, rdoTec, perfis, alocacoes] = await Promise.all([
    readAll<any>((f, t) => sb.from("equipment_diaries").select("date,ogs_number,operator_name,operator_id,operator_solo,operator_solo_id,status,is_auto").eq("company_id", companyId).gte("date", ini).order("date").order("id").range(f, t)),
    readAll<any>((f, t) => sb.from("rdo_diarios").select("id,data,obra_nome,ogs_id,equipe,encarregado,encarregado_employee_id,status_validacao,tipo_rdo").eq("company_id", companyId).gte("data", ini).order("data").order("id").range(f, t)),
    readAll<any>((f, t) => sb.from("ogs_reference").select("id,ogs_number").eq("company_id", companyId).order("id").range(f, t)),
    readAll<any>((f, t) => sb.from("rdo_engenheiro").select("engenheiro_id,data,ogs_number").eq("company_id", companyId).gte("data", ini).order("id").range(f, t)).catch(() => [] as any[]),
    readAll<any>((f, t) => sb.from("profiles").select("user_id,nome_completo").eq("company_id", companyId).order("user_id").range(f, t)).catch(() => [] as any[]),
    readAll<any>((f, t) => sb.from("alocacao_diaria").select("employee_id,data,tipo,ogs_number").eq("company_id", companyId).gte("data", ini).order("id").range(f, t)).catch(() => [] as any[]),
  ]);
  const validos = rdos.filter((r) => norm(r.status_validacao) !== "RASCUNHO" && norm(r.tipo_rdo) !== "AUTOMATICO");
  const rdoPorId = new Map(validos.map((r: any) => [r.id, r]));
  const ogsPorId = new Map(ogs.map((o: any) => [o.id, o]));
  const ids = validos.map((r: any) => r.id);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  const efetivo = (await Promise.all(chunks.map((c) =>
    readAll<any>((f, t) => sb.from("rdo_efetivo").select("rdo_id,nome,employee_id").in("rdo_id", c).order("id").range(f, t))))).flat();

  const presencas: PresencaRdo[] = [];
  for (const ef of efetivo) {
    const r: any = rdoPorId.get(ef.rdo_id); if (!r?.data) continue;
    const o: any = r.ogs_id ? ogsPorId.get(r.ogs_id) : undefined;
    const base = { data: r.data, obra: r.obra_nome, ogs: ogsKey(o?.ogs_number) || ogsKey(r.obra_nome), equipe: r.equipe || "" };
    const nomes = (ef.nome || "").split("|||").map((n: string) => n.trim()).filter(Boolean);
    if (!nomes.length) presencas.push({ employee_id: ef.employee_id, nome: null, ...base });
    nomes.forEach((n: string, i: number) => presencas.push({ employee_id: i === 0 ? ef.employee_id : null, nome: n, ...base }));
  }
  for (const r of validos as any[]) {
    if (!r.data || !(r.encarregado_employee_id || r.encarregado)) continue;
    const o: any = r.ogs_id ? ogsPorId.get(r.ogs_id) : undefined;
    presencas.push({ employee_id: r.encarregado_employee_id || null, nome: r.encarregado || null, data: r.data, obra: r.obra_nome, ogs: ogsKey(o?.ogs_number) || ogsKey(r.obra_nome), equipe: r.equipe || "", fonte: "rdo" });
  }
  for (const d of diarios) {
    if (d.is_auto === true || norm(d.status) !== "ENVIADO" || !d.date) continue;
    const id = d.operator_id || d.operator_solo_id || null; const nome = txt(d.operator_name) || txt(d.operator_solo) || null;
    if (id || nome) presencas.push({ employee_id: id, nome, data: d.date, obra: d.ogs_number || "", ogs: ogsKey(d.ogs_number), equipe: "", fonte: "diario" });
  }
  const nomePerfil = new Map<string, string | null>(perfis.map((p: any): [string, string | null] => [p.user_id, p.nome_completo]));
  for (const t of rdoTec) { const nome = nomePerfil.get(t.engenheiro_id); if (nome && t.data) presencas.push({ employee_id: null, nome, data: t.data, obra: t.ogs_number || "", ogs: ogsKey(t.ogs_number), equipe: "", fonte: "rdo_tecnico" }); }
  for (const a of alocacoes) presencas.push({ employee_id: a.employee_id, nome: null, data: a.data, obra: a.tipo === "obra" ? a.ogs_number || "" : `(${a.tipo})`, ogs: a.tipo === "obra" ? ogsKey(a.ogs_number) : "", equipe: "", fonte: "programador" });

  // situacaoPessoas só olha status "ativo": forçamos para obter o último apontamento de TODOS (férias/afastados também).
  const sit = situacaoPessoas(pessoas.map((p) => ({ ...p, status: "ativo", data_demissao: null, data_admissao: null })), presencas, hoje, 4, true);
  const out: Record<string, UltimoApontamento> = {};
  for (const s of sit) if (s.ultimaData) out[s.id] = { data: s.ultimaData, fonte: s.ultimaFonte, obra: s.ultimaObra };
  return out;
}
