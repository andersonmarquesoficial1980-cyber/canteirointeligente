-- RBAC Lote 3 (lançamentos) — decisões do Anderson 05/12/2026:
-- RDO: só o autor (e admin de RDO); diário/checklist: quem lançou (e admin de equipamentos);
-- abastecimento: quem lançou + Camila corrige/exclui de qualquer um; fluxos (manutenção, carreteiros, SST, WhatsApp): autor + equipe do módulo.
-- Aprovação do encarregado/engenharia continua (feita por funções próprias). Prazo 48h e desbloqueio inalterados.
-- Só travas RESTRICTIVE; nada é apagado. Reversão: supabase/rollbacks/20261206000000_*
create or replace function public.wf_rdo_pode(_rdo uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.rdo_diarios r where r.id = _rdo
                 and (r.user_id = auth.uid() or public.wf_admin_can('rdo')));
$$;
create or replace function public.wf_diario_pode(_d uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select _d is null and public.wf_admin_can('equipamentos')
      or exists (select 1 from public.equipment_diaries d where d.id = _d
                 and (d.user_id = auth.uid() or d.created_by = auth.uid() or public.wf_admin_can('equipamentos')));
$$;
create or replace function public.wf_preop_pode(_p uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.equipment_preop_checklists c where c.id = _p
                 and (c.created_by = auth.uid() or public.wf_admin_can('equipamentos')));
$$;
revoke all on function public.wf_rdo_pode(uuid), public.wf_diario_pode(uuid), public.wf_preop_pode(uuid) from public, anon;
grant execute on function public.wf_rdo_pode(uuid), public.wf_diario_pode(uuid), public.wf_preop_pode(uuid) to authenticated;

-- Camila: corrige/exclui abastecimento lançado por qualquer pessoa (permissão individual, não é admin)
insert into public.user_admin_permissions(company_id, user_id, resource, action)
select p.company_id, p.user_id, 'admin_section.abastecimento_lancamentos', a
from public.profiles p, unnest(array['edit','delete']) a
where p.user_id = 'e83d513f-c38b-4efa-9ac9-8af8f3985f90'
  and not exists (select 1 from public.user_admin_permissions x where x.user_id = p.user_id
                  and x.resource = 'admin_section.abastecimento_lancamentos' and x.action = a);


-- rdo_diarios
drop policy if exists wf_rbac_insert on public.rdo_diarios;
drop policy if exists wf_rbac_update on public.rdo_diarios;
drop policy if exists wf_rbac_delete on public.rdo_diarios;
create policy wf_rbac_update on public.rdo_diarios as restrictive for update to authenticated using (user_id = auth.uid() or (select public.wf_admin_can('rdo'))) with check (user_id = auth.uid() or (select public.wf_admin_can('rdo')));
create policy wf_rbac_delete on public.rdo_diarios as restrictive for delete to authenticated using (user_id = auth.uid() or (select public.wf_admin_can('rdo')));

-- rdo_efetivo
drop policy if exists wf_rbac_insert on public.rdo_efetivo;
drop policy if exists wf_rbac_update on public.rdo_efetivo;
drop policy if exists wf_rbac_delete on public.rdo_efetivo;
create policy wf_rbac_update on public.rdo_efetivo as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_efetivo as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_efetivo as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_efetivo_terceiros
drop policy if exists wf_rbac_insert on public.rdo_efetivo_terceiros;
drop policy if exists wf_rbac_update on public.rdo_efetivo_terceiros;
drop policy if exists wf_rbac_delete on public.rdo_efetivo_terceiros;
create policy wf_rbac_update on public.rdo_efetivo_terceiros as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_efetivo_terceiros as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_efetivo_terceiros as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_equipamentos
drop policy if exists wf_rbac_insert on public.rdo_equipamentos;
drop policy if exists wf_rbac_update on public.rdo_equipamentos;
drop policy if exists wf_rbac_delete on public.rdo_equipamentos;
create policy wf_rbac_update on public.rdo_equipamentos as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_equipamentos as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_equipamentos as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_informacoes_dmt
drop policy if exists wf_rbac_insert on public.rdo_informacoes_dmt;
drop policy if exists wf_rbac_update on public.rdo_informacoes_dmt;
drop policy if exists wf_rbac_delete on public.rdo_informacoes_dmt;
create policy wf_rbac_update on public.rdo_informacoes_dmt as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_informacoes_dmt as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_informacoes_dmt as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_nf_concreto
drop policy if exists wf_rbac_insert on public.rdo_nf_concreto;
drop policy if exists wf_rbac_update on public.rdo_nf_concreto;
drop policy if exists wf_rbac_delete on public.rdo_nf_concreto;
create policy wf_rbac_update on public.rdo_nf_concreto as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_nf_concreto as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_nf_concreto as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_nf_massa
drop policy if exists wf_rbac_insert on public.rdo_nf_massa;
drop policy if exists wf_rbac_update on public.rdo_nf_massa;
drop policy if exists wf_rbac_delete on public.rdo_nf_massa;
create policy wf_rbac_update on public.rdo_nf_massa as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_nf_massa as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_nf_massa as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_producao
drop policy if exists wf_rbac_insert on public.rdo_producao;
drop policy if exists wf_rbac_update on public.rdo_producao;
drop policy if exists wf_rbac_delete on public.rdo_producao;
create policy wf_rbac_update on public.rdo_producao as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_producao as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_producao as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_sinalizacao_horizontal
drop policy if exists wf_rbac_insert on public.rdo_sinalizacao_horizontal;
drop policy if exists wf_rbac_update on public.rdo_sinalizacao_horizontal;
drop policy if exists wf_rbac_delete on public.rdo_sinalizacao_horizontal;
create policy wf_rbac_update on public.rdo_sinalizacao_horizontal as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_sinalizacao_horizontal as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_sinalizacao_horizontal as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_banho_ligacao
drop policy if exists wf_rbac_insert on public.rdo_banho_ligacao;
drop policy if exists wf_rbac_update on public.rdo_banho_ligacao;
drop policy if exists wf_rbac_delete on public.rdo_banho_ligacao;
create policy wf_rbac_update on public.rdo_banho_ligacao as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_banho_ligacao as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_banho_ligacao as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_mancha_areia
drop policy if exists wf_rbac_insert on public.rdo_mancha_areia;
drop policy if exists wf_rbac_update on public.rdo_mancha_areia;
drop policy if exists wf_rbac_delete on public.rdo_mancha_areia;
create policy wf_rbac_update on public.rdo_mancha_areia as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_mancha_areia as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_mancha_areia as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_temperatura_espalhamento
drop policy if exists wf_rbac_insert on public.rdo_temperatura_espalhamento;
drop policy if exists wf_rbac_update on public.rdo_temperatura_espalhamento;
drop policy if exists wf_rbac_delete on public.rdo_temperatura_espalhamento;
create policy wf_rbac_update on public.rdo_temperatura_espalhamento as restrictive for update to authenticated using (public.wf_rdo_pode(rdo_id)) with check (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_delete on public.rdo_temperatura_espalhamento as restrictive for delete to authenticated using (public.wf_rdo_pode(rdo_id));
create policy wf_rbac_insert on public.rdo_temperatura_espalhamento as restrictive for insert to authenticated with check (public.wf_rdo_pode(rdo_id));

-- rdo_engenheiro
drop policy if exists wf_rbac_insert on public.rdo_engenheiro;
drop policy if exists wf_rbac_update on public.rdo_engenheiro;
drop policy if exists wf_rbac_delete on public.rdo_engenheiro;
create policy wf_rbac_update on public.rdo_engenheiro as restrictive for update to authenticated using (engenheiro_id = auth.uid() or (select public.wf_admin_can('rdo'))) with check (engenheiro_id = auth.uid() or (select public.wf_admin_can('rdo')));
create policy wf_rbac_delete on public.rdo_engenheiro as restrictive for delete to authenticated using (engenheiro_id = auth.uid() or (select public.wf_admin_can('rdo')));

-- rdo_ensaios_cp
drop policy if exists wf_rbac_insert on public.rdo_ensaios_cp;
drop policy if exists wf_rbac_update on public.rdo_ensaios_cp;
drop policy if exists wf_rbac_delete on public.rdo_ensaios_cp;
create policy wf_rbac_update on public.rdo_ensaios_cp as restrictive for update to authenticated using (engenheiro_id = auth.uid() or (select public.wf_admin_can('rdo'))) with check (engenheiro_id = auth.uid() or (select public.wf_admin_can('rdo')));
create policy wf_rbac_delete on public.rdo_ensaios_cp as restrictive for delete to authenticated using (engenheiro_id = auth.uid() or (select public.wf_admin_can('rdo')));

-- equipment_diaries
drop policy if exists wf_rbac_insert on public.equipment_diaries;
drop policy if exists wf_rbac_update on public.equipment_diaries;
drop policy if exists wf_rbac_delete on public.equipment_diaries;
create policy wf_rbac_update on public.equipment_diaries as restrictive for update to authenticated using (user_id = auth.uid() or created_by = auth.uid() or (select public.wf_admin_can('equipamentos'))) with check (user_id = auth.uid() or created_by = auth.uid() or (select public.wf_admin_can('equipamentos')));
create policy wf_rbac_delete on public.equipment_diaries as restrictive for delete to authenticated using (user_id = auth.uid() or created_by = auth.uid() or (select public.wf_admin_can('equipamentos')));

-- bit_entries
drop policy if exists wf_rbac_insert on public.bit_entries;
drop policy if exists wf_rbac_update on public.bit_entries;
drop policy if exists wf_rbac_delete on public.bit_entries;
create policy wf_rbac_update on public.bit_entries as restrictive for update to authenticated using (public.wf_diario_pode(diary_id)) with check (public.wf_diario_pode(diary_id));
create policy wf_rbac_delete on public.bit_entries as restrictive for delete to authenticated using (public.wf_diario_pode(diary_id));
create policy wf_rbac_insert on public.bit_entries as restrictive for insert to authenticated with check (public.wf_diario_pode(diary_id));

-- checklist_entries
drop policy if exists wf_rbac_insert on public.checklist_entries;
drop policy if exists wf_rbac_update on public.checklist_entries;
drop policy if exists wf_rbac_delete on public.checklist_entries;
create policy wf_rbac_update on public.checklist_entries as restrictive for update to authenticated using (public.wf_diario_pode(diary_id)) with check (public.wf_diario_pode(diary_id));
create policy wf_rbac_delete on public.checklist_entries as restrictive for delete to authenticated using (public.wf_diario_pode(diary_id));
create policy wf_rbac_insert on public.checklist_entries as restrictive for insert to authenticated with check (public.wf_diario_pode(diary_id));

-- equipment_time_entries
drop policy if exists wf_rbac_insert on public.equipment_time_entries;
drop policy if exists wf_rbac_update on public.equipment_time_entries;
drop policy if exists wf_rbac_delete on public.equipment_time_entries;
create policy wf_rbac_update on public.equipment_time_entries as restrictive for update to authenticated using (public.wf_diario_pode(diary_id)) with check (public.wf_diario_pode(diary_id));
create policy wf_rbac_delete on public.equipment_time_entries as restrictive for delete to authenticated using (public.wf_diario_pode(diary_id));
create policy wf_rbac_insert on public.equipment_time_entries as restrictive for insert to authenticated with check (public.wf_diario_pode(diary_id));

-- equipment_production_areas
drop policy if exists wf_rbac_insert on public.equipment_production_areas;
drop policy if exists wf_rbac_update on public.equipment_production_areas;
drop policy if exists wf_rbac_delete on public.equipment_production_areas;
create policy wf_rbac_update on public.equipment_production_areas as restrictive for update to authenticated using (public.wf_diario_pode(diary_id)) with check (public.wf_diario_pode(diary_id));
create policy wf_rbac_delete on public.equipment_production_areas as restrictive for delete to authenticated using (public.wf_diario_pode(diary_id));
create policy wf_rbac_insert on public.equipment_production_areas as restrictive for insert to authenticated with check (public.wf_diario_pode(diary_id));

-- kma_operations
drop policy if exists wf_rbac_insert on public.kma_operations;
drop policy if exists wf_rbac_update on public.kma_operations;
drop policy if exists wf_rbac_delete on public.kma_operations;
create policy wf_rbac_update on public.kma_operations as restrictive for update to authenticated using (public.wf_diario_pode(diary_id)) with check (public.wf_diario_pode(diary_id));
create policy wf_rbac_delete on public.kma_operations as restrictive for delete to authenticated using (public.wf_diario_pode(diary_id));
create policy wf_rbac_insert on public.kma_operations as restrictive for insert to authenticated with check (public.wf_diario_pode(diary_id));

-- kma_calibration_entries
drop policy if exists wf_rbac_insert on public.kma_calibration_entries;
drop policy if exists wf_rbac_update on public.kma_calibration_entries;
drop policy if exists wf_rbac_delete on public.kma_calibration_entries;
create policy wf_rbac_update on public.kma_calibration_entries as restrictive for update to authenticated using (public.wf_diario_pode(equipment_diary_id)) with check (public.wf_diario_pode(equipment_diary_id));
create policy wf_rbac_delete on public.kma_calibration_entries as restrictive for delete to authenticated using (public.wf_diario_pode(equipment_diary_id));
create policy wf_rbac_insert on public.kma_calibration_entries as restrictive for insert to authenticated with check (public.wf_diario_pode(equipment_diary_id));

-- equipamento_transportes
drop policy if exists wf_rbac_insert on public.equipamento_transportes;
drop policy if exists wf_rbac_update on public.equipamento_transportes;
drop policy if exists wf_rbac_delete on public.equipamento_transportes;
create policy wf_rbac_update on public.equipamento_transportes as restrictive for update to authenticated using (created_by = auth.uid() or public.wf_diario_pode(diary_id)) with check (created_by = auth.uid() or public.wf_diario_pode(diary_id));
create policy wf_rbac_delete on public.equipamento_transportes as restrictive for delete to authenticated using (created_by = auth.uid() or public.wf_diario_pode(diary_id));

-- equipment_preop_checklists
drop policy if exists wf_rbac_insert on public.equipment_preop_checklists;
drop policy if exists wf_rbac_update on public.equipment_preop_checklists;
drop policy if exists wf_rbac_delete on public.equipment_preop_checklists;
create policy wf_rbac_update on public.equipment_preop_checklists as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('equipamentos'))) with check (created_by = auth.uid() or (select public.wf_admin_can('equipamentos')));
create policy wf_rbac_delete on public.equipment_preop_checklists as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('equipamentos')));

