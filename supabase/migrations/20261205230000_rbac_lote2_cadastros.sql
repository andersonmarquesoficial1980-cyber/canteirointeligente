-- RBAC Lote 2 (cadastros): só grava quem é admin da seção OU tem o módulo que usa aquele cadastro no dia a dia.
-- Todos continuam VENDO os cadastros. Apenas travas RESTRICTIVE; nada é apagado. Reversão em supabase/rollbacks/20261205230000_*
create or replace function public.wf_has_modulo(_m text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.profiles p left join public.user_permissions up on up.user_id = p.user_id
                 where p.user_id = auth.uid()
                   and (p.role = 'superadmin' or p.perfil = 'Administrador' or p.perfil = 'Gerente'
                        or coalesce((to_jsonb(up) ->> ('modulo_' || _m))::boolean, false)));
$$;
revoke all on function public.wf_has_modulo(text) from public, anon;
grant execute on function public.wf_has_modulo(text) to authenticated;


-- employees
drop policy if exists wf_rbac_insert on public.employees;
drop policy if exists wf_rbac_update on public.employees;
drop policy if exists wf_rbac_delete on public.employees;
create policy wf_rbac_insert on public.employees as restrictive for insert to authenticated with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('encarregados')) or (select public.wf_admin_can('engenheiros')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')) or (((select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia'))) and origem = 'TERCEIRO'));
create policy wf_rbac_update on public.employees as restrictive for update to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('encarregados')) or (select public.wf_admin_can('engenheiros')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')) or (((select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia'))) and origem = 'TERCEIRO')) with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('encarregados')) or (select public.wf_admin_can('engenheiros')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')) or (((select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia'))) and origem = 'TERCEIRO'));
create policy wf_rbac_delete on public.employees as restrictive for delete to authenticated using ((select public.wf_admin_can('funcionarios')));

-- funcoes
drop policy if exists wf_rbac_insert on public.funcoes;
drop policy if exists wf_rbac_update on public.funcoes;
drop policy if exists wf_rbac_delete on public.funcoes;
create policy wf_rbac_insert on public.funcoes as restrictive for insert to authenticated with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('encarregados')) or (select public.wf_admin_can('engenheiros')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')) or (select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia')));
create policy wf_rbac_update on public.funcoes as restrictive for update to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('encarregados')) or (select public.wf_admin_can('engenheiros')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')) or (select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia'))) with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('encarregados')) or (select public.wf_admin_can('engenheiros')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')) or (select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia')));
create policy wf_rbac_delete on public.funcoes as restrictive for delete to authenticated using ((select public.wf_admin_can('funcoes')) or (select public.wf_admin_can('funcionarios')));

-- equipamentos
drop policy if exists wf_rbac_insert on public.equipamentos;
drop policy if exists wf_rbac_update on public.equipamentos;
drop policy if exists wf_rbac_delete on public.equipamentos;
create policy wf_rbac_insert on public.equipamentos as restrictive for insert to authenticated with check ((select public.wf_admin_can('maquinas')) or (select public.wf_admin_can('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')) or (select public.wf_has_modulo('equipamentos')));
create policy wf_rbac_update on public.equipamentos as restrictive for update to authenticated using ((select public.wf_admin_can('maquinas')) or (select public.wf_admin_can('equipamentos')) or (select public.wf_has_modulo('gestao_frotas'))) with check ((select public.wf_admin_can('maquinas')) or (select public.wf_admin_can('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')));
create policy wf_rbac_delete on public.equipamentos as restrictive for delete to authenticated using ((select public.wf_admin_can('maquinas')) or (select public.wf_admin_can('equipamentos')));

