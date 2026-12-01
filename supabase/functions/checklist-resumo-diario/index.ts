/**
 * checklist-resumo-diario — resumo diário de checklists para Gestão de Frotas / Manutenção.
 * Disparo: pg_cron (header x-workflux-checklist-secret). Canais: WhatsApp (Meta Cloud API) e e-mail (Resend).
 * Destinatários: tabela checklist_avisos_destinatarios. Sem cadastro => não envia nada.
 * ?force=1 envia mesmo sem pendências (teste); ?dry=1 só devolve o texto, sem enviar.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const COMPANY_ID = Deno.env.get("WORKFLUX_COMPANY_ID") || "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const APP_URL = "https://app.workflux.com.br/gestao-frotas/checklist";

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const ymdSP = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const br = (iso: string) => iso.split("-").reverse().join("/");

function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CHECKLIST_RESUMO_CRON_SECRET") || "";
  const got = req.headers.get("x-workflux-checklist-secret") || "";
  if (!secret || !safeEq(secret, got)) return new Response(null, { status: 401 });

  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "1";
  const dry = url.searchParams.get("dry") === "1";

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const hoje = ymdSP(new Date());
  const ontem = ymdSP(new Date(Date.now() - 24 * 3600 * 1000));

  const [dy, cl, oc] = await Promise.all([
    sb.from("equipment_diaries").select("equipment_fleet, period, operator_name, preop_checklist_id, checklist_submitted_at")
      .eq("company_id", COMPANY_ID).eq("date", ontem).neq("status", "rascunho").in("work_status", ["Trabalhando", "Em Transporte"]).limit(3000),
    sb.from("equipment_preop_checklists").select("equipment_fleet, period, submitted_at").is("anulado_em", null).eq("company_id", COMPANY_ID).eq("date", ontem).limit(3000),
    sb.from("equipamentos_ocorrencias").select("frota, titulo, created_at").eq("company_id", COMPANY_ID).eq("origem", "checklist").eq("status", "ABERTA").order("created_at", { ascending: false }).limit(200),
  ]);
  if (dy.error || cl.error || oc.error) return json({ ok: false, error: (dy.error || cl.error || oc.error)!.message }, 500);

  const key = (f: string, p: string) => `${(f || "").trim().toUpperCase()}|${p}`;
  const feitos = new Set((cl.data || []).map((c: any) => key(c.equipment_fleet, c.period)));
  const semMap = new Map<string, string>();
  for (const d of dy.data || []) {
    if (d.preop_checklist_id || d.checklist_submitted_at) continue;
    const k = key(d.equipment_fleet, d.period);
    if (!feitos.has(k) && !semMap.has(k)) semMap.set(k, `${d.equipment_fleet} (${d.period}) — ${d.operator_name || "sem operador"}`);
  }
  const sem = [...semMap.values()].sort();

  // Fora do prazo: diurno até 8h do dia; noturno no dia a partir das 16h (Brasília)
  const fora = (cl.data || []).filter((c: any) => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(c.submitted_at));
    const g = (t: string) => p.find((x) => x.type === t)!.value;
    const d = `${g("year")}-${g("month")}-${g("day")}`; const h = Number(g("hour")) % 24; const m = Number(g("minute"));
    if (d !== ontem) return true;
    if (c.period === "diurno") return !(h < 8 || (h === 8 && m === 0));
    return h < 16;
  }).length;
  const total = (cl.data || []).length;
  const abertas = oc.data || [];

  if (!force && sem.length === 0 && abertas.length === 0 && fora === 0) return json({ ok: true, enviado: false, motivo: "sem pendências" });

  const linhas: string[] = [];
  linhas.push(`📋 Checklists — resumo de ${br(ontem)}`);
  linhas.push(`• ${total} checklist(s) enviados; ${fora} fora do prazo.`);
  linhas.push(`• ${sem.length} equipamento(s) operaram sem checklist.`);
  linhas.push(`• ${abertas.length} ocorrência(s) NÃO CONFORME abertas para a Manutenção.`);
  const detSem = sem.slice(0, 15).map((s) => `   - ${s}`);
  if (detSem.length) { linhas.push("", "Operaram sem checklist:", ...detSem); if (sem.length > 15) linhas.push(`   ... e mais ${sem.length - 15}`); }
  const detOc = abertas.slice(0, 8).map((o: any) => `   - ${o.frota}: ${o.titulo}`);
  if (detOc.length) { linhas.push("", "NÃO CONFORME abertos:", ...detOc); if (abertas.length > 8) linhas.push(`   ... e mais ${abertas.length - 8}`); }
  linhas.push("", `Painel: ${APP_URL}`);
  const texto = linhas.join("\n");
  if (dry) return json({ ok: true, dry: true, texto });

  const { data: dest, error: dErr } = await sb.from("checklist_avisos_destinatarios").select("nome, whatsapp, email, via_whatsapp, via_email").eq("company_id", COMPANY_ID).eq("ativo", true);
  if (dErr) return json({ ok: false, error: dErr.message }, 500);
  if (!dest || dest.length === 0) return json({ ok: true, enviado: false, motivo: "nenhum destinatário cadastrado", texto });

  const resultados: any[] = [];
  const waToken = Deno.env.get("META_WHATSAPP_TOKEN") || Deno.env.get("META_TOKEN") || "";
  const waPhone = Deno.env.get("META_PHONE_NUMBER_ID") || Deno.env.get("META_PHONE_ID") || "";
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">${texto.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</div>`;

  for (const d of dest) {
    if (d.via_whatsapp && d.whatsapp && waToken && waPhone) {
      try {
        const r = await fetch(`https://graph.facebook.com/v19.0/${waPhone}/messages`, {
          method: "POST", headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ messaging_product: "whatsapp", to: d.whatsapp.replace(/\D/g, ""), type: "text", text: { body: texto } }),
        });
        const b = await r.json().catch(() => ({}));
        resultados.push({ nome: d.nome, canal: "whatsapp", ok: r.ok, erro: r.ok ? undefined : (b?.error?.message || `HTTP ${r.status}`) });
      } catch (e) { resultados.push({ nome: d.nome, canal: "whatsapp", ok: false, erro: String(e) }); }
    }
    if (d.via_email && d.email && resendKey) {
      try {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: "Workflux <onboarding@resend.dev>", to: [d.email], subject: `Checklists ${br(ontem)}: ${sem.length} sem checklist, ${abertas.length} NÃO CONFORME abertos`, html }),
        });
        const b = await r.json().catch(() => ({}));
        resultados.push({ nome: d.nome, canal: "email", ok: r.ok, erro: r.ok ? undefined : (b?.message || `HTTP ${r.status}`) });
      } catch (e) { resultados.push({ nome: d.nome, canal: "email", ok: false, erro: String(e) }); }
    }
  }
  console.log("checklist-resumo-diario", hoje, JSON.stringify(resultados));
  return json({ ok: true, enviado: true, resultados });
});