-- equipment_preop_checklist_entries
drop policy if exists wf_rbac_insert on public.equipment_preop_checklist_entries;
drop policy if exists wf_rbac_update on public.equipment_preop_checklist_entries;
drop policy if exists wf_rbac_delete on public.equipment_preop_checklist_entries;
create policy wf_rbac_update on public.equipment_preop_checklist_entries as restrictive for update to authenticated using (public.wf_preop_pode(preop_checklist_id)) with check (public.wf_preop_pode(preop_checklist_id));
create policy wf_rbac_delete on public.equipment_preop_checklist_entries as restrictive for delete to authenticated using (public.wf_preop_pode(preop_checklist_id));
create policy wf_rbac_insert on public.equipment_preop_checklist_entries as restrictive for insert to authenticated with check (public.wf_preop_pode(preop_checklist_id));

-- equipment_attachments
drop policy if exists wf_rbac_insert on public.equipment_attachments;
drop policy if exists wf_rbac_update on public.equipment_attachments;
drop policy if exists wf_rbac_delete on public.equipment_attachments;
create policy wf_rbac_update on public.equipment_attachments as restrictive for update to authenticated using ((select public.wf_has_modulo('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')) or (select public.wf_admin_can('equipamentos'))) with check ((select public.wf_has_modulo('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')) or (select public.wf_admin_can('equipamentos')));
create policy wf_rbac_delete on public.equipment_attachments as restrictive for delete to authenticated using ((select public.wf_has_modulo('equipamentos')) or (select public.wf_has_modulo('gestao_frotas')) or (select public.wf_admin_can('equipamentos')));