-- equipamento_tipos
drop policy if exists wf_rbac_insert on public.equipamento_tipos;
drop policy if exists wf_rbac_update on public.equipamento_tipos;
drop policy if exists wf_rbac_delete on public.equipamento_tipos;
create policy wf_rbac_insert on public.equipamento_tipos as restrictive for insert to authenticated with check ((select public.wf_admin_can('tipos_equipamento')) or (select public.wf_admin_can('equipamentos')));
create policy wf_rbac_update on public.equipamento_tipos as restrictive for update to authenticated using ((select public.wf_admin_can('tipos_equipamento')) or (select public.wf_admin_can('equipamentos'))) with check ((select public.wf_admin_can('tipos_equipamento')) or (select public.wf_admin_can('equipamentos')));
create policy wf_rbac_delete on public.equipamento_tipos as restrictive for delete to authenticated using ((select public.wf_admin_can('tipos_equipamento')) or (select public.wf_admin_can('equipamentos')));

-- equipment_type_operators
drop policy if exists wf_rbac_insert on public.equipment_type_operators;
drop policy if exists wf_rbac_update on public.equipment_type_operators;
drop policy if exists wf_rbac_delete on public.equipment_type_operators;
create policy wf_rbac_insert on public.equipment_type_operators as restrictive for insert to authenticated with check ((select public.wf_admin_can('operadores_habilitados')) or (select public.wf_admin_can('equipamentos')));
create policy wf_rbac_update on public.equipment_type_operators as restrictive for update to authenticated using ((select public.wf_admin_can('operadores_habilitados')) or (select public.wf_admin_can('equipamentos'))) with check ((select public.wf_admin_can('operadores_habilitados')) or (select public.wf_admin_can('equipamentos')));
create policy wf_rbac_delete on public.equipment_type_operators as restrictive for delete to authenticated using ((select public.wf_admin_can('operadores_habilitados')) or (select public.wf_admin_can('equipamentos')));

-- ci_equipes
drop policy if exists wf_rbac_insert on public.ci_equipes;
drop policy if exists wf_rbac_update on public.ci_equipes;
drop policy if exists wf_rbac_delete on public.ci_equipes;
create policy wf_rbac_insert on public.ci_equipes as restrictive for insert to authenticated with check ((select public.wf_admin_can('equipes')));
create policy wf_rbac_update on public.ci_equipes as restrictive for update to authenticated using ((select public.wf_admin_can('equipes'))) with check ((select public.wf_admin_can('equipes')));
create policy wf_rbac_delete on public.ci_equipes as restrictive for delete to authenticated using ((select public.wf_admin_can('equipes')));

