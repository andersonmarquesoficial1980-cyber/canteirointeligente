-- Fase 1 — registro de uso (decisões do Anderson 05/12/2026):
-- grava quem abriu qual tela, quando e em que aparelho (sem conteúdo); só admin total vê; guarda 12 meses.
-- Tabela nova: não toca em nenhuma tabela de lançamento. Reversão: supabase/rollbacks/20261206010000_*
create table if not exists public.wf_uso_tela (
  id bigserial primary key,
  company_id uuid default public.get_user_company_id(),
  user_id uuid not null default auth.uid(),
  rota text not null,
  modulo text,
  dispositivo text,
  created_at timestamptz not null default now()
);
create index if not exists wf_uso_tela_data_idx on public.wf_uso_tela (created_at desc);
create index if not exists wf_uso_tela_user_idx on public.wf_uso_tela (user_id, created_at desc);

alter table public.wf_uso_tela enable row level security;
revoke all on public.wf_uso_tela from anon;
grant insert on public.wf_uso_tela to authenticated;
grant usage on sequence public.wf_uso_tela_id_seq to authenticated;

-- cada usuário só registra a si mesmo, na própria empresa
create policy wf_uso_insert on public.wf_uso_tela for insert to authenticated
  with check (user_id = auth.uid()
              and (company_id is null or company_id = public.get_user_company_id())
              and length(rota) <= 200);
-- só admin total lê (não há policy de update/delete: ninguém altera)
create policy wf_uso_select on public.wf_uso_tela for select to authenticated
  using ((select public.wf_is_full_admin()));
grant select on public.wf_uso_tela to authenticated;

-- Relatório: só admin total. Também apaga o que passou de 12 meses.
create or replace function public.wf_uso_relatorio(_inicio date, _fim date)
returns table (user_id uuid, nome text, perfil text, modulo text, rota text, dispositivo text,
               acessos bigint, dias bigint, dias_usuario bigint, ultimo timestamptz)
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.wf_is_full_admin() then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  delete from public.wf_uso_tela where created_at < now() - interval '12 months';
  return query
  with base as (
    select u.* from public.wf_uso_tela u
    where u.created_at >= _inicio::timestamp at time zone 'America/Sao_Paulo'
      and u.created_at < (_fim + 1)::timestamp at time zone 'America/Sao_Paulo'
      and (public.get_user_company_id() is null or u.company_id = public.get_user_company_id())
  ), du as (
    select b.user_id, count(distinct (b.created_at at time zone 'America/Sao_Paulo')::date) d from base b group by 1
  )
  select b.user_id, coalesce(p.nome_completo, p.email, b.user_id::text), p.perfil,
         b.modulo, b.rota, b.dispositivo,
         count(*), count(distinct (b.created_at at time zone 'America/Sao_Paulo')::date), max(du.d), max(b.created_at)
  from base b
  join du on du.user_id = b.user_id
  left join public.profiles p on p.user_id = b.user_id
  group by 1, 2, 3, 4, 5, 6;
end $$;
revoke all on function public.wf_uso_relatorio(date, date) from public, anon;
grant execute on function public.wf_uso_relatorio(date, date) to authenticated;
