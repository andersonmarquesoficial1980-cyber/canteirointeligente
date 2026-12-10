-- Último apontamento por frota. RDO de Pátio Central (tipo_rdo='PATIO') NÃO conta como apontamento em obra;
-- vira informação separada: patio_ultima_data e patio_dias_30 (dias distintos com RDO de Pátio nos últimos 30).
-- Somente leitura. SECURITY INVOKER: respeita a RLS de quem chama.
-- Muda o tipo de retorno (nova coluna rdo_equipes), por isso drop + create.
drop function if exists public.equipamentos_ultimo_apontamento(uuid);

create function public.equipamentos_ultimo_apontamento(p_company_id uuid)
returns table (
  frota text,
  diario_data date, diario_status text, diario_local text, diario_operador text,
  rdo_data date, rdo_obra text, rdo_encarregado text, rdo_cancelamento text,
  rdo_equipes text[],
  patio_ultima_data date, patio_dias_30 integer
)
language sql
stable
security invoker
set search_path = public
as $$
  with d as (
    select distinct on (upper(trim(ed.equipment_fleet)))
      upper(trim(ed.equipment_fleet)) as f, ed.date, ed.work_status, ed.location_address,
      coalesce(nullif(trim(ed.operator_name), ''), nullif(trim(ed.operator_solo), '')) as operador
    from public.equipment_diaries ed
    where ed.company_id = p_company_id
      and ed.status = 'enviado'
      and coalesce(ed.is_auto, false) = false
      and nullif(trim(ed.equipment_fleet), '') is not null
    order by upper(trim(ed.equipment_fleet)), ed.date desc, ed.created_at desc
  ),
  rv as (
    select upper(trim(re.frota)) as f, rd.data, rd.created_at, rd.obra_nome, rd.local,
           rd.encarregado, rd.motivo_cancelamento, rd.equipe
    from public.rdo_equipamentos re
    join public.rdo_diarios rd on rd.id = re.rdo_id
    where rd.company_id = p_company_id
      and coalesce(lower(rd.status_validacao), '') <> 'rascunho'
      and coalesce(upper(rd.tipo_rdo), '') <> 'PATIO'
      and nullif(trim(re.frota), '') is not null
  ),
  pv as (
    select upper(trim(re.frota)) as f, rd.data
    from public.rdo_equipamentos re
    join public.rdo_diarios rd on rd.id = re.rdo_id
    where rd.company_id = p_company_id
      and coalesce(lower(rd.status_validacao), '') <> 'rascunho'
      and upper(coalesce(rd.tipo_rdo, '')) = 'PATIO'
      and nullif(trim(re.frota), '') is not null
  ),
  p as (
    select pv.f, max(pv.data) as ultima,
           count(distinct pv.data) filter (where pv.data >= current_date - 29)::int as dias30
    from pv group by pv.f
  ),
  r as (
    select distinct on (rv.f)
      rv.f, rv.data,
      coalesce(nullif(trim(rv.obra_nome), ''), nullif(trim(rv.local), '')) as obra,
      rv.encarregado, nullif(trim(rv.motivo_cancelamento), '') as cancelamento
    from rv
    order by rv.f, rv.data desc, rv.created_at desc
  ),
  req as (
    -- todas as equipes dos RDOs do último dia (o equipamento pode aparecer em mais de um RDO no mesmo dia)
    select rv.f, array_agg(distinct upper(trim(rv.equipe))) filter (where nullif(trim(rv.equipe), '') is not null) as equipes
    from rv join r on r.f = rv.f and r.data = rv.data
    group by rv.f
  )
  select coalesce(d.f, r.f, p.f), d.date, d.work_status, d.location_address, d.operador,
         r.data, r.obra, r.encarregado, r.cancelamento, req.equipes,
         p.ultima, p.dias30
  from d
  full join r on r.f = d.f
  left join req on req.f = r.f
  full join p on p.f = coalesce(d.f, r.f);
$$;

revoke all on function public.equipamentos_ultimo_apontamento(uuid) from public, anon;
grant execute on function public.equipamentos_ultimo_apontamento(uuid) to authenticated;
