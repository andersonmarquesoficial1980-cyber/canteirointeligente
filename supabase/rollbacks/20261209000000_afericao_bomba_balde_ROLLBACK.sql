-- ROLLBACK: restaura as funções antigas e remove as colunas novas (só depois de exportar as aferições novas, se houver)
create or replace function public.fn_comboio_afericao_calcula() returns trigger language plpgsql as $$
declare v_saldo numeric;
begin
  select saldo_atual into v_saldo from public.comboio_saldo where company_id = new.company_id and comboio_fleet = new.comboio_fleet;
  new.saldo_sistema := coalesce(v_saldo, 0);
  new.diferenca := new.saldo_sistema - new.litros_medido;
  return new;
end $$;
create or replace function public.fn_tanque_afericao_calcula() returns trigger language plpgsql as $$
declare v_saldo numeric;
begin
  select saldo_atual into v_saldo from public.abastecimento_tanque_saldos where tanque_id = new.tanque_id;
  new.saldo_sistema := coalesce(v_saldo, 0);
  new.diferenca := new.saldo_sistema - new.litros_medido;
  return new;
end $$;
alter table public.abastecimento_comboio_afericoes drop column if exists leitura_bomba, drop column if exists litros_balde;
alter table public.abastecimento_tanque_afericoes  drop column if exists leitura_bomba, drop column if exists litros_balde;
