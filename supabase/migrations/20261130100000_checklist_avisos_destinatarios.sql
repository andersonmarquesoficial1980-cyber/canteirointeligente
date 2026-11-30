-- WF Checklist: destinatários do resumo diário (WhatsApp / e-mail) + agendamento 07:30 (Brasília)
create table if not exists public.checklist_avisos_destinatarios (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  nome text not null,
  whatsapp text null,
  email text null,
  via_whatsapp boolean not null default true,
  via_email boolean not null default true,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.checklist_avisos_destinatarios enable row level security;
drop policy if exists checklist_avisos_gestao on public.checklist_avisos_destinatarios;
create policy checklist_avisos_gestao on public.checklist_avisos_destinatarios for all to authenticated
  using (company_id in (select p.company_id from public.profiles p join public.user_permissions u on u.user_id=p.user_id
        where p.user_id=auth.uid() and (u.is_admin or u.modulo_gestao_frotas)))
  with check (company_id in (select p.company_id from public.profiles p join public.user_permissions u on u.user_id=p.user_id
        where p.user_id=auth.uid() and (u.is_admin or u.modulo_gestao_frotas)));
