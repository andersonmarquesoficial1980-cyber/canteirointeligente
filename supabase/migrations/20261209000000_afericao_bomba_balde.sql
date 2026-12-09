-- Aferição de bomba (comboio e tanque): compara o que o medidor marcou com o balde medidor.
-- NÃO usa nem altera saldo: o diesel do balde volta ao reservatório. Aditiva: duas colunas novas, linhas antigas intactas.
alter table public.abastecimento_comboio_afericoes add column if not exists leitura_bomba numeric, add column if not exists litros_balde numeric;
alter table public.abastecimento_tanque_afericoes  add column if not exists leitura_bomba numeric, add column if not exists litros_balde numeric;

create or replace function public.fn_comboio_afericao_calcula() returns trigger language plpgsql as $$
declare v_saldo numeric;
begin
  if new.leitura_bomba is not null then
    new.litros_medido := coalesce(new.litros_balde, new.litros_medido);
    new.saldo_sistema := 0;
    new.diferenca := new.leitura_bomba - new.litros_medido;
    return new;
  end if;
  select saldo_atual into v_saldo from public.comboio_saldo where company_id = new.company_id and comboio_fleet = new.comboio_fleet;
  new.saldo_sistema := coalesce(v_saldo, 0);
  new.diferenca := new.saldo_sistema - new.litros_medido;
  return new;
end $$;

create or replace function public.fn_tanque_afericao_calcula() returns trigger language plpgsql as $$
declare v_saldo numeric;
begin
  if new.leitura_bomba is not null then
    new.litros_medido := coalesce(new.litros_balde, new.litros_medido);
    new.saldo_sistema := 0;
    new.diferenca := new.leitura_bomba - new.litros_medido;
    return new;
  end if;
  select saldo_atual into v_saldo from public.abastecimento_tanque_saldos where tanque_id = new.tanque_id;
  new.saldo_sistema := coalesce(v_saldo, 0);
  new.diferenca := new.saldo_sistema - new.litros_medido;
  return new;
end $$;
