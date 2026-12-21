-- Aplicada em produção em 21/12/2026, com aprovação do administrador.
-- Acesso limitado à aba Permissões, para quem recebeu no Admin Roles a área
-- "Permissões" com a ação "Gerenciar" e não é administrador geral.
-- Pode: ver e alterar módulos, tipos de equipamento, relatórios e dashboards de usuários comuns da própria empresa.
-- Não pode: alterar o próprio acesso, mexer em administradores (gerais ou de setor), tornar alguém
-- administrador, criar ou apagar registros, nem conceder/retirar a Conferência de Ponto.
-- Para o administrador geral nada muda. Não altera nenhum dado.
begin;

-- Quem está logado tem o acesso limitado?
create or replace function public.wf_permissoes_delegado()
returns boolean
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    join public.user_admin_permissions x
      on x.user_id = p.user_id and x.company_id = p.company_id
     and x.resource = 'admin_section.permissoes' and x.action = 'manage'
    join public.user_admin_panel_access a
      on a.user_id = p.user_id and a.company_id = p.company_id
     and a.can_access_panel and 'permissoes' = any (a.allowed_sections)
    where p.user_id = auth.uid()
      and exists (
        select 1 from public.user_admin_roles r
        where r.user_id = p.user_id and r.company_id = p.company_id and r.is_active is true
      )
  );
$$;

-- Usuários que o acesso limitado pode alterar (a tela usa a mesma lista).
create or replace function public.wf_permissoes_alvos()
returns setof uuid
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select p.user_id
  from public.profiles p
  join public.user_permissions up on up.user_id = p.user_id and up.company_id = p.company_id
  where (select public.wf_permissoes_delegado())
    and p.company_id = (select public.get_user_company_id())
    and p.user_id <> auth.uid()
    and up.is_admin is not true
    and coalesce(p.perfil, '') not in ('Administrador', 'Gerente')
    and not public.wf_is_full_admin_user(p.user_id)
    and not exists (
      select 1 from public.user_admin_roles r
      where (r.user_id = p.user_id or r.employee_id = p.user_id) and coalesce(r.is_active, true)
    );
$$;

revoke all on function public.wf_permissoes_delegado() from public, anon;
revoke all on function public.wf_permissoes_alvos() from public, anon;
grant execute on function public.wf_permissoes_delegado() to authenticated;
grant execute on function public.wf_permissoes_alvos() to authenticated;

-- Leitura: usuários da própria empresa.
create policy wf_permissoes_delegado_select on public.user_permissions
  as permissive for select to authenticated
  using (company_id = (select public.get_user_company_id()) and (select public.wf_permissoes_delegado()));

-- Alteração: só dos usuários permitidos.
create policy wf_permissoes_delegado_update on public.user_permissions
  as permissive for update to authenticated
  using (user_id in (select public.wf_permissoes_alvos()))
  with check (user_id in (select public.wf_permissoes_alvos()));

-- A trava atual (só administrador geral) passa a aceitar também esses usuários permitidos.
alter policy wf_rbac_update on public.user_permissions
  using ((select public.wf_is_full_admin()) or user_id in (select public.wf_permissoes_alvos()))
  with check ((select public.wf_is_full_admin()) or user_id in (select public.wf_permissoes_alvos()));

-- Trava de campos: fora do administrador geral, só mudam os campos desta lista.
-- Uma coluna criada no futuro nasce bloqueada.
create or replace function public.wf_user_permissions_protege_campos()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  liberados constant text[] := array[
    'modulo_obras', 'modulo_equipamentos', 'modulo_carreteiros', 'modulo_programador', 'modulo_demandas',
    'modulo_manutencao', 'modulo_abastecimento', 'modulo_relatorios', 'modulo_gestao_frotas',
    'modulo_gestao_pessoas', 'modulo_suprimentos', 'modulo_medicoes', 'modulo_sst', 'modulo_engenharia',
    'modulo_encarregado', 'modulo_orcamentos', 'modulo_planejamento', 'modulo_refeicoes', 'modulo_dashboard',
    'modulo_checklist', 'refeicoes_gestor', 'vagas_gestor',
    'equipamentos_permitidos', 'relatorios_permitidos', 'dashboards_permitidos', 'updated_at'];
  ponto_antes boolean := coalesce('conferencia_ponto' = any (old.dashboards_permitidos), false);
  ponto_depois boolean := coalesce('conferencia_ponto' = any (new.dashboards_permitidos), false);
begin
  if auth.uid() is null or public.wf_is_full_admin() then return new; end if;
  if (to_jsonb(new) - liberados) is distinct from (to_jsonb(old) - liberados) then
    raise exception 'Só o administrador geral pode alterar este campo de permissão' using errcode = '42501';
  end if;
  if ponto_antes <> ponto_depois
     or (ponto_depois and new.modulo_dashboard is true and old.modulo_dashboard is not true) then
    raise exception 'Só o administrador geral pode liberar ou retirar a Conferência de Ponto' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.wf_user_permissions_protege_campos() from public, anon, authenticated;

create trigger wf_user_permissions_protege_campos
  before update on public.user_permissions
  for each row execute function public.wf_user_permissions_protege_campos();

commit;

-- Para desfazer:
-- begin;
-- alter policy wf_rbac_update on public.user_permissions
--   using ((select public.wf_is_full_admin())) with check ((select public.wf_is_full_admin()));
-- drop policy wf_permissoes_delegado_select on public.user_permissions;
-- drop policy wf_permissoes_delegado_update on public.user_permissions;
-- drop trigger wf_user_permissions_protege_campos on public.user_permissions;
-- drop function public.wf_user_permissions_protege_campos();
-- drop function public.wf_permissoes_alvos();
-- drop function public.wf_permissoes_delegado();
-- commit;
