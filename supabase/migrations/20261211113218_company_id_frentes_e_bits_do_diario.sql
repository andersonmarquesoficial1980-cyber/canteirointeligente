-- Empresa (company_id) nas frentes fresadas (equipment_production_areas) e nas trocas de bits (bit_entries).
-- Autorizado pelo Anderson em 11/12/2026. Antes (read-only): 571 frentes e 29 bits com company_id vazio
-- em diários com empresa; nenhuma linha com empresa diferente da do diário. Bits de diários que não existem mais ficam como estão.
-- 1) Toda linha nova (formulário, envio offline, versões antigas do app) recebe a empresa do próprio diário, como
--    sync_rdo_producao_company_id faz no RDO. Usa wf_diary_company (a mesma função das regras de acesso).
-- 2) Linhas antigas recebem a empresa do próprio diário.
-- Efeito: leitura liberada aos usuários da mesma empresa (política "Isolamento company_id"); gravar continua restrito
-- por wf_rbac_* (wf_diario_pode: dono, quem criou ou admin de equipamentos) e wf_tenant_*.
-- Rollback: supabase/rollbacks/company_id_frentes_bits_11dez_ROLLBACK.sql

create or replace function public.sync_diary_child_company_id()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_company uuid;
begin
  if new.diary_id is not null then
    v_company := public.wf_diary_company(new.diary_id);
    if v_company is not null then
      new.company_id := v_company;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_diary_child_company_id on public.equipment_production_areas;
create trigger trg_sync_diary_child_company_id
  before insert or update of diary_id, company_id on public.equipment_production_areas
  for each row execute function public.sync_diary_child_company_id();

drop trigger if exists trg_sync_diary_child_company_id on public.bit_entries;
create trigger trg_sync_diary_child_company_id
  before insert or update of diary_id, company_id on public.bit_entries
  for each row execute function public.sync_diary_child_company_id();

update public.equipment_production_areas a
   set company_id = d.company_id
  from public.equipment_diaries d
 where d.id = a.diary_id and a.company_id is null and d.company_id is not null;

update public.bit_entries b
   set company_id = d.company_id
  from public.equipment_diaries d
 where d.id = b.diary_id and b.company_id is null and d.company_id is not null;