-- equipment_diaries_cleanup_backup
drop policy if exists wf_rbac_insert on public.equipment_diaries_cleanup_backup;
drop policy if exists wf_rbac_update on public.equipment_diaries_cleanup_backup;
drop policy if exists wf_rbac_delete on public.equipment_diaries_cleanup_backup;
create policy wf_rbac_update on public.equipment_diaries_cleanup_backup as restrictive for update to authenticated using ((select public.wf_is_full_admin())) with check ((select public.wf_is_full_admin()));
create policy wf_rbac_delete on public.equipment_diaries_cleanup_backup as restrictive for delete to authenticated using ((select public.wf_is_full_admin()));
create policy wf_rbac_insert on public.equipment_diaries_cleanup_backup as restrictive for insert to authenticated with check ((select public.wf_is_full_admin()));

-- abastecimentos
drop policy if exists wf_rbac_insert on public.abastecimentos;
drop policy if exists wf_rbac_update on public.abastecimentos;
drop policy if exists wf_rbac_delete on public.abastecimentos;
create policy wf_rbac_update on public.abastecimentos as restrictive for update to authenticated using (created_by = auth.uid() or (diary_id is not null and public.wf_diario_pode(diary_id)) or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento'))) with check (created_by = auth.uid() or (diary_id is not null and public.wf_diario_pode(diary_id)) or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));
create policy wf_rbac_delete on public.abastecimentos as restrictive for delete to authenticated using (created_by = auth.uid() or (diary_id is not null and public.wf_diario_pode(diary_id)) or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));

