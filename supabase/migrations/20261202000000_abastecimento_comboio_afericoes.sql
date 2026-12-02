-- Aferição do reservatório do Comboio (conferência do saldo do sistema com a medição física).
-- Só registra a diferença; não altera comboio_saldo.
create table if not exists public.abastecimento_comboio_afericoes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  comboio_fleet text not null,
  data date not null,
  hora text null,
  saldo_sistema numeric not null default 0,
  litros_medido numeric not null,
  diferenca numeric not null default 0,
  observacao text null,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists abastecimento_comboio_afericoes_idx on public.abastecimento_comboio_afericoes(company_id, comboio_fleet, data);

-- Saldo do sistema e diferença sempre calculados no servidor.
create or replace function public.fn_comboio_afericao_calcula()
returns trigger language plpgsql as $$
declare v_saldo numeric;
begin
  select saldo_atual into v_saldo from public.comboio_saldo
   where company_id = new.company_id and comboio_fleet = new.comboio_fleet;
  new.saldo_sistema := coalesce(v_saldo, 0);
  new.diferenca := new.saldo_sistema - new.litros_medido;
  return new;
end $$;

drop trigger if exists trg_comboio_afericao_calcula on public.abastecimento_comboio_afericoes;
create trigger trg_comboio_afericao_calcula
  before insert on public.abastecimento_comboio_afericoes
  for each row execute function public.fn_comboio_afericao_calcula();

alter table public.abastecimento_comboio_afericoes enable row level security;
drop policy if exists abastecimento_comboio_afericoes_company on public.abastecimento_comboio_afericoes;
create policy abastecimento_comboio_afericoes_company on public.abastecimento_comboio_afericoes for all to authenticated
  using (company_id = (select p.company_id from public.profiles p where p.user_id = auth.uid() limit 1) or public.is_super_admin())
  with check (company_id = (select p.company_id from public.profiles p where p.user_id = auth.uid() limit 1));
revoke all on public.abastecimento_comboio_afericoes from anon;
