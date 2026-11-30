-- WF Checklist: incorpora os checklists do sistema antigo de abastecimento (Fremix).
-- 1) Itens de veículo que faltavam no checklist do Comboio (aditivo, sem apagar/alterar itens existentes).
-- 2) Checklist da Área de Abastecimento (13 itens), separado do checklist de equipamento.
-- Aditivo e idempotente. Regra do Workflux: item NÃO CONFORME exige foto (trigger existente).

-- ── 1) Itens extras do Comboio (catálogo global checklist_items_standard) ──
insert into public.checklist_items_standard (equipment_type, item_name)
select 'Comboio', v.item_name
from (values
  ('Cinto de segurança perfeito e funcionando'),
  ('Pneus em bom estado (descreva a situação na observação)'),
  ('Rodas em bom estado'),
  ('Freio funcionando perfeitamente'),
  ('Freio de estacionamento ok'),
  ('Direção em bom estado'),
  ('Limpador de para-brisa funcionando (com água)'),
  ('Instrumentos do painel funcionando'),
  ('Retrovisor em perfeito estado'),
  ('Buzina funcionando'),
  ('Farol funcionando bem'),
  ('Setas funcionando'),
  ('Pisca-alerta funcionando'),
  ('Luz de ré e alarme de ré funcionando'),
  ('Luz de freio funcionando'),
  ('Óleo de freio, nível correto'),
  ('Correias em bom estado'),
  ('Bateria ok'),
  ('Escapamento ok'),
  ('Tampa de combustível do veículo existe e está ok'),
  ('Nível de ruído adequado'),
  ('Bancos em bom estado'),
  ('Chave de segurança e triângulo de sinalização existem'),
  ('Tacógrafo funcionando (possui disco)'),
  ('Carroceria em bom estado')
) as v(item_name)
where not exists (
  select 1 from public.checklist_items_standard s
  where s.equipment_type = 'Comboio' and s.item_name = v.item_name
);

-- ── 2) Itens do checklist da Área de Abastecimento ──
insert into public.checklist_items_standard (equipment_type, item_name)
select 'Área de Abastecimento', v.item_name
from (values
  ('Área de abastecimento limpa e organizada'),
  ('Bombas de abastecimento em boas condições'),
  ('Mangueiras e bicos sem vazamentos ou danos'),
  ('Equipamentos de emergência acessíveis'),
  ('Extintores disponíveis e dentro da validade'),
  ('Piso sem presença de combustível ou óleo'),
  ('Iluminação adequada no local'),
  ('Sinalização de segurança visível'),
  ('Abastecimento realizado com veículo desligado'),
  ('Motorista/operador seguindo os procedimentos de segurança'),
  ('Possíveis vazamentos comunicados imediatamente'),
  ('Divergências de consumo identificadas e registradas'),
  ('Área deixada limpa e segura após o abastecimento')
) as v(item_name)
where not exists (
  select 1 from public.checklist_items_standard s
  where s.equipment_type = 'Área de Abastecimento' and s.item_name = v.item_name
);

-- ── 3) Tabelas ──
create table if not exists public.abastecimento_area_checklists (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  date date not null,
  period text not null check (period in ('diurno','noturno')),
  responsavel_name text null,
  status_final text null check (status_final in ('conforme','nao_conforme')),
  created_by uuid not null,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists abastecimento_area_checklists_company_date_period_key
  on public.abastecimento_area_checklists(company_id, date, period);

create table if not exists public.abastecimento_area_checklist_entries (
  id uuid primary key default gen_random_uuid(),
  area_checklist_id uuid not null references public.abastecimento_area_checklists(id) on delete cascade,
  item_id text not null,
  status public.checklist_status not null,
  observation text null,
  photo_url text null,
  created_at timestamptz not null default now(),
  constraint abastecimento_area_checklist_entries_unique_item unique (area_checklist_id, item_id)
);
create index if not exists abastecimento_area_checklist_entries_chk_idx
  on public.abastecimento_area_checklist_entries(area_checklist_id);

-- Horário de envio sempre do servidor (celular não manipula).
create or replace function public.fn_area_checklist_submitted_now()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.submitted_at := now();
  else
    new.submitted_at := old.submitted_at;
  end if;
  return new;
end $$;

drop trigger if exists trg_area_checklist_submitted_now on public.abastecimento_area_checklists;
create trigger trg_area_checklist_submitted_now
  before insert or update on public.abastecimento_area_checklists
  for each row execute function public.fn_area_checklist_submitted_now();

-- Foto obrigatória em NÃO CONFORME (função já existente no Workflux).
drop trigger if exists trg_require_photo_nao_ok_area_entries on public.abastecimento_area_checklist_entries;
create trigger trg_require_photo_nao_ok_area_entries
  before insert or update of status, photo_url on public.abastecimento_area_checklist_entries
  for each row execute function public.fn_require_photo_for_nao_ok_checklist();

-- ── 4) RLS (mesmo padrão do checklist pré-operação) ──
alter table public.abastecimento_area_checklists enable row level security;
alter table public.abastecimento_area_checklist_entries enable row level security;

drop policy if exists area_chk_select on public.abastecimento_area_checklists;
create policy area_chk_select on public.abastecimento_area_checklists
  for select to authenticated
  using (company_id in (select p.company_id from public.profiles p where p.user_id = auth.uid()));

drop policy if exists area_chk_insert on public.abastecimento_area_checklists;
create policy area_chk_insert on public.abastecimento_area_checklists
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and company_id in (select p.company_id from public.profiles p where p.user_id = auth.uid())
  );

drop policy if exists area_chk_entries_select on public.abastecimento_area_checklist_entries;
create policy area_chk_entries_select on public.abastecimento_area_checklist_entries
  for select to authenticated
  using (exists (
    select 1 from public.abastecimento_area_checklists h
    where h.id = area_checklist_id
      and h.company_id in (select p.company_id from public.profiles p where p.user_id = auth.uid())
  ));

drop policy if exists area_chk_entries_insert on public.abastecimento_area_checklist_entries;
create policy area_chk_entries_insert on public.abastecimento_area_checklist_entries
  for insert to authenticated
  with check (exists (
    select 1 from public.abastecimento_area_checklists h
    where h.id = area_checklist_id and h.created_by = auth.uid()
  ));

-- Sem UPDATE/DELETE para o usuário comum: checklist enviado não é reescrito (preserva o horário real).
-- Exceção: quem enviou pode apagar o cabeçalho se a gravação dos itens falhar (evita checklist vazio).
drop policy if exists area_chk_delete_own on public.abastecimento_area_checklists;
create policy area_chk_delete_own on public.abastecimento_area_checklists
  for delete to authenticated
  using (created_by = auth.uid() and submitted_at > now() - interval '5 minutes');

revoke all on public.abastecimento_area_checklists from anon;
revoke all on public.abastecimento_area_checklist_entries from anon;