-- comboio_reposicoes
drop policy if exists wf_rbac_insert on public.comboio_reposicoes;
drop policy if exists wf_rbac_update on public.comboio_reposicoes;
drop policy if exists wf_rbac_delete on public.comboio_reposicoes;
create policy wf_rbac_update on public.comboio_reposicoes as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento'))) with check (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));
create policy wf_rbac_delete on public.comboio_reposicoes as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));

-- abastecimento_tanque_entradas
drop policy if exists wf_rbac_insert on public.abastecimento_tanque_entradas;
drop policy if exists wf_rbac_update on public.abastecimento_tanque_entradas;
drop policy if exists wf_rbac_delete on public.abastecimento_tanque_entradas;
create policy wf_rbac_update on public.abastecimento_tanque_entradas as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento'))) with check (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));
create policy wf_rbac_delete on public.abastecimento_tanque_entradas as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));

-- abastecimento_tanque_afericoes
drop policy if exists wf_rbac_insert on public.abastecimento_tanque_afericoes;
drop policy if exists wf_rbac_update on public.abastecimento_tanque_afericoes;
drop policy if exists wf_rbac_delete on public.abastecimento_tanque_afericoes;
create policy wf_rbac_update on public.abastecimento_tanque_afericoes as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento'))) with check (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));
create policy wf_rbac_delete on public.abastecimento_tanque_afericoes as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));