-- empresas_parceiras
drop policy if exists wf_rbac_insert on public.empresas_parceiras;
drop policy if exists wf_rbac_update on public.empresas_parceiras;
drop policy if exists wf_rbac_delete on public.empresas_parceiras;
create policy wf_rbac_insert on public.empresas_parceiras as restrictive for insert to authenticated with check ((select public.wf_admin_can('empresas_parceiras')) or (select public.wf_admin_can('terceirizados')) or (select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia')));
create policy wf_rbac_update on public.empresas_parceiras as restrictive for update to authenticated using ((select public.wf_admin_can('empresas_parceiras')) or (select public.wf_admin_can('terceirizados')) or (select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia'))) with check ((select public.wf_admin_can('empresas_parceiras')) or (select public.wf_admin_can('terceirizados')) or (select public.wf_has_modulo('obras')) or (select public.wf_has_modulo('encarregado')) or (select public.wf_has_modulo('engenharia')));
create policy wf_rbac_delete on public.empresas_parceiras as restrictive for delete to authenticated using ((select public.wf_admin_can('empresas_parceiras')) or (select public.wf_admin_can('terceirizados')));

-- truck_registry
drop policy if exists wf_rbac_insert on public.truck_registry;
drop policy if exists wf_rbac_update on public.truck_registry;
drop policy if exists wf_rbac_delete on public.truck_registry;
create policy wf_rbac_insert on public.truck_registry as restrictive for insert to authenticated with check ((select public.wf_admin_can('caminhoes')));
create policy wf_rbac_update on public.truck_registry as restrictive for update to authenticated using ((select public.wf_admin_can('caminhoes'))) with check ((select public.wf_admin_can('caminhoes')));
create policy wf_rbac_delete on public.truck_registry as restrictive for delete to authenticated using ((select public.wf_admin_can('caminhoes')));

-- ogs_reference
drop policy if exists wf_rbac_insert on public.ogs_reference;
drop policy if exists wf_rbac_update on public.ogs_reference;
drop policy if exists wf_rbac_delete on public.ogs_reference;
create policy wf_rbac_insert on public.ogs_reference as restrictive for insert to authenticated with check ((select public.wf_admin_can('ogs')));
create policy wf_rbac_update on public.ogs_reference as restrictive for update to authenticated using ((select public.wf_admin_can('ogs'))) with check ((select public.wf_admin_can('ogs')));
create policy wf_rbac_delete on public.ogs_reference as restrictive for delete to authenticated using ((select public.wf_admin_can('ogs')));

-- sst_responsaveis
drop policy if exists wf_rbac_insert on public.sst_responsaveis;
drop policy if exists wf_rbac_update on public.sst_responsaveis;
drop policy if exists wf_rbac_delete on public.sst_responsaveis;
create policy wf_rbac_insert on public.sst_responsaveis as restrictive for insert to authenticated with check ((select public.wf_admin_can('sst')) or (select public.wf_has_modulo('sst')));
create policy wf_rbac_update on public.sst_responsaveis as restrictive for update to authenticated using ((select public.wf_admin_can('sst')) or (select public.wf_has_modulo('sst'))) with check ((select public.wf_admin_can('sst')) or (select public.wf_has_modulo('sst')));
create policy wf_rbac_delete on public.sst_responsaveis as restrictive for delete to authenticated using ((select public.wf_admin_can('sst')) or (select public.wf_has_modulo('sst')));

-- abastecimento_config
drop policy if exists wf_rbac_insert on public.abastecimento_config;
drop policy if exists wf_rbac_update on public.abastecimento_config;
drop policy if exists wf_rbac_delete on public.abastecimento_config;
create policy wf_rbac_insert on public.abastecimento_config as restrictive for insert to authenticated with check ((select public.wf_admin_can('abastecimento')));
create policy wf_rbac_update on public.abastecimento_config as restrictive for update to authenticated using ((select public.wf_admin_can('abastecimento'))) with check ((select public.wf_admin_can('abastecimento')));
create policy wf_rbac_delete on public.abastecimento_config as restrictive for delete to authenticated using ((select public.wf_admin_can('abastecimento')));

-- abastecimento_tanques
drop policy if exists wf_rbac_insert on public.abastecimento_tanques;
drop policy if exists wf_rbac_update on public.abastecimento_tanques;
drop policy if exists wf_rbac_delete on public.abastecimento_tanques;
create policy wf_rbac_insert on public.abastecimento_tanques as restrictive for insert to authenticated with check ((select public.wf_admin_can('abastecimento')) or (select public.wf_has_modulo('abastecimento')));
create policy wf_rbac_update on public.abastecimento_tanques as restrictive for update to authenticated using ((select public.wf_admin_can('abastecimento')) or (select public.wf_has_modulo('abastecimento'))) with check ((select public.wf_admin_can('abastecimento')) or (select public.wf_has_modulo('abastecimento')));
create policy wf_rbac_delete on public.abastecimento_tanques as restrictive for delete to authenticated using ((select public.wf_admin_can('abastecimento')));

-- employee_documentos
drop policy if exists wf_rbac_insert on public.employee_documentos;
drop policy if exists wf_rbac_update on public.employee_documentos;
drop policy if exists wf_rbac_delete on public.employee_documentos;
create policy wf_rbac_insert on public.employee_documentos as restrictive for insert to authenticated with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('sst')));
create policy wf_rbac_update on public.employee_documentos as restrictive for update to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('sst'))) with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('sst')));
create policy wf_rbac_delete on public.employee_documentos as restrictive for delete to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('sst')));

