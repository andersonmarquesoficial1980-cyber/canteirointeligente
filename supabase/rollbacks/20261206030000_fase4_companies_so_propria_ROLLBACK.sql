-- ROLLBACK
drop policy if exists select_own_company on public.companies;
create policy select_own_company on public.companies for select to public
  using ((id in (select p.company_id from public.profiles p where p.user_id = auth.uid())) or (select public.wf_is_full_admin()));
create policy companies_public_login on public.companies for select to public using (status = 'ativo'::text);
