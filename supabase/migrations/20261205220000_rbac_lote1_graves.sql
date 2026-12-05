-- RBAC Lote 1 (graves): usuário comum não consegue se promover, se desbloquear, excluir RDO alheio,
-- apagar auditoria/lixeira nem alterar empresa/assinatura. Apenas travas RESTRICTIVE + 1 trigger. Nada é apagado.
-- Reversão: supabase/rollbacks/20261205220000_rbac_lote1_graves_ROLLBACK.sql

-- 1) Permissões de módulo: só admin total grava (antes: o próprio usuário podia editar a sua linha)
drop policy if exists wf_rbac_insert on public.user_permissions;
drop policy if exists wf_rbac_update on public.user_permissions;
drop policy if exists wf_rbac_delete on public.user_permissions;
create policy wf_rbac_insert on public.user_permissions as restrictive for insert to authenticated with check ((select public.wf_is_full_admin()));
create policy wf_rbac_update on public.user_permissions as restrictive for update to authenticated using ((select public.wf_is_full_admin())) with check ((select public.wf_is_full_admin()));
create policy wf_rbac_delete on public.user_permissions as restrictive for delete to authenticated using ((select public.wf_is_full_admin()));

-- 2) Perfil: o próprio usuário continua podendo atualizar o seu perfil (ex.: senha temporária),
--    mas NÃO pode mudar role, perfil, empresa nem dono.
create or replace function public.wf_profiles_protege_campos() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or public.wf_is_full_admin() then return new; end if;
  if new.role is distinct from old.role or new.perfil is distinct from old.perfil
     or new.company_id is distinct from old.company_id or new.user_id is distinct from old.user_id then
    raise exception 'Sem permissão para alterar perfil, função ou empresa do usuário';
  end if;
  return new;
end $$;
drop trigger if exists wf_profiles_protege_campos on public.profiles;
create trigger wf_profiles_protege_campos before update on public.profiles
  for each row execute function public.wf_profiles_protege_campos();

-- 3) Desbloqueio: só quem é admin de desbloqueio cria/altera/exclui liberações
drop policy if exists wf_rbac_insert on public.diary_unlock_requests;
drop policy if exists wf_rbac_update on public.diary_unlock_requests;
drop policy if exists wf_rbac_delete on public.diary_unlock_requests;
create policy wf_rbac_insert on public.diary_unlock_requests as restrictive for insert to authenticated with check ((select public.wf_admin_can('desbloquear')));
create policy wf_rbac_update on public.diary_unlock_requests as restrictive for update to authenticated using ((select public.wf_admin_can('desbloquear'))) with check ((select public.wf_admin_can('desbloquear')));
create policy wf_rbac_delete on public.diary_unlock_requests as restrictive for delete to authenticated using ((select public.wf_admin_can('desbloquear')));

-- 4) Excluir RDO: só o dono ou admin de RDO
drop policy if exists wf_rbac_delete on public.rdo_diarios;
create policy wf_rbac_delete on public.rdo_diarios as restrictive for delete to authenticated
  using (user_id = auth.uid() or (select public.wf_admin_can('rdo')));

-- 5) Auditoria: ninguém edita/apaga pelo app. Lixeira: só admin total esvazia/restaura.
drop policy if exists wf_rbac_update on public.audit_log;
drop policy if exists wf_rbac_delete on public.audit_log;
create policy wf_rbac_update on public.audit_log as restrictive for update to authenticated using (false);
create policy wf_rbac_delete on public.audit_log as restrictive for delete to authenticated using (false);
drop policy if exists wf_rbac_update on public.lixeira;
drop policy if exists wf_rbac_delete on public.lixeira;
create policy wf_rbac_update on public.lixeira as restrictive for update to authenticated using ((select public.wf_is_full_admin()));
create policy wf_rbac_delete on public.lixeira as restrictive for delete to authenticated using ((select public.wf_is_full_admin()));

-- 6) Empresa: só admin total altera; criar/excluir empresa só superadmin da plataforma. Assinatura: só plataforma.
drop policy if exists wf_rbac_insert on public.companies;
drop policy if exists wf_rbac_update on public.companies;
drop policy if exists wf_rbac_delete on public.companies;
create policy wf_rbac_insert on public.companies as restrictive for insert to authenticated with check ((select public.wf_is_platform_superadmin()));
create policy wf_rbac_update on public.companies as restrictive for update to authenticated using ((select public.wf_is_full_admin())) with check ((select public.wf_is_full_admin()));
create policy wf_rbac_delete on public.companies as restrictive for delete to authenticated using ((select public.wf_is_platform_superadmin()));
drop policy if exists wf_rbac_insert on public.subscriptions;
drop policy if exists wf_rbac_update on public.subscriptions;
drop policy if exists wf_rbac_delete on public.subscriptions;
create policy wf_rbac_insert on public.subscriptions as restrictive for insert to authenticated with check ((select public.wf_is_platform_superadmin()));
create policy wf_rbac_update on public.subscriptions as restrictive for update to authenticated using ((select public.wf_is_platform_superadmin())) with check ((select public.wf_is_platform_superadmin()));
create policy wf_rbac_delete on public.subscriptions as restrictive for delete to authenticated using ((select public.wf_is_platform_superadmin()));