-- abastecimento_comboio_afericoes
drop policy if exists wf_rbac_insert on public.abastecimento_comboio_afericoes;
drop policy if exists wf_rbac_update on public.abastecimento_comboio_afericoes;
drop policy if exists wf_rbac_delete on public.abastecimento_comboio_afericoes;
create policy wf_rbac_update on public.abastecimento_comboio_afericoes as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento'))) with check (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));
create policy wf_rbac_delete on public.abastecimento_comboio_afericoes as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));

-- comboio_saldo
drop policy if exists wf_rbac_insert on public.comboio_saldo;
drop policy if exists wf_rbac_update on public.comboio_saldo;
drop policy if exists wf_rbac_delete on public.comboio_saldo;
create policy wf_rbac_update on public.comboio_saldo as restrictive for update to authenticated using ((select public.wf_has_modulo('abastecimento')) or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento'))) with check ((select public.wf_has_modulo('abastecimento')) or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));
create policy wf_rbac_delete on public.comboio_saldo as restrictive for delete to authenticated using ((select public.wf_has_modulo('abastecimento')) or (select public.wf_admin_can('abastecimento_lancamentos')) or (select public.wf_admin_can('abastecimento')));

-- demandas
drop policy if exists wf_rbac_insert on public.demandas;
drop policy if exists wf_rbac_update on public.demandas;
drop policy if exists wf_rbac_delete on public.demandas;
create policy wf_rbac_update on public.demandas as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')));
create policy wf_rbac_delete on public.demandas as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')));

-- manutencao_os
drop policy if exists wf_rbac_insert on public.manutencao_os;
drop policy if exists wf_rbac_update on public.manutencao_os;
drop policy if exists wf_rbac_delete on public.manutencao_os;
create policy wf_rbac_update on public.manutencao_os as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')));
create policy wf_rbac_delete on public.manutencao_os as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')));

-- equipamentos_ocorrencias
drop policy if exists wf_rbac_insert on public.equipamentos_ocorrencias;
drop policy if exists wf_rbac_update on public.equipamentos_ocorrencias;
drop policy if exists wf_rbac_delete on public.equipamentos_ocorrencias;
create policy wf_rbac_update on public.equipamentos_ocorrencias as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')));
create policy wf_rbac_delete on public.equipamentos_ocorrencias as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')));

-- ci_programacoes
drop policy if exists wf_rbac_insert on public.ci_programacoes;
drop policy if exists wf_rbac_update on public.ci_programacoes;
drop policy if exists wf_rbac_delete on public.ci_programacoes;
create policy wf_rbac_update on public.ci_programacoes as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')) or (select public.wf_has_modulo('programador'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')) or (select public.wf_has_modulo('programador')));
create policy wf_rbac_delete on public.ci_programacoes as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('manutencao')) or (select public.wf_has_modulo('programador')));

