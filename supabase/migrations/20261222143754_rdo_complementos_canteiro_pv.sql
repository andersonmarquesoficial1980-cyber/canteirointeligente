-- Aplicada em produção em 22/12/2026. Guarda os campos do RDO Canteiro e PV que hoje só existem na tela:
-- notas de insumos, usinagem, atividades de canteiro e dados do poço de visita.
-- Só cria tabelas novas; não altera nem lê RDOs já lançados.
create table public.rdo_nf_insumos (
  id uuid primary key default gen_random_uuid(),
  rdo_id uuid not null references public.rdo_diarios(id) on delete cascade,
  company_id uuid references public.companies(id),
  nf text,
  fornecedor text,
  material text,
  quantidade text, -- como digitado na tela; o campo não tem unidade definida
  foto_url text,
  created_at timestamptz not null default now()
);
create index idx_rdo_nf_insumos_rdo_id on public.rdo_nf_insumos (rdo_id);
create index idx_rdo_nf_insumos_company_id on public.rdo_nf_insumos (company_id);

create table public.rdo_complementos (
  rdo_id uuid primary key references public.rdo_diarios(id) on delete cascade,
  company_id uuid references public.companies(id),
  teve_usinagem boolean,
  total_usinado_ton numeric,
  atividades_canteiro text,
  pv jsonb,
  created_at timestamptz not null default now()
);
create index idx_rdo_complementos_company_id on public.rdo_complementos (company_id);

-- A empresa vem sempre do RDO (função já usada em rdo_nf_massa).
create trigger trg_rdo_nf_insumos_sync_company_id
  before insert or update of rdo_id, company_id on public.rdo_nf_insumos
  for each row execute function public.fn_rdo_child_sync_company_id();
create trigger trg_rdo_complementos_sync_company_id
  before insert or update of rdo_id, company_id on public.rdo_complementos
  for each row execute function public.fn_rdo_child_sync_company_id();

-- Mesma regra das demais tabelas do RDO: lê quem é da empresa; grava o autor ou o admin do setor RDO.
do $$
declare
  t text;
  tenant constant text := '(company_id = (select public.get_user_company_id()) or (select public.wf_is_platform_superadmin()))';
begin
  foreach t in array array['rdo_nf_insumos', 'rdo_complementos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (%s and exists (select 1 from public.rdo_diarios r where r.id = rdo_id))', t || '_select', t, tenant);
    execute format('create policy %I on public.%I for insert to authenticated with check (%s and public.wf_rdo_pode(rdo_id))', t || '_insert', t, tenant);
    execute format('create policy %I on public.%I for update to authenticated using (%s and public.wf_rdo_pode(rdo_id)) with check (%s and public.wf_rdo_pode(rdo_id))', t || '_update', t, tenant, tenant);
    execute format('create policy %I on public.%I for delete to authenticated using (%s and public.wf_rdo_pode(rdo_id))', t || '_delete', t, tenant);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- Desfazer (apaga o que tiver sido gravado nelas):
--   drop table public.rdo_complementos, public.rdo_nf_insumos;
