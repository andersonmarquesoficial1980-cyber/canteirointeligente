-- Reverte 20261217120000_sst_funcionario_documentos_isolamento.sql
-- (volta ao estado anterior: só as policies permissivas "authenticated", sem isolamento por empresa)
drop policy if exists wf_tenant_select on public.sst_funcionario_documentos;
drop policy if exists wf_tenant_insert on public.sst_funcionario_documentos;
drop policy if exists wf_tenant_update on public.sst_funcionario_documentos;
drop policy if exists wf_tenant_delete on public.sst_funcionario_documentos;
drop policy if exists wf_rbac_update on public.sst_funcionario_documentos;
drop policy if exists wf_rbac_delete on public.sst_funcionario_documentos;
grant all on public.sst_funcionario_documentos to anon;
drop function if exists public.wf_sst_doc_company(uuid);