-- trucker_trips
drop policy if exists wf_rbac_insert on public.trucker_trips;
drop policy if exists wf_rbac_update on public.trucker_trips;
drop policy if exists wf_rbac_delete on public.trucker_trips;
create policy wf_rbac_update on public.trucker_trips as restrictive for update to authenticated using (departure_user_id = auth.uid() or arrival_user_id = auth.uid() or (select public.wf_has_modulo('carreteiros'))) with check (departure_user_id = auth.uid() or arrival_user_id = auth.uid() or (select public.wf_has_modulo('carreteiros')));
create policy wf_rbac_delete on public.trucker_trips as restrictive for delete to authenticated using (departure_user_id = auth.uid() or arrival_user_id = auth.uid() or (select public.wf_has_modulo('carreteiros')));

-- sst_inspections
drop policy if exists wf_rbac_insert on public.sst_inspections;
drop policy if exists wf_rbac_update on public.sst_inspections;
drop policy if exists wf_rbac_delete on public.sst_inspections;
create policy wf_rbac_update on public.sst_inspections as restrictive for update to authenticated using (criado_por = auth.uid()::text or (select public.wf_has_modulo('sst'))) with check (criado_por = auth.uid()::text or (select public.wf_has_modulo('sst')));
create policy wf_rbac_delete on public.sst_inspections as restrictive for delete to authenticated using (criado_por = auth.uid()::text or (select public.wf_has_modulo('sst')));

