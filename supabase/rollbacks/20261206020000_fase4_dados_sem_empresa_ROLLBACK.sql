-- ROLLBACK Fase 4
update public.user_permissions x set company_id = null from public.wf_bkp_fase4_empresa b where b.tabela='user_permissions' and b.row_id=x.id;
update public.fornecedores x set company_id = null from public.wf_bkp_fase4_empresa b where b.tabela='fornecedores' and b.row_id=x.id;
update public.materiais x set company_id = null from public.wf_bkp_fase4_empresa b where b.tabela='materiais' and b.row_id=x.id;
update public.tipos_servico x set company_id = null from public.wf_bkp_fase4_empresa b where b.tabela='tipos_servico' and b.row_id=x.id;
update public.vt_tarifas x set company_id = null from public.wf_bkp_fase4_empresa b where b.tabela='vt_tarifas' and b.row_id=x.id;
update public.aero_pav_gru_staff x set company_id = null from public.wf_bkp_fase4_empresa b where b.tabela='aero_pav_gru_staff' and b.row_id=x.id;
update public.ci_programacoes x set company_id = null from public.wf_bkp_fase4_empresa b where b.tabela='ci_programacoes' and b.row_id=x.id;

do $$ declare c text; begin
  foreach c in array array['select','insert','update','delete'] loop
    execute format('drop policy if exists %I on public.user_permissions', 'wf_tenant_'||c);
  end loop;
end $$;
create policy wf_tenant_select on public.user_permissions as restrictive for select to public
  using ((company_id = (select get_user_company_id())) or (company_id is null) or (user_id = auth.uid()) or (select wf_is_platform_superadmin()));
create policy wf_tenant_insert on public.user_permissions as restrictive for insert to public
  with check ((company_id = (select get_user_company_id())) or (company_id is null) or (select wf_is_platform_superadmin()));
create policy wf_tenant_update on public.user_permissions as restrictive for update to public
  using ((company_id = (select get_user_company_id())) or (company_id is null) or (user_id = auth.uid()) or (select wf_is_platform_superadmin()));
create policy wf_tenant_delete on public.user_permissions as restrictive for delete to public
  using ((company_id = (select get_user_company_id())) or (company_id is null) or (user_id = auth.uid()) or (select wf_is_platform_superadmin()));
drop table if exists public.wf_bkp_fase4_empresa;
