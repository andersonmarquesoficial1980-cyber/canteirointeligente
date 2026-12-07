-- Fase 4: empresa só enxerga a própria empresa. Antes, qualquer administrador lia o nome de todas as empresas.
-- Superadmin da plataforma continua lendo todas (policy company_isolation já cobre; mantido aqui de forma explícita).
drop policy if exists companies_public_login on public.companies;
drop policy if exists select_own_company on public.companies;
create policy select_own_company on public.companies for select to public
  using ((id in (select p.company_id from public.profiles p where p.user_id = auth.uid())) or (select public.wf_is_platform_superadmin()));