-- sst_funcionarios_integracao
drop policy if exists wf_rbac_insert on public.sst_funcionarios_integracao;
drop policy if exists wf_rbac_update on public.sst_funcionarios_integracao;
drop policy if exists wf_rbac_delete on public.sst_funcionarios_integracao;
create policy wf_rbac_update on public.sst_funcionarios_integracao as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('sst')));
create policy wf_rbac_delete on public.sst_funcionarios_integracao as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')));

-- sst_obras_integracao
drop policy if exists wf_rbac_insert on public.sst_obras_integracao;
drop policy if exists wf_rbac_update on public.sst_obras_integracao;
drop policy if exists wf_rbac_delete on public.sst_obras_integracao;
create policy wf_rbac_update on public.sst_obras_integracao as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('sst')));
create policy wf_rbac_delete on public.sst_obras_integracao as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')));

-- ci_integracoes
drop policy if exists wf_rbac_insert on public.ci_integracoes;
drop policy if exists wf_rbac_update on public.ci_integracoes;
drop policy if exists wf_rbac_delete on public.ci_integracoes;
create policy wf_rbac_update on public.ci_integracoes as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));
create policy wf_rbac_delete on public.ci_integracoes as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));

-- ci_documentos
drop policy if exists wf_rbac_insert on public.ci_documentos;
drop policy if exists wf_rbac_update on public.ci_documentos;
drop policy if exists wf_rbac_delete on public.ci_documentos;
create policy wf_rbac_update on public.ci_documentos as restrictive for update to authenticated using ((select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos'))) with check ((select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));
create policy wf_rbac_delete on public.ci_documentos as restrictive for delete to authenticated using ((select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));

-- ci_mov_equipamentos
drop policy if exists wf_rbac_insert on public.ci_mov_equipamentos;
drop policy if exists wf_rbac_update on public.ci_mov_equipamentos;
drop policy if exists wf_rbac_delete on public.ci_mov_equipamentos;
create policy wf_rbac_update on public.ci_mov_equipamentos as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));
create policy wf_rbac_delete on public.ci_mov_equipamentos as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));

-- ci_mov_funcionarios
drop policy if exists wf_rbac_insert on public.ci_mov_funcionarios;
drop policy if exists wf_rbac_update on public.ci_mov_funcionarios;
drop policy if exists wf_rbac_delete on public.ci_mov_funcionarios;
create policy wf_rbac_update on public.ci_mov_funcionarios as restrictive for update to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos'))) with check (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));
create policy wf_rbac_delete on public.ci_mov_funcionarios as restrictive for delete to authenticated using (created_by = auth.uid() or (select public.wf_has_modulo('sst')) or (select public.wf_has_modulo('documentos')));

-- wha_conversations
drop policy if exists wf_rbac_insert on public.wha_conversations;
drop policy if exists wf_rbac_update on public.wha_conversations;
drop policy if exists wf_rbac_delete on public.wha_conversations;
create policy wf_rbac_update on public.wha_conversations as restrictive for update to authenticated using ((select public.wf_has_modulo('gestao_pessoas'))) with check ((select public.wf_has_modulo('gestao_pessoas')));
create policy wf_rbac_delete on public.wha_conversations as restrictive for delete to authenticated using ((select public.wf_has_modulo('gestao_pessoas')));

-- wha_messages
drop policy if exists wf_rbac_insert on public.wha_messages;
drop policy if exists wf_rbac_update on public.wha_messages;
drop policy if exists wf_rbac_delete on public.wha_messages;
create policy wf_rbac_update on public.wha_messages as restrictive for update to authenticated using ((select public.wf_has_modulo('gestao_pessoas'))) with check ((select public.wf_has_modulo('gestao_pessoas')));
create policy wf_rbac_delete on public.wha_messages as restrictive for delete to authenticated using ((select public.wf_has_modulo('gestao_pessoas')));
