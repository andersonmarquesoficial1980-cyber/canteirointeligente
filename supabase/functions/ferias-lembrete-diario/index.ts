/**
 * ferias-lembrete-diario — push 1 dia antes do início das férias programadas.
 * Disparo: pg_cron (header x-workflux-ferias-secret). Fonte: vacation_records (mesma da Programação de Férias).
 * Destinatários (sem repetir): responsável da equipe do funcionário (ci_equipes.responsavel_employee_id -> profiles.employee_id)
 * e quem tem user_permissions.modulo_gestao_pessoas. ?dry=1 só devolve quem receberia, sem enviar; ?dia=YYYY-MM-DD simula o "amanhã".
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const COMPANY_ID = Deno.env.get("WORKFLUX_COMPANY_ID") || "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const ymdSP = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
const br = (iso: string) => iso.split("-").reverse().join("/");
const norm = (s?: string | null) => (s || "").trim().toUpperCase();
function safeEq(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

Deno.serve(async (req) => {
  const secret = Deno.env.get("FERIAS_LEMBRETE_CRON_SECRET") || "";
  const got = req.headers.get("x-workflux-ferias-secret") || "";
  if (!secret || !safeEq(secret, got)) return new Response(null, { status: 401 });

  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";
  const amanha = url.searchParams.get("dia") || ymdSP(new Date(Date.now() + 24 * 3600 * 1000));
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: regs, error } = await sb.from("vacation_records").select("employee_id,data_inicio,data_fim,dias")
    .eq("company_id", COMPANY_ID).eq("data_inicio", amanha).neq("workflow_status", "nao_confirmada");
  if (error) return json({ ok: false, error: error.message }, 500);
  if (!regs || regs.length === 0) return json({ ok: true, enviado: false, motivo: "nenhuma férias começa em " + amanha });

  const ids = [...new Set(regs.map((r: any) => r.employee_id))];
  const [emps, eqs, perms] = await Promise.all([
    sb.from("employees").select("id,name,equipe").in("id", ids),
    sb.from("ci_equipes").select("nome,responsavel_employee_id").eq("ativa", true),
    sb.from("user_permissions").select("user_id").eq("company_id", COMPANY_ID).eq("modulo_gestao_pessoas", true),
  ]);
  if (emps.error || eqs.error || perms.error) return json({ ok: false, error: (emps.error || eqs.error || perms.error)!.message }, 500);

  const respPorEquipe = new Map<string, string>();
  for (const e of eqs.data || []) if (e.responsavel_employee_id) respPorEquipe.set(norm(e.nome), e.responsavel_employee_id);
  const respIds = [...new Set(respPorEquipe.values())];
  const { data: profResp } = respIds.length
    ? await sb.from("profiles").select("user_id,employee_id").eq("company_id", COMPANY_ID).in("employee_id", respIds)
    : { data: [] as any[] };
  const userDoResp = new Map<string, string>();
  for (const p of profResp || []) if (p.employee_id && p.user_id) userDoResp.set(p.employee_id, p.user_id);

  const rh = new Set<string>((perms.data || []).map((p: any) => p.user_id));
  const porUsuario = new Map<string, string[]>();
  const sem_responsavel: string[] = [];
  const add = (uid: string, linha: string) => { const a = porUsuario.get(uid) || []; if (!a.includes(linha)) a.push(linha); porUsuario.set(uid, a); };

  for (const r of regs as any[]) {
    const emp = (emps.data || []).find((e: any) => e.id === r.employee_id);
    if (!emp) continue;
    const linha = `${emp.name}${emp.equipe ? ` (${emp.equipe})` : ""}: ${br(r.data_inicio)} → ${br(r.data_fim)}`;
    const respId = respPorEquipe.get(norm(emp.equipe));
    const respUser = respId ? userDoResp.get(respId) : undefined;
    if (respUser) add(respUser, linha); else sem_responsavel.push(emp.name);
    for (const u of rh) add(u, linha);
  }

  const resumo = [...porUsuario.entries()].map(([user_id, linhas]) => ({ user_id, linhas }));
  if (dry) return json({ ok: true, dry: true, amanha, destinatarios: resumo, sem_responsavel_vinculado: sem_responsavel });

  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return json({ ok: false, error: "VAPID ausente" }, 500);
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:suporte@workflux.com.br", pub, priv);

  let enviados = 0, semAparelho = 0;
  for (const { user_id, linhas } of resumo) {
    const { data: subs } = await sb.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", user_id);
    if (!subs || subs.length === 0) { semAparelho++; continue; }
    const title = linhas.length === 1 ? "🏖️ Férias começam amanhã" : `🏖️ ${linhas.length} férias começam amanhã`;
    const payload = JSON.stringify({ title, body: linhas.slice(0, 4).join("\n") + (linhas.length > 4 ? `\n+${linhas.length - 4}` : ""), url: "/gestao-pessoas/ferias?filtro=programadas" });
    for (const s of subs) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); enviados++; }
      catch (err: any) { if (err?.statusCode === 404 || err?.statusCode === 410) await sb.from("push_subscriptions").delete().eq("id", s.id); }
    }
  }
  console.log("ferias-lembrete-diario", amanha, JSON.stringify({ enviados, semAparelho, sem_responsavel }));
  return json({ ok: true, amanha, enviados, usuarios_sem_aparelho: semAparelho, sem_responsavel_vinculado: sem_responsavel });
});
