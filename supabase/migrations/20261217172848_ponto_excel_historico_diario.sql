-- Ponto por Excel (PontoMais): histórico diário acumulado — aplicado em produção em 17/12/2026 (versão 20261217172848).
--
-- Objetivo
--   * Cada importação semanal ACUMULA dias; nada é substituído silenciosamente.
--   * Unidade de armazenamento = (empresa, matrícula, data). Qualquer período (semana, mês, anos atrás)
--     é consultado somando os dias vigentes entre as datas escolhidas; semanas que atravessam meses
--     não precisam de tratamento especial.
--   * Reenvio do mesmo dia com o MESMO conteúdo → ignorado (sem dupla contagem).
--   * Reenvio com conteúdo igual a uma versão já decidida (mantida/substituída) → ignorado, não reabre conflito.
--   * Reenvio com conteúdo DIFERENTE de tudo o que existe → nova versão NÃO vigente + conflito pendente.
--     A versão vigente só muda por decisão explícita (fn_ponto_excel_resolver_conflito).
--   * Batidas são guardadas como texto exatamente como vieram (sem correção automática).
--   * Equipe NÃO é gravada: é obtida do RDO (matrícula + data) no momento da consulta.
--   * Independente do fluxo PDF e do fechamento mensal (ponto_he_resumo_mensal não é tocado).
--
-- Escrita somente pelas funções abaixo (security definer + fn_ponto_he_can_write_company).
-- Leitura restrita aos mesmos perfis (RH/Gestão de Pessoas/Gerente/Administrador/admin), por ser dado pessoal.

begin;

-- 1) Importações (auditoria de cada arquivo enviado)
create table if not exists public.ponto_excel_importacoes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  arquivo_nome text not null,
  arquivo_sha256 text not null check (arquivo_sha256 ~ '^[0-9a-f]{64}$'),
  data_min date null,
  data_max date null,
  linhas_recebidas integer not null default 0,
  linhas_novas integer not null default 0,
  linhas_iguais integer not null default 0,
  linhas_conflito integer not null default 0,
  linhas_conflito_ja_pendente integer not null default 0,
  linhas_ja_decididas integer not null default 0,
  importado_por uuid null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ponto_excel_importacoes_company
  on public.ponto_excel_importacoes(company_id, created_at desc);
create index if not exists idx_ponto_excel_importacoes_sha
  on public.ponto_excel_importacoes(company_id, arquivo_sha256);

-- 2) Versões de dia (append-only). Exatamente uma vigente por (empresa, matrícula, data).
create table if not exists public.ponto_dia_versoes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  importacao_id uuid not null references public.ponto_excel_importacoes(id),
  matricula_key text not null check (matricula_key <> ''),
  matricula text not null,
  data date not null,
  nome text null,
  cargo text null,
  batidas text[] not null check (cardinality(batidas) = 8),
  he70_min integer not null check (he70_min >= 0),
  he100_min integer not null check (he100_min >= 0),
  noturno_min integer not null default 0 check (noturno_min >= 0),
  normais_min integer not null default 0,
  debito_min integer not null default 0,
  linha_planilha integer null,
  vigente boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_ponto_dia_versoes_vigente
  on public.ponto_dia_versoes(company_id, matricula_key, data) where vigente;
create index if not exists idx_ponto_dia_versoes_periodo
  on public.ponto_dia_versoes(company_id, data) where vigente;
create index if not exists idx_ponto_dia_versoes_chave
  on public.ponto_dia_versoes(company_id, matricula_key, data);

-- 3) Conflitos: versão nova diferente da vigente, aguardando decisão humana.
create table if not exists public.ponto_dia_conflitos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  matricula_key text not null,
  data date not null,
  versao_nova_id uuid not null unique references public.ponto_dia_versoes(id),
  status text not null default 'pendente' check (status in ('pendente', 'mantida', 'substituida')),
  resolvido_por uuid null,
  resolvido_em timestamptz null,
  observacao text null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ponto_dia_conflitos_pendentes
  on public.ponto_dia_conflitos(company_id, data) where status = 'pendente';

-- 4) RLS: somente leitura para perfis de RH da própria empresa; sem políticas de escrita.
alter table public.ponto_excel_importacoes enable row level security;
alter table public.ponto_dia_versoes enable row level security;
alter table public.ponto_dia_conflitos enable row level security;

drop policy if exists "ponto_excel_importacoes_select" on public.ponto_excel_importacoes;
create policy "ponto_excel_importacoes_select" on public.ponto_excel_importacoes
  for select to authenticated using (public.fn_ponto_he_can_write_company(company_id));

drop policy if exists "ponto_dia_versoes_select" on public.ponto_dia_versoes;
create policy "ponto_dia_versoes_select" on public.ponto_dia_versoes
  for select to authenticated using (public.fn_ponto_he_can_write_company(company_id));

drop policy if exists "ponto_dia_conflitos_select" on public.ponto_dia_conflitos;
create policy "ponto_dia_conflitos_select" on public.ponto_dia_conflitos
  for select to authenticated using (public.fn_ponto_he_can_write_company(company_id));

