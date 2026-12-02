-- Checklist da Área de Abastecimento: só funcionários ativos com cargo LUBRIFICADOR gravam (trava no banco).
create or replace function public.fn_user_is_lubrificador(p_uid uuid default auth.uid())
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join public.employees e on e.id = p.employee_id
    where p.user_id = p_uid
      and e.role ilike '%LUBRIFICADOR%'
      and lower(coalesce(e.status, 'ativo')) = 'ativo'
  );
$$;
revoke all on function public.fn_user_is_lubrificador(uuid) from public, anon;
grant execute on function public.fn_user_is_lubrificador(uuid) to authenticated;

drop policy if exists area_chk_insert on public.abastecimento_area_checklists;
create policy area_chk_insert on public.abastecimento_area_checklists
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.fn_user_is_lubrificador(auth.uid())
    and company_id in (select p.company_id from public.profiles p where p.user_id = auth.uid())
  );

drop policy if exists area_chk_entries_insert on public.abastecimento_area_checklist_entries;
create policy area_chk_entries_insert on public.abastecimento_area_checklist_entries
  for insert to authenticated
  with check (
    public.fn_user_is_lubrificador(auth.uid())
    and exists (
      select 1 from public.abastecimento_area_checklists h
      where h.id = area_checklist_id and h.created_by = auth.uid()
    )
  );
