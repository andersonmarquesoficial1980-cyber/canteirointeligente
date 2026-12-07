-- Fase 4: dados antigos sem empresa passam a pertencer à Fremix; permissões de usuário deixam de aceitar linha sem empresa.
-- Só preenche company_id onde está NULL (não apaga nada). Backup dos ids em wf_bkp_fase4_empresa.

create table if not exists public.wf_bkp_fase4_empresa (tabela text not null, row_id uuid not null, primary key (tabela,row_id));
alter table public.wf_bkp_fase4_empresa enable row level security;

insert into public.wf_bkp_fase4_empresa(tabela,row_id)
  select 'user_permissions', up.id from public.user_permissions up join public.profiles p on p.user_id=up.user_id
   where up.company_id is null and p.company_id is not null
on conflict do nothing;
insert into public.wf_bkp_fase4_empresa(tabela,row_id) select 'fornecedores', id from public.fornecedores where company_id is null on conflict do nothing;
insert into public.wf_bkp_fase4_empresa(tabela,row_id) select 'materiais', id from public.materiais where company_id is null on conflict do nothing;
insert into public.wf_bkp_fase4_empresa(tabela,row_id) select 'tipos_servico', id from public.tipos_servico where company_id is null on conflict do nothing;
insert into public.wf_bkp_fase4_empresa(tabela,row_id) select 'vt_tarifas', id from public.vt_tarifas where company_id is null on conflict do nothing;
insert into public.wf_bkp_fase4_empresa(tabela,row_id) select 'aero_pav_gru_staff', id from public.aero_pav_gru_staff where company_id is null on conflict do nothing;
insert into public.wf_bkp_fase4_empresa(tabela,row_id) select 'ci_programacoes', id from public.ci_programacoes where company_id is null on conflict do nothing;

update public.user_permissions up set company_id = p.company_id
  from public.profiles p where p.user_id = up.user_id and up.company_id is null and p.company_id is not null;
update public.fornecedores set company_id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'::uuid where company_id is null;
update public.materiais set company_id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'::uuid where company_id is null;
update public.tipos_servico set company_id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'::uuid where company_id is null;
update public.vt_tarifas set company_id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'::uuid where company_id is null;
update public.aero_pav_gru_staff set company_id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'::uuid where company_id is null;
update public.ci_programacoes set company_id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'::uuid where company_id is null;

-- user_permissions: linha sem empresa não é mais "de todos". Dono da linha e superadmin da plataforma continuam com acesso.
do $$ declare c text; begin
  foreach c in array array['select','insert','update','delete'] loop
    execute format('drop policy if exists %I on public.user_permissions', 'wf_tenant_'||c);
  end loop;
end $$;
create policy wf_tenant_select on public.user_permissions as restrictive for select to public
  using ((company_id = (select get_user_company_id())) or (user_id = auth.uid()) or (select wf_is_platform_superadmin()));
create policy wf_tenant_insert on public.user_permissions as restrictive for insert to public
  with check ((company_id = (select get_user_company_id())) or (select wf_is_platform_superadmin()));
create policy wf_tenant_update on public.user_permissions as restrictive for update to public
  using ((company_id = (select get_user_company_id())) or (user_id = auth.uid()) or (select wf_is_platform_superadmin()))
  with check ((company_id = (select get_user_company_id())) or (user_id = auth.uid()) or (select wf_is_platform_superadmin()));
create policy wf_tenant_delete on public.user_permissions as restrictive for delete to public
  using ((company_id = (select get_user_company_id())) or (user_id = auth.uid()) or (select wf_is_platform_superadmin()));
