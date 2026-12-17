-- Isolamento por empresa em sst_funcionario_documentos (documentos pessoais de funcionários — LGPD).
-- Antes: só policies PERMISSIVE "auth.role() = 'authenticated'" → qualquer usuário logado de qualquer
-- empresa lia/alterava/apagava documentos de todas as empresas.
-- Agora: mesmo padrão das tabelas irmãs (sst_obras_integracao, sst_funcionarios_integracao):
-- travas RESTRICTIVE por empresa + escrita só pelo autor ou por quem tem o módulo SST.
-- Linhas antigas sem company_id herdam a empresa do funcionário (employees.company_id).
-- Nada é apagado. Reversão: supabase/rollbacks/20261217120000_sst_funcionario_documentos_isolamento_ROLLBACK.sql

create or replace function public.wf_sst_doc_company(_employee_id uuid) returns uuid
language sql stable security definer set search_path to 'public' as $$
  select e.company_id from public.employees e where e.id = _employee_id;
$$;
revoke all on function public.wf_sst_doc_company(uuid) from public, anon;
grant execute on function public.wf_sst_doc_company(uuid) to authenticated;

-- anon nunca precisa desta tabela
revoke all on public.sst_funcionario_documentos from anon;

-- Empresa
drop policy if exists wf_tenant_select on public.sst_funcionario_documentos;
drop policy if exists wf_tenant_insert on public.sst_funcionario_documentos;
drop policy if exists wf_tenant_update on public.sst_funcionario_documentos;
drop policy if exists wf_tenant_delete on public.sst_funcionario_documentos;

create policy wf_tenant_select on public.sst_funcionario_documentos as restrictive for select to authenticated
  using ((select public.wf_is_platform_superadmin())
         or coalesce(company_id, public.wf_sst_doc_company(funcionario_id)) = (select public.get_user_company_id()));
create policy wf_tenant_insert on public.sst_funcionario_documentos as restrictive for insert to authenticated
  with check ((select public.wf_is_platform_superadmin())
         or (company_id = (select public.get_user_company_id())
             and public.wf_sst_doc_company(funcionario_id) = (select public.get_user_company_id())));
create policy wf_tenant_update on public.sst_funcionario_documentos as restrictive for update to authenticated
  using ((select public.wf_is_platform_superadmin())
         or coalesce(company_id, public.wf_sst_doc_company(funcionario_id)) = (select public.get_user_company_id()))
  with check ((select public.wf_is_platform_superadmin())
         or (company_id = (select public.get_user_company_id())
             and public.wf_sst_doc_company(funcionario_id) = (select public.get_user_company_id())));
create policy wf_tenant_delete on public.sst_funcionario_documentos as restrictive for delete to authenticated
  using ((select public.wf_is_platform_superadmin())
         or coalesce(company_id, public.wf_sst_doc_company(funcionario_id)) = (select public.get_user_company_id()));

-- Escrita: autor ou módulo SST (igual a sst_funcionarios_integracao)
drop policy if exists wf_rbac_update on public.sst_funcionario_documentos;
drop policy if exists wf_rbac_delete on public.sst_funcionario_documentos;
create policy wf_rbac_update on public.sst_funcionario_documentos as restrictive for update to authenticated
  using ((created_by = auth.uid()) or (select public.wf_has_modulo('sst')))
  with check ((created_by = auth.uid()) or (select public.wf_has_modulo('sst')));
create policy wf_rbac_delete on public.sst_funcionario_documentos as restrictive for delete to authenticated
  using ((created_by = auth.uid()) or (select public.wf_has_modulo('sst')));
