-- Dedupe: mesmo defeito (frota + mesmos itens) já ABERTO não gera nova ocorrência a cada checklist.
alter table public.equipamentos_ocorrencias add column if not exists preop_itens_key text null;

create or replace function public.preop_nao_conforme_abre_ocorrencia()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  with x as (
    select n.preop_checklist_id id, count(*) n,
           md5(string_agg(n.item_id, ',' order by n.item_id)) chave,
           string_agg('• ' || coalesce(s.item_name, n.item_id) || coalesce(' — ' || nullif(n.observation,''), ''), E'\n' order by s.item_name) itens,
           min(n.photo_url) filter (where n.photo_url is not null) foto
    from new_rows n left join public.checklist_items_standard s on s.id::text = n.item_id
    where n.status = 'nao_ok' group by n.preop_checklist_id
  ), alvo as (
    select x.*, c.company_id, c.equipment_fleet, c.date, c.period, c.operator_name, c.created_by, eq.id eq_id
    from x join public.equipment_preop_checklists c on c.id = x.id
    join public.equipamentos eq on eq.company_id = c.company_id and upper(trim(eq.frota)) = upper(trim(c.equipment_fleet))
  ), reincid as (
    -- defeito idêntico já aberto: só marca atividade, não duplica
    update public.equipamentos_ocorrencias o set updated_at = now()
    from alvo a
    where o.company_id = a.company_id and o.origem = 'checklist' and o.status = 'ABERTA'
      and upper(trim(o.frota)) = upper(trim(a.equipment_fleet)) and o.preop_itens_key = a.chave
      and o.preop_checklist_id is distinct from a.id
    returning a.id
  )
  insert into public.equipamentos_ocorrencias
    (equipamento_id, company_id, frota, titulo, descricao, tipo, prioridade, status, origem,
     solicitante_nome, solicitante_perfil, foto_url, created_by, preop_checklist_id, preop_itens_key)
  select a.eq_id, a.company_id, a.equipment_fleet,
         'Checklist: ' || a.n || ' item(ns) não conforme — ' || a.equipment_fleet,
         'Checklist pré-operação de ' || to_char(a.date,'DD/MM/YYYY') || ' (' || a.period || ')' || E'\n' || a.itens,
         'OCORRÊNCIA',
         case when a.itens ~* '(freio|extintor|pneu|lagarta|vazamento|dire[cç][aã]o)' then 'ALTA' else 'NORMAL' end,
         'ABERTA', 'checklist', coalesce(a.operator_name,''), 'Operador (checklist)', a.foto, a.created_by, a.id, a.chave
  from alvo a
  where not exists (select 1 from reincid r where r.id = a.id)
  on conflict (preop_checklist_id) where preop_checklist_id is not null
  do update set titulo = excluded.titulo, descricao = excluded.descricao, prioridade = excluded.prioridade,
                foto_url = excluded.foto_url, preop_itens_key = excluded.preop_itens_key, updated_at = now()
     where public.equipamentos_ocorrencias.status = 'ABERTA';
  return null;
end $$;

-- Preenche a chave nas ocorrências já criadas e cancela as repetições (mantém a mais antiga aberta)
update public.equipamentos_ocorrencias o set preop_itens_key = k.chave
from (select preop_checklist_id id, md5(string_agg(item_id, ',' order by item_id)) chave
      from public.equipment_preop_checklist_entries where status='nao_ok' group by 1) k
where o.preop_checklist_id = k.id and o.origem='checklist' and o.preop_itens_key is null;

update public.equipamentos_ocorrencias o
set status='CANCELADA', resposta_manutencao='Repetição do mesmo defeito já aberto em ocorrência anterior da mesma frota (checklist).',
    respondido_em=now(), respondido_por='Sistema', updated_at=now()
where o.origem='checklist' and o.status='ABERTA' and exists (
  select 1 from public.equipamentos_ocorrencias o2
  where o2.company_id=o.company_id and o2.origem='checklist' and o2.status='ABERTA'
    and upper(trim(o2.frota))=upper(trim(o.frota)) and o2.preop_itens_key=o.preop_itens_key
    and (o2.created_at, o2.id) < (o.created_at, o.id));
