-- WF Abastecimento: Tanque (saldo próprio), entradas com NF, aferição, saídas Tanque e Terceiros.
-- Aditivo e idempotente. Não altera registros existentes. Saídas continuam em `abastecimentos`
-- (fonte 'tanque' | 'terceiros'), então o Diário de Equipamento e os relatórios atuais seguem funcionando.

-- ── 1) Colunas aditivas em abastecimentos ──
alter table public.abastecimentos add column if not exists tanque_id uuid null;
alter table public.abastecimentos add column if not exists terceiro_placa text null;
alter table public.abastecimentos add column if not exists terceiro_modelo text null;
create index if not exists abastecimentos_tanque_idx on public.abastecimentos(tanque_id) where tanque_id is not null;
alter table public.comboio_reposicoes add column if not exists tanque_id uuid null;
create index if not exists comboio_reposicoes_tanque_idx on public.comboio_reposicoes(tanque_id) where tanque_id is not null;

-- ── 2) Tanque ──
create table if not exists public.abastecimento_tanques (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  nome text not null,
  saldo_inicial numeric not null default 0,
  data_saldo_inicial date null,
  ativo boolean not null default true,
  created_by uuid null,
  created_at timestamptz not null default now(),
  unique (company_id, nome)
);

alter table public.abastecimentos
  drop constraint if exists abastecimentos_tanque_id_fkey;
alter table public.abastecimentos
  add constraint abastecimentos_tanque_id_fkey
  foreign key (tanque_id) references public.abastecimento_tanques(id) on delete restrict;
alter table public.comboio_reposicoes
  drop constraint if exists comboio_reposicoes_tanque_id_fkey;
alter table public.comboio_reposicoes
  add constraint comboio_reposicoes_tanque_id_fkey
  foreign key (tanque_id) references public.abastecimento_tanques(id) on delete restrict;

-- ── 3) Entradas (compra de combustível com NF) ──
create table if not exists public.abastecimento_tanque_entradas (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  tanque_id uuid not null references public.abastecimento_tanques(id) on delete restrict,
  data date not null,
  hora text null,
  litros numeric not null check (litros > 0),
  valor_unitario numeric null check (valor_unitario is null or valor_unitario >= 0),
  valor_total numeric generated always as (litros * valor_unitario) stored,
  fornecedor text null,
  nfe text null,
  observacao text null,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists abastecimento_tanque_entradas_idx on public.abastecimento_tanque_entradas(company_id, tanque_id, data);

-- ── 4) Aferição (conferência do saldo do sistema com a medição física) ──
create table if not exists public.abastecimento_tanque_afericoes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  tanque_id uuid not null references public.abastecimento_tanques(id) on delete restrict,
  data date not null,
  hora text null,
  saldo_sistema numeric not null default 0,
  litros_medido numeric not null,
  diferenca numeric not null default 0,
  observacao text null,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists abastecimento_tanque_afericoes_idx on public.abastecimento_tanque_afericoes(company_id, tanque_id, data);

-- ── 5) Saldo calculado: inicial + entradas − saídas (Tanque e Terceiros) − cargas enviadas ao Comboio ──
-- (RLS do usuário se aplica: security_invoker)
create or replace view public.abastecimento_tanque_saldos
with (security_invoker = true) as
select
  x.tanque_id, x.company_id, x.nome, x.saldo_inicial,
  x.total_entradas, x.total_saidas_tanque, x.total_terceiros, x.total_cargas_comboio,
  x.saldo_inicial + x.total_entradas - x.total_saidas_tanque - x.total_terceiros - x.total_cargas_comboio as saldo_atual
from (
  select
    t.id as tanque_id, t.company_id, t.nome, t.saldo_inicial,
    coalesce((select sum(e.litros) from public.abastecimento_tanque_entradas e where e.tanque_id = t.id), 0) as total_entradas,
    coalesce((select sum(a.litros) from public.abastecimentos a where a.tanque_id = t.id and a.fonte = 'tanque'), 0) as total_saidas_tanque,
    coalesce((select sum(a.litros) from public.abastecimentos a where a.tanque_id = t.id and a.fonte = 'terceiros'), 0) as total_terceiros,
    coalesce((select sum(r.litros) from public.comboio_reposicoes r where r.tanque_id = t.id), 0) as total_cargas_comboio
  from public.abastecimento_tanques t
) x;

-- Aferição: saldo do sistema e diferença são sempre calculados no servidor.
create or replace function public.fn_tanque_afericao_calcula()
returns trigger language plpgsql as $$
declare v_saldo numeric;
begin
  select saldo_atual into v_saldo from public.abastecimento_tanque_saldos where tanque_id = new.tanque_id;
  new.saldo_sistema := coalesce(v_saldo, 0);
  new.diferenca := new.saldo_sistema - new.litros_medido;
  return new;
end $$;

drop trigger if exists trg_tanque_afericao_calcula on public.abastecimento_tanque_afericoes;
create trigger trg_tanque_afericao_calcula
  before insert on public.abastecimento_tanque_afericoes
  for each row execute function public.fn_tanque_afericao_calcula();

-- ── 6) RLS: isolamento por empresa (mesmo padrão de `abastecimentos`) ──
alter table public.abastecimento_tanques enable row level security;
alter table public.abastecimento_tanque_entradas enable row level security;
alter table public.abastecimento_tanque_afericoes enable row level security;

do $$
declare t text;
begin
  foreach t in array array['abastecimento_tanques','abastecimento_tanque_entradas','abastecimento_tanque_afericoes'] loop
    execute format('drop policy if exists %I on public.%I', t || '_company', t);
    execute format($p$create policy %I on public.%I for all to authenticated
      using (company_id = (select p.company_id from public.profiles p where p.user_id = auth.uid() limit 1) or public.is_super_admin())
      with check (company_id = (select p.company_id from public.profiles p where p.user_id = auth.uid() limit 1))$p$,
      t || '_company', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

revoke all on public.abastecimento_tanque_saldos from anon;
grant select on public.abastecimento_tanque_saldos to authenticated;