-- employee_historico
drop policy if exists wf_rbac_insert on public.employee_historico;
drop policy if exists wf_rbac_update on public.employee_historico;
drop policy if exists wf_rbac_delete on public.employee_historico;
create policy wf_rbac_insert on public.employee_historico as restrictive for insert to authenticated with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')));
create policy wf_rbac_update on public.employee_historico as restrictive for update to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador'))) with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')));
create policy wf_rbac_delete on public.employee_historico as restrictive for delete to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('programador')));

-- vacation_records
drop policy if exists wf_rbac_insert on public.vacation_records;
drop policy if exists wf_rbac_update on public.vacation_records;
drop policy if exists wf_rbac_delete on public.vacation_records;
create policy wf_rbac_insert on public.vacation_records as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.vacation_records as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.vacation_records as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));

-- vacation_periods
drop policy if exists wf_rbac_insert on public.vacation_periods;
drop policy if exists wf_rbac_update on public.vacation_periods;
drop policy if exists wf_rbac_delete on public.vacation_periods;
create policy wf_rbac_insert on public.vacation_periods as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.vacation_periods as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.vacation_periods as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));

-- rh_candidatos
drop policy if exists wf_rbac_insert on public.rh_candidatos;
drop policy if exists wf_rbac_update on public.rh_candidatos;
drop policy if exists wf_rbac_delete on public.rh_candidatos;
create policy wf_rbac_insert on public.rh_candidatos as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.rh_candidatos as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.rh_candidatos as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('gestao_pessoas')) or (select public.wf_has_modulo('rh')));

-- wf_custo_funcionario_mensal
drop policy if exists wf_rbac_insert on public.wf_custo_funcionario_mensal;
drop policy if exists wf_rbac_update on public.wf_custo_funcionario_mensal;
drop policy if exists wf_rbac_delete on public.wf_custo_funcionario_mensal;
create policy wf_rbac_insert on public.wf_custo_funcionario_mensal as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.wf_custo_funcionario_mensal as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.wf_custo_funcionario_mensal as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));

-- wf_stg_funcionarios
drop policy if exists wf_rbac_insert on public.wf_stg_funcionarios;
drop policy if exists wf_rbac_update on public.wf_stg_funcionarios;
drop policy if exists wf_rbac_delete on public.wf_stg_funcionarios;
create policy wf_rbac_insert on public.wf_stg_funcionarios as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.wf_stg_funcionarios as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.wf_stg_funcionarios as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));

-- wf_stg_provisionamento
drop policy if exists wf_rbac_insert on public.wf_stg_provisionamento;
drop policy if exists wf_rbac_update on public.wf_stg_provisionamento;
drop policy if exists wf_rbac_delete on public.wf_stg_provisionamento;
create policy wf_rbac_insert on public.wf_stg_provisionamento as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.wf_stg_provisionamento as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.wf_stg_provisionamento as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));

-- wf_import_lotes
drop policy if exists wf_rbac_insert on public.wf_import_lotes;
drop policy if exists wf_rbac_update on public.wf_import_lotes;
drop policy if exists wf_rbac_delete on public.wf_import_lotes;
create policy wf_rbac_insert on public.wf_import_lotes as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.wf_import_lotes as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.wf_import_lotes as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));

-- wf_funcionario_match_queue
drop policy if exists wf_rbac_insert on public.wf_funcionario_match_queue;
drop policy if exists wf_rbac_update on public.wf_funcionario_match_queue;
drop policy if exists wf_rbac_delete on public.wf_funcionario_match_queue;
create policy wf_rbac_insert on public.wf_funcionario_match_queue as restrictive for insert to authenticated with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_update on public.wf_funcionario_match_queue as restrictive for update to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh'))) with check ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));
create policy wf_rbac_delete on public.wf_funcionario_match_queue as restrictive for delete to authenticated using ((select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')));

-- employee_name_aliases
drop policy if exists wf_rbac_insert on public.employee_name_aliases;
drop policy if exists wf_rbac_update on public.employee_name_aliases;
drop policy if exists wf_rbac_delete on public.employee_name_aliases;
create policy wf_rbac_insert on public.employee_name_aliases as restrictive for insert to authenticated with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('gestao_pessoas')));
create policy wf_rbac_update on public.employee_name_aliases as restrictive for update to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('gestao_pessoas'))) with check ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('gestao_pessoas')));
create policy wf_rbac_delete on public.employee_name_aliases as restrictive for delete to authenticated using ((select public.wf_admin_can('funcionarios')) or (select public.wf_admin_can('rh')) or (select public.wf_has_modulo('rh')) or (select public.wf_has_modulo('gestao_pessoas')));

