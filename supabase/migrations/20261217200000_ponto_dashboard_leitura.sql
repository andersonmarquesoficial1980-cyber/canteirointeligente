-- Aplicada em 2026-12-17 (aprovada pelo usuário). Leitura do dashboard "Conferência de Ponto" separada do acesso a Gestão de Pessoas.
--
-- Quem lê (servidor decide; o front só reflete):
--   a) quem já lê o ponto hoje: fn_ponto_he_can_write_company (superadmin; admin, Administrador, Gerente, RH,
--      Gestão de Pessoas da empresa) — nada muda para eles;
--   b) NOVO: usuário da MESMA empresa (profiles.company_id) com WF Dashboards ativo (user_permissions.modulo_dashboard)
--      e 'conferencia_ponto' listado EXPLICITAMENTE em user_permissions.dashboards_permitidos.
--      "Todos os dashboards" (NULL) e is_admin NÃO bastam: dado de ponto exige concessão nominal.
--
-- O que NÃO muda: nenhuma policy, nenhuma tabela, nenhuma linha. Quem concede continua sendo quem já pode
-- alterar user_permissions (policies wf_rbac_insert/update: wf_is_full_admin). Ninguém ganha acesso ao aplicar
-- esta migração: a concessão b) depende de um administrador marcar o dashboard para o usuário.
--
-- O que o grupo b) passa a ler, só por estas funções (sem SELECT direto nas tabelas):
--   - dias VIGENTES do período (matrícula, nome, cargo, data, batidas, minutos de HE/noturno/normais/débito)
--     e se o dia tem conflito pendente (sem o conteúdo da versão em conflito, sem id/linha/arquivo de origem);
--   - a última importação que cobre o período (data/hora, nome do arquivo, datas mín./máx.; sem quem importou nem hash).
-- Escrita: nenhuma. Período máximo por chamada: 366 dias.

create or replace function public.fn_ponto_dashboard_pode_ler(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and p_company_id is not null and (
    public.fn_ponto_he_can_write_company(p_company_id)
    or exists (
      select 1
      from public.user_permissions up
      join public.profiles p on p.user_id = up.user_id
      where up.user_id = auth.uid()
        and p.company_id = p_company_id
        and coalesce(up.modulo_dashboard, false)
        and up.dashboards_permitidos is not null
        and 'conferencia_ponto' = any (up.dashboards_permitidos)
    )
  );
$$;

create or replace function public.fn_ponto_dashboard_dias(p_company_id uuid, p_inicio date, p_fim date)
returns table (
  matricula_key text, matricula text, data date, nome text, cargo text, batidas text[],
  he70_min integer, he100_min integer, noturno_min integer, normais_min integer, debito_min integer,
  conflito_pendente boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.fn_ponto_dashboard_pode_ler(p_company_id) then
    raise exception 'sem acesso ao dashboard de conferência de ponto' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_inicio > p_fim or p_fim - p_inicio > 366 then
    raise exception 'período inválido (máximo 366 dias)' using errcode = '22023';
  end if;
  return query
    select v.matricula_key, v.matricula, v.data, v.nome, v.cargo, v.batidas,
           v.he70_min, v.he100_min, v.noturno_min, v.normais_min, v.debito_min,
           exists (select 1 from public.ponto_dia_conflitos c
                   where c.company_id = v.company_id and c.matricula_key = v.matricula_key
                     and c.data = v.data and c.status = 'pendente')
    from public.ponto_dia_versoes v
    where v.company_id = p_company_id and v.vigente and v.data between p_inicio and p_fim
    order by v.data, v.matricula_key, v.id;
end;
$$;

create or replace function public.fn_ponto_dashboard_importacao(p_company_id uuid, p_inicio date, p_fim date)
returns table (created_at timestamptz, arquivo_nome text, data_min date, data_max date)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.fn_ponto_dashboard_pode_ler(p_company_id) then
    raise exception 'sem acesso ao dashboard de conferência de ponto' using errcode = '42501';
  end if;
  return query
    select i.created_at, i.arquivo_nome, i.data_min, i.data_max
    from public.ponto_excel_importacoes i
    where i.company_id = p_company_id and i.data_min <= p_fim and i.data_max >= p_inicio
    order by i.created_at desc
    limit 1;
end;
$$;

revoke all on function public.fn_ponto_dashboard_pode_ler(uuid) from public, anon;
revoke all on function public.fn_ponto_dashboard_dias(uuid, date, date) from public, anon;
revoke all on function public.fn_ponto_dashboard_importacao(uuid, date, date) from public, anon;
grant execute on function public.fn_ponto_dashboard_pode_ler(uuid) to authenticated;
grant execute on function public.fn_ponto_dashboard_dias(uuid, date, date) to authenticated;
grant execute on function public.fn_ponto_dashboard_importacao(uuid, date, date) to authenticated;

-- Reversão: drop function public.fn_ponto_dashboard_importacao(uuid, date, date);
--           drop function public.fn_ponto_dashboard_dias(uuid, date, date);
--           drop function public.fn_ponto_dashboard_pode_ler(uuid);
