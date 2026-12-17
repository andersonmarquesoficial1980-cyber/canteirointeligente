import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { canActOnTarget, isPlatformOwner, isUuid, loadActor } from "../_shared/adminTargetGuard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Supabase env vars ausentes");
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json(401, { error: "Missing authorization header" });

    const token = authHeader.replace("Bearer ", "");
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // Verificar quem está chamando
    const { data: { user: caller }, error: callerError } = await supabaseAdmin.auth.getUser(token);
    if (callerError || !caller) return json(401, { error: "Unauthorized" });

    const callerActor = await loadActor(supabaseAdmin, caller.id);
    if (!callerActor) return json(401, { error: "Unauthorized" });

    // Quem pode usar: admin/superadmin (como antes) ou dono da plataforma
    const callerRole = (callerActor.role || "").toLowerCase();
    if (!["admin", "superadmin"].includes(callerRole) && !isPlatformOwner(callerActor)) {
      return json(403, { error: "Apenas administradores podem usar esta função" });
    }

    const { target_user_id } = await req.json();
    if (!isUuid(target_user_id)) {
      return json(400, { error: "Campo obrigatório: target_user_id" });
    }

    // Não permitir impersonar a si mesmo
    if (target_user_id === caller.id) {
      return json(400, { error: "Não é possível entrar como você mesmo" });
    }

    // Só mesma empresa; contas protegidas só pela plataforma
    const targetActor = await loadActor(supabaseAdmin, target_user_id);
    const guard = canActOnTarget(callerActor, targetActor);
    if (!guard.ok) return json(guard.status, { error: guard.error });
    if (!targetActor?.email) return json(400, { error: "Usuário alvo não possui email" });

    // Registro obrigatório: sem auditoria, sem sessão.
    const { error: auditError } = await supabaseAdmin.from("admin_audit_log").insert({
      company_id: targetActor.companyId,
      admin_id: caller.id,
      action: "impersonate",
      resource: "auth.users",
      resource_id: target_user_id,
      changes_after: { target_email: targetActor.email, caller_email: callerActor.email },
      ip_address: req.headers.get("x-forwarded-for"),
    });
    if (auditError) {
      console.error("admin-impersonate: falha ao registrar auditoria:", auditError.message);
      return json(500, { error: "Não foi possível registrar a auditoria. Tente novamente." });
    }

    // Gerar magic link para o usuário alvo (não envia email — só pega o token)
    const { data: magic, error: magicError } = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: targetActor.email,
    });
    if (magicError || !magic) {
      throw new Error(magicError?.message || "Erro ao gerar link de acesso");
    }

    // Verificar o token para obter a sessão
    const { data: sessionData, error: sessionError } = await supabaseAdmin.auth.verifyOtp({
      token_hash: magic.properties.hashed_token,
      type: "magiclink",
    });
    if (sessionError || !sessionData.session) {
      throw new Error(sessionError?.message || "Erro ao criar sessão de impersonation");
    }

    return json(200, {
      success: true,
      access_token: sessionData.session.access_token,
      refresh_token: sessionData.session.refresh_token,
      target_name: magic.user?.user_metadata?.nome_completo || targetActor.email,
      target_email: targetActor.email,
    });
  } catch (error: any) {
    return json(400, { error: error.message || "Erro interno" });
  }
});
