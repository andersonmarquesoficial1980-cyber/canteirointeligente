-- Checklist da Área de Abastecimento: lubrificador (cargo) OU administrador/superadmin podem gravar.
create or replace function public.fn_user_pode_checklist_area(p_uid uuid default auth.uid())
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.fn_user_is_lubrificador(p_uid)
      or exists (select 1 from public.user_permissions up where up.user_id = p_uid and up.is_admin is true)
      or exists (select 1 from public.profiles p where p.user_id = p_uid and p.role = 'superadmin');
$$;
revoke all on function public.fn_user_pode_checklist_area(uuid) from public, anon;
grant execute on function public.fn_user_pode_checklist_area(uuid) to authenticated;

drop policy if exists area_chk_insert on public.abastecimento_area_checklists;
create policy area_chk_insert on public.abastecimento_area_checklists
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.fn_user_pode_checklist_area(auth.uid())
    and company_id in (select p.company_id from public.profiles p where p.user_id = auth.uid())
  );

drop policy if exists area_chk_entries_insert on public.abastecimento_area_checklist_entries;
create policy area_chk_entries_insert on public.abastecimento_area_checklist_entries
  for insert to authenticated
  with check (
    public.fn_user_pode_checklist_area(auth.uid())
    and exists (
      select 1 from public.abastecimento_area_checklists h
      where h.id = area_checklist_id and h.created_by = auth.uid()
    )
  );
