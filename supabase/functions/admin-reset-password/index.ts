import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { canActOnTarget, isPlatformOwner, isUuid, loadActor } from "../_shared/adminTargetGuard.ts";
import { guardaAlvoDelegado, podeResetarSenhas } from "../_shared/resetSenhaDelegado.ts";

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

    const { data: { user: caller }, error: callerError } = await supabaseAdmin.auth.getUser(token);
    if (callerError || !caller) return json(401, { error: "Unauthorized" });

    const callerActor = await loadActor(supabaseAdmin, caller.id);
    if (!callerActor) return json(401, { error: "Unauthorized" });

    // Quem pode usar (como antes): superadmin, role admin, ou is_admin nas permissões; + dono da plataforma
    const callerRole = (callerActor.role || "").toLowerCase();
    let allowed = callerRole === "superadmin" || callerRole === "admin" || isPlatformOwner(callerActor);
    if (!allowed) {
      const { data: callerPerms } = await supabaseAdmin
        .from("user_permissions")
        .select("is_admin")
        .eq("user_id", caller.id)
        .maybeSingle();
      allowed = callerPerms?.is_admin === true;
    }
    // Admin de setor com "Usuários > Gerenciar": só alcança usuários comuns da empresa
    const delegado = !allowed && await podeResetarSenhas(supabaseAdmin, callerActor);
    if (!allowed && !delegado) return json(403, { error: "Apenas administradores podem redefinir senha" });

    const { user_id, new_password } = await req.json();
    if (!isUuid(user_id) || !new_password) {
      return json(400, { error: "Campos obrigatórios: user_id, new_password" });
    }
    if (String(new_password).length < 6) {
      return json(400, { error: "A senha deve ter no mínimo 6 caracteres" });
    }

    // Só mesma empresa; contas protegidas só pela plataforma (trocar a própria senha continua permitido)
    if (delegado) {
      const guard = await guardaAlvoDelegado(supabaseAdmin, callerActor, await loadActor(supabaseAdmin, user_id));
      if (!guard.ok) return json(guard.status, { error: guard.error });
    } else if (user_id !== caller.id) {
      const targetActor = await loadActor(supabaseAdmin, user_id);
      const guard = canActOnTarget(callerActor, targetActor);
      if (!guard.ok) return json(guard.status, { error: guard.error });
    }

    const { error: resetError } = await supabaseAdmin.auth.admin.updateUserById(user_id, {
      password: String(new_password),
    });
    if (resetError) throw new Error(resetError.message);

    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({ senha_temporaria: true })
      .eq("user_id", user_id);
    if (profileError) throw new Error(profileError.message);

    // Auditoria (a senha nunca é registrada). Falha aqui não desfaz a troca, só fica no log.
    const { error: auditError } = await supabaseAdmin.from("admin_audit_log").insert({
      company_id: callerActor.companyId,
      admin_id: caller.id,
      action: "reset_password",
      resource: "auth.users",
      resource_id: user_id,
      ip_address: req.headers.get("x-forwarded-for"),
    });
    if (auditError) console.error("admin-reset-password: falha ao registrar auditoria:", auditError.message);

    return json(200, { success: true });
  } catch (error: any) {
    return json(400, { error: error.message || "Erro interno" });
  }
});