-- ci_centros_custo
drop policy if exists wf_rbac_insert on public.ci_centros_custo;
drop policy if exists wf_rbac_update on public.ci_centros_custo;
drop policy if exists wf_rbac_delete on public.ci_centros_custo;
create policy wf_rbac_insert on public.ci_centros_custo as restrictive for insert to authenticated with check ((select public.wf_admin_can('centros_custo')));
create policy wf_rbac_update on public.ci_centros_custo as restrictive for update to authenticated using ((select public.wf_admin_can('centros_custo'))) with check ((select public.wf_admin_can('centros_custo')));
create policy wf_rbac_delete on public.ci_centros_custo as restrictive for delete to authenticated using ((select public.wf_admin_can('centros_custo')));

-- ci_laboratorios
drop policy if exists wf_rbac_insert on public.ci_laboratorios;
drop policy if exists wf_rbac_update on public.ci_laboratorios;
drop policy if exists wf_rbac_delete on public.ci_laboratorios;
create policy wf_rbac_insert on public.ci_laboratorios as restrictive for insert to authenticated with check ((select public.wf_admin_can('laboratorios')));
create policy wf_rbac_update on public.ci_laboratorios as restrictive for update to authenticated using ((select public.wf_admin_can('laboratorios'))) with check ((select public.wf_admin_can('laboratorios')));
create policy wf_rbac_delete on public.ci_laboratorios as restrictive for delete to authenticated using ((select public.wf_admin_can('laboratorios')));

-- gestao_frotas_multas
drop policy if exists wf_rbac_insert on public.gestao_frotas_multas;
drop policy if exists wf_rbac_update on public.gestao_frotas_multas;
drop policy if exists wf_rbac_delete on public.gestao_frotas_multas;
create policy wf_rbac_insert on public.gestao_frotas_multas as restrictive for insert to authenticated with check ((select public.wf_admin_can('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')));
create policy wf_rbac_update on public.gestao_frotas_multas as restrictive for update to authenticated using ((select public.wf_admin_can('equipamentos')) or (select public.wf_has_modulo('gestao_frotas'))) with check ((select public.wf_admin_can('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')));
create policy wf_rbac_delete on public.gestao_frotas_multas as restrictive for delete to authenticated using ((select public.wf_admin_can('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')));

-- fornecedores
drop policy if exists wf_rbac_insert on public.fornecedores;
drop policy if exists wf_rbac_update on public.fornecedores;
drop policy if exists wf_rbac_delete on public.fornecedores;
create policy wf_rbac_insert on public.fornecedores as restrictive for insert to authenticated with check ((select public.wf_admin_can('fornecedores')));
create policy wf_rbac_update on public.fornecedores as restrictive for update to authenticated using ((select public.wf_admin_can('fornecedores'))) with check ((select public.wf_admin_can('fornecedores')));
create policy wf_rbac_delete on public.fornecedores as restrictive for delete to authenticated using ((select public.wf_admin_can('fornecedores')));

-- usinas
drop policy if exists wf_rbac_insert on public.usinas;
drop policy if exists wf_rbac_update on public.usinas;
drop policy if exists wf_rbac_delete on public.usinas;
create policy wf_rbac_insert on public.usinas as restrictive for insert to authenticated with check ((select public.wf_admin_can('fornecedores')));
create policy wf_rbac_update on public.usinas as restrictive for update to authenticated using ((select public.wf_admin_can('fornecedores'))) with check ((select public.wf_admin_can('fornecedores')));
create policy wf_rbac_delete on public.usinas as restrictive for delete to authenticated using ((select public.wf_admin_can('fornecedores')));