revoke all on public.ponto_excel_importacoes, public.ponto_dia_versoes, public.ponto_dia_conflitos from public, anon, authenticated;
grant select on public.ponto_excel_importacoes, public.ponto_dia_versoes, public.ponto_dia_conflitos to authenticated;

-- 5) Importação atômica. Regras idênticas a planejarImportacao() em src/lib/pontoExcelHistorico.ts.
create or replace function public.fn_ponto_excel_importar(
  p_company_id uuid,
  p_arquivo_nome text,
  p_arquivo_sha256 text,
  p_linhas jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_imp uuid;
  v_l jsonb;
  v_mat text;
  v_data date;
  v_bat text[];
  v_he70 integer; v_he100 integer; v_not integer; v_norm integer; v_deb integer;
  v_vig public.ponto_dia_versoes%rowtype;
  v_nova uuid;
  v_novas integer := 0; v_iguais integer := 0; v_conf integer := 0; v_ja integer := 0; v_dec integer := 0;
  v_min date; v_max date;
begin
  if v_uid is null then raise exception 'Usuário não autenticado'; end if;
  if not public.fn_ponto_he_can_write_company(p_company_id) then raise exception 'Sem permissão para importar ponto desta empresa'; end if;
  if jsonb_typeof(p_linhas) <> 'array' then raise exception 'Payload inválido'; end if;
  if jsonb_array_length(p_linhas) = 0 then raise exception 'Nenhuma linha para importar'; end if;
  if jsonb_array_length(p_linhas) > 20000 then raise exception 'Arquivo grande demais (máx. 20000 linhas por importação)'; end if;

  -- mesma matrícula+data repetida dentro do arquivo: o cliente já exclui; aqui é barreira final
  if exists (
    select 1 from jsonb_array_elements(p_linhas) e
    where nullif(trim(e->>'matricula_key'), '') is null
       or coalesce(e->>'data', '') !~ '^\d{4}-\d{2}-\d{2}$'
  ) then
    raise exception 'Há linhas sem matrícula ou com data em formato inválido (esperado AAAA-MM-DD)';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_linhas) e
    group by trim(e->>'matricula_key'), (e->>'data')::date having count(*) > 1
  ) then
    raise exception 'Arquivo contém matrícula e data repetidas';
  end if;

  -- serializa importações da mesma empresa (evita corrida entre dois envios simultâneos)
  perform pg_advisory_xact_lock(hashtext('ponto_excel:' || p_company_id::text));

  select min((e->>'data')::date), max((e->>'data')::date) into v_min, v_max from jsonb_array_elements(p_linhas) e;

  insert into public.ponto_excel_importacoes (company_id, arquivo_nome, arquivo_sha256, data_min, data_max, linhas_recebidas, importado_por)
  values (p_company_id, left(coalesce(p_arquivo_nome, ''), 255), lower(p_arquivo_sha256), v_min, v_max, jsonb_array_length(p_linhas), v_uid)
  returning id into v_imp;

  for v_l in select value from jsonb_array_elements(p_linhas) loop
    v_mat := nullif(trim(v_l->>'matricula_key'), '');
    v_data := (v_l->>'data')::date;
    if v_data < date '2000-01-01' or v_data > date '2100-12-31' then raise exception 'Data fora do intervalo aceito: %', v_data; end if;
    if jsonb_typeof(v_l->'batidas') <> 'array' or jsonb_array_length(v_l->'batidas') <> 8 then
      raise exception 'Batidas inválidas para % em %', v_mat, v_data;
    end if;
    select array_agg(nullif(trim(b.value #>> '{}'), '') order by b.ordinality) into v_bat
      from jsonb_array_elements(v_l->'batidas') with ordinality b;
    if exists (select 1 from unnest(v_bat) x where length(x) > 40) then
      raise exception 'Batida com texto longo demais para % em %', v_mat, v_data;
    end if;
    v_he70 := (v_l->>'he70_min')::integer;
    v_he100 := (v_l->>'he100_min')::integer;
    v_not := coalesce((v_l->>'noturno_min')::integer, 0);
    v_norm := coalesce((v_l->>'normais_min')::integer, 0);
    v_deb := coalesce((v_l->>'debito_min')::integer, 0);
    if v_he70 is null or v_he100 is null then raise exception 'HE 70%% e HE 100%% são obrigatórias (% em %)', v_mat, v_data; end if;

    select * into v_vig from public.ponto_dia_versoes
      where company_id = p_company_id and matricula_key = v_mat and data = v_data and vigente
      for update;

    if not found then
      insert into public.ponto_dia_versoes (company_id, importacao_id, matricula_key, matricula, data, nome, cargo, batidas,
        he70_min, he100_min, noturno_min, normais_min, debito_min, linha_planilha, vigente)
      values (p_company_id, v_imp, v_mat, coalesce(v_l->>'matricula', v_mat), v_data, v_l->>'nome', v_l->>'cargo', v_bat,
        v_he70, v_he100, v_not, v_norm, v_deb, (v_l->>'linha')::integer, true);
      v_novas := v_novas + 1;

    elsif v_vig.batidas is not distinct from v_bat and v_vig.he70_min = v_he70 and v_vig.he100_min = v_he100
      and v_vig.noturno_min = v_not and v_vig.normais_min = v_norm and v_vig.debito_min = v_deb then
      v_iguais := v_iguais + 1;

    elsif exists (
      select 1 from public.ponto_dia_conflitos c
      join public.ponto_dia_versoes v on v.id = c.versao_nova_id
      where c.company_id = p_company_id and c.matricula_key = v_mat and c.data = v_data and c.status = 'pendente'
        and v.batidas is not distinct from v_bat and v.he70_min = v_he70 and v.he100_min = v_he100
        and v.noturno_min = v_not and v.normais_min = v_norm and v.debito_min = v_deb
    ) then
      v_ja := v_ja + 1;

    elsif exists (
      -- igual a uma versão já decidida (mantida ou substituída): não reabre o conflito
      select 1 from public.ponto_dia_versoes v
      where v.company_id = p_company_id and v.matricula_key = v_mat and v.data = v_data and not v.vigente
        and not exists (select 1 from public.ponto_dia_conflitos c where c.versao_nova_id = v.id and c.status = 'pendente')
        and v.batidas is not distinct from v_bat and v.he70_min = v_he70 and v.he100_min = v_he100
        and v.noturno_min = v_not and v.normais_min = v_norm and v.debito_min = v_deb
    ) then
      v_dec := v_dec + 1;

    else
      insert into public.ponto_dia_versoes (company_id, importacao_id, matricula_key, matricula, data, nome, cargo, batidas,
        he70_min, he100_min, noturno_min, normais_min, debito_min, linha_planilha, vigente)
      values (p_company_id, v_imp, v_mat, coalesce(v_l->>'matricula', v_mat), v_data, v_l->>'nome', v_l->>'cargo', v_bat,
        v_he70, v_he100, v_not, v_norm, v_deb, (v_l->>'linha')::integer, false)
      returning id into v_nova;
      insert into public.ponto_dia_conflitos (company_id, matricula_key, data, versao_nova_id)
      values (p_company_id, v_mat, v_data, v_nova);
      v_conf := v_conf + 1;
    end if;
  end loop;

  update public.ponto_excel_importacoes
     set linhas_novas = v_novas, linhas_iguais = v_iguais, linhas_conflito = v_conf, linhas_conflito_ja_pendente = v_ja,
         linhas_ja_decididas = v_dec
   where id = v_imp;

  return jsonb_build_object('ok', true, 'importacao_id', v_imp, 'novas', v_novas, 'iguais', v_iguais,
    'conflitos', v_conf, 'ja_pendentes', v_ja, 'ja_decididas', v_dec, 'data_min', v_min, 'data_max', v_max);
end;
$$;

-- 6) Decisão explícita sobre um conflito: manter a vigente ou passar a usar a versão nova.
create or replace function public.fn_ponto_excel_resolver_conflito(
  p_conflito_id uuid,
  p_acao text,
  p_observacao text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_c public.ponto_dia_conflitos%rowtype;
begin
  if v_uid is null then raise exception 'Usuário não autenticado'; end if;
  if p_acao not in ('manter', 'substituir') then raise exception 'Ação inválida'; end if;

  select * into v_c from public.ponto_dia_conflitos where id = p_conflito_id;
  if not found then raise exception 'Conflito não encontrado'; end if;
  if not public.fn_ponto_he_can_write_company(v_c.company_id) then raise exception 'Sem permissão'; end if;

  -- mesma ordem de travas da importação (empresa → linhas), evitando deadlock
  perform pg_advisory_xact_lock(hashtext('ponto_excel:' || v_c.company_id::text));
  select * into v_c from public.ponto_dia_conflitos where id = p_conflito_id for update;
  if v_c.status <> 'pendente' then raise exception 'Conflito já resolvido (%)', v_c.status; end if;

  if p_acao = 'substituir' then
    update public.ponto_dia_versoes set vigente = false
     where company_id = v_c.company_id and matricula_key = v_c.matricula_key and data = v_c.data and vigente;
    update public.ponto_dia_versoes set vigente = true where id = v_c.versao_nova_id;
  end if;

  update public.ponto_dia_conflitos
     set status = case when p_acao = 'substituir' then 'substituida' else 'mantida' end,
         resolvido_por = v_uid, resolvido_em = now(), observacao = nullif(trim(coalesce(p_observacao, '')), '')
   where id = p_conflito_id;

  return jsonb_build_object('ok', true, 'status', case when p_acao = 'substituir' then 'substituida' else 'mantida' end);
end;
$$;

revoke all on function public.fn_ponto_excel_importar(uuid, text, text, jsonb) from public, anon;
revoke all on function public.fn_ponto_excel_resolver_conflito(uuid, text, text) from public, anon;
grant execute on function public.fn_ponto_excel_importar(uuid, text, text, jsonb) to authenticated;
grant execute on function public.fn_ponto_excel_resolver_conflito(uuid, text, text) to authenticated;

commit;