-- materiais
drop policy if exists wf_rbac_insert on public.materiais;
drop policy if exists wf_rbac_update on public.materiais;
drop policy if exists wf_rbac_delete on public.materiais;
create policy wf_rbac_insert on public.materiais as restrictive for insert to authenticated with check ((select public.wf_admin_can('materiais')));
create policy wf_rbac_update on public.materiais as restrictive for update to authenticated using ((select public.wf_admin_can('materiais'))) with check ((select public.wf_admin_can('materiais')));
create policy wf_rbac_delete on public.materiais as restrictive for delete to authenticated using ((select public.wf_admin_can('materiais')));

-- insumos_materiais
drop policy if exists wf_rbac_insert on public.insumos_materiais;
drop policy if exists wf_rbac_update on public.insumos_materiais;
drop policy if exists wf_rbac_delete on public.insumos_materiais;
create policy wf_rbac_insert on public.insumos_materiais as restrictive for insert to authenticated with check ((select public.wf_admin_can('materiais')));
create policy wf_rbac_update on public.insumos_materiais as restrictive for update to authenticated using ((select public.wf_admin_can('materiais'))) with check ((select public.wf_admin_can('materiais')));
create policy wf_rbac_delete on public.insumos_materiais as restrictive for delete to authenticated using ((select public.wf_admin_can('materiais')));

-- tipos_servico
drop policy if exists wf_rbac_insert on public.tipos_servico;
drop policy if exists wf_rbac_update on public.tipos_servico;
drop policy if exists wf_rbac_delete on public.tipos_servico;
create policy wf_rbac_insert on public.tipos_servico as restrictive for insert to authenticated with check ((select public.wf_admin_can('tipos_servico')));
create policy wf_rbac_update on public.tipos_servico as restrictive for update to authenticated using ((select public.wf_admin_can('tipos_servico'))) with check ((select public.wf_admin_can('tipos_servico')));
create policy wf_rbac_delete on public.tipos_servico as restrictive for delete to authenticated using ((select public.wf_admin_can('tipos_servico')));

-- trucker_destinations
drop policy if exists wf_rbac_insert on public.trucker_destinations;
drop policy if exists wf_rbac_update on public.trucker_destinations;
drop policy if exists wf_rbac_delete on public.trucker_destinations;
create policy wf_rbac_insert on public.trucker_destinations as restrictive for insert to authenticated with check ((select public.wf_admin_can('destinos')));
create policy wf_rbac_update on public.trucker_destinations as restrictive for update to authenticated using ((select public.wf_admin_can('destinos'))) with check ((select public.wf_admin_can('destinos')));
create policy wf_rbac_delete on public.trucker_destinations as restrictive for delete to authenticated using ((select public.wf_admin_can('destinos')));

-- rdo_apontador_engenheiro_map
drop policy if exists wf_rbac_insert on public.rdo_apontador_engenheiro_map;
drop policy if exists wf_rbac_update on public.rdo_apontador_engenheiro_map;
drop policy if exists wf_rbac_delete on public.rdo_apontador_engenheiro_map;
create policy wf_rbac_insert on public.rdo_apontador_engenheiro_map as restrictive for insert to authenticated with check ((select public.wf_admin_can('rdo')) or (select public.wf_admin_can('engenheiros_ogs')));
create policy wf_rbac_update on public.rdo_apontador_engenheiro_map as restrictive for update to authenticated using ((select public.wf_admin_can('rdo')) or (select public.wf_admin_can('engenheiros_ogs'))) with check ((select public.wf_admin_can('rdo')) or (select public.wf_admin_can('engenheiros_ogs')));
create policy wf_rbac_delete on public.rdo_apontador_engenheiro_map as restrictive for delete to authenticated using ((select public.wf_admin_can('rdo')) or (select public.wf_admin_can('engenheiros_ogs')));
