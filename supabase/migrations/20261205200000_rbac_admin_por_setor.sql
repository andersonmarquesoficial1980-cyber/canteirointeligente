-- RBAC por setor: "admin" no banco deixa de ser "qualquer função de admin".
-- Cada tabela passa a exigir admin total OU a função/seção do seu setor. Login e telas não mudam.

-- Admin total: dono (e-mails do proprietário), perfil admin/superadmin, user_roles admin ou função Super_Admin ativa.
create or replace function public.wf_is_full_admin_user(_uid uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select _uid is not null and (
    exists (select 1 from auth.users u where u.id = _uid and lower(coalesce(u.email,'')) in
            ('anderson@fremix.workflux.app','andersonmarquesoficial1980@gmail.com','anderson@fremix.com.br'))
    or exists (select 1 from public.profiles p where p.user_id = _uid and lower(coalesce(p.role,'')) in ('admin','superadmin'))
    or exists (select 1 from public.user_roles ur where ur.user_id = _uid and ur.role = 'admin')
    or exists (select 1 from public.user_admin_roles uar join public.admin_roles ar on ar.id = uar.role_id
               where coalesce(uar.is_active,true) and (uar.user_id = _uid or uar.employee_id = _uid) and ar.name = 'Super_Admin')
  );
$$;
-- Admin de um setor/seção: admin total, função do setor, ou permissão da seção (por função ou individual).
create or replace function public.wf_admin_can_user(_uid uuid, _key text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select public.wf_is_full_admin_user(_uid)
    or exists (select 1 from public.user_admin_roles uar join public.admin_roles ar on ar.id = uar.role_id
               where coalesce(uar.is_active,true) and (uar.user_id = _uid or uar.employee_id = _uid)
                 and ( (_key = 'equipamentos' and ar.name = 'Equipment_Admin')
                    or (_key = 'rdo'          and ar.name = 'RDO_Admin')
                    or (_key = 'rh'           and ar.name = 'HR_Admin')
                    or (_key = 'abastecimento' and ar.name = 'Fuel_Admin')
                    or (_key = 'manutencao'   and ar.name = 'Maintenance_Admin')
                    or (_key = 'desbloquear'  and ar.name = 'Unlock_Admin')
                    or exists (select 1 from public.admin_permissions ap where ap.role_id = ar.id
                               and ap.resource = 'admin_section.' || _key and ap.action in ('manage','create','edit','delete','approve'))))
    or exists (select 1 from public.user_admin_permissions x where x.user_id = _uid
               and x.resource = 'admin_section.' || _key and x.action in ('manage','create','edit','delete','approve'));
$$;
create or replace function public.wf_is_full_admin() returns boolean
language sql stable security definer set search_path to 'public' as $$ select public.wf_is_full_admin_user(auth.uid()); $$;
create or replace function public.wf_admin_can(_key text) returns boolean
language sql stable security definer set search_path to 'public' as $$ select public.wf_admin_can_user(auth.uid(), _key); $$;
revoke all on function public.wf_is_full_admin_user(uuid), public.wf_admin_can_user(uuid,text), public.wf_is_full_admin(), public.wf_admin_can(text) from public, anon;
grant execute on function public.wf_is_full_admin(), public.wf_admin_can(text) to authenticated;

-- Funções que usavam "qualquer admin":
create or replace function public.anular_preop_checklist(p_id uuid, p_motivo text) returns boolean
language plpgsql security definer set search_path to 'public' as $function$
DECLARE v_ok boolean;
BEGIN
  IF coalesce(btrim(p_motivo), '') = '' THEN RAISE EXCEPTION 'Informe o motivo da anulação'; END IF;
  UPDATE public.equipment_preop_checklists
     SET anulado_em = now(), anulado_por = auth.uid(), anulado_motivo = btrim(p_motivo)
   WHERE id = p_id AND anulado_em IS NULL
     AND (created_by = auth.uid() OR public.wf_admin_can('equipamentos'))
     AND company_id IN (SELECT company_id FROM public.profiles WHERE user_id = auth.uid());
  GET DIAGNOSTICS v_ok = ROW_COUNT;
  IF NOT v_ok THEN RETURN false; END IF;
  UPDATE public.equipment_diaries SET preop_checklist_id = NULL WHERE preop_checklist_id = p_id;
  RETURN true;
END $function$;
create or replace function public.equip_pode_gerir(p_company_id uuid) returns boolean
language sql stable security definer set search_path to '' as $function$
  SELECT auth.uid() IS NOT NULL AND p_company_id IS NOT NULL AND (
    public.wf_admin_can('equipamentos') OR public.wf_admin_can('manutencao')
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'superadmin')
    OR EXISTS (SELECT 1 FROM public.profiles p JOIN public.user_permissions up ON up.user_id = p.user_id
               WHERE p.user_id = auth.uid() AND p.company_id = p_company_id
                 AND (coalesce(up.modulo_manutencao, false) OR coalesce(up.modulo_engenharia, false) OR coalesce(up.modulo_gestao_frotas, false)))
  );
$function$;
create or replace function public.fn_can_bypass_diary_deadline(p_user_id uuid) returns boolean
language plpgsql security definer set search_path to 'public' as $function$
declare v_role text; v_perfil text;
begin
  if p_user_id is null then return true; end if;
  if public.wf_admin_can_user(p_user_id, 'equipamentos') or public.wf_admin_can_user(p_user_id, 'rdo') then return true; end if;
  select lower(coalesce(role, '')), lower(coalesce(perfil, '')) into v_role, v_perfil from public.profiles where user_id = p_user_id limit 1;
  return v_role in ('admin', 'superadmin') or v_perfil in ('admin', 'administrador', 'superadmin');
end;
$function$;

-- Políticas (mesmo texto, trocando has_role(...,'admin') pelo escopo do setor)
drop policy "delete_aero_staff" on public.aero_pav_gru_staff;
create policy "delete_aero_staff" on public.aero_pav_gru_staff as permissive for delete to authenticated using ((select public.wf_admin_can('rh')));
drop policy "insert_aero_staff" on public.aero_pav_gru_staff;
create policy "insert_aero_staff" on public.aero_pav_gru_staff as permissive for insert to authenticated with check ((select public.wf_admin_can('rh')));
drop policy "select_aero_staff" on public.aero_pav_gru_staff;
create policy "select_aero_staff" on public.aero_pav_gru_staff as permissive for select to authenticated using (((company_id = get_user_company_id()) OR (select public.wf_admin_can('rh'))));
drop policy "update_aero_staff" on public.aero_pav_gru_staff;
create policy "update_aero_staff" on public.aero_pav_gru_staff as permissive for update to authenticated using ((select public.wf_admin_can('rh')));
drop policy "be_delete" on public.bit_entries;
create policy "be_delete" on public.bit_entries as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_diaries ed
  WHERE ((ed.id = bit_entries.diary_id) AND ((ed.created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos')))))));
drop policy "insert_bit_entries" on public.bit_entries;
create policy "insert_bit_entries" on public.bit_entries as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM equipment_diaries
  WHERE ((equipment_diaries.id = bit_entries.diary_id) AND ((equipment_diaries.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR has_role(auth.uid(), 'apontador'::text) OR has_role(auth.uid(), 'gerente'::text))))));
drop policy "select_bit_entries" on public.bit_entries;
create policy "select_bit_entries" on public.bit_entries as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_diaries
  WHERE ((equipment_diaries.id = bit_entries.diary_id) AND ((equipment_diaries.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR has_role(auth.uid(), 'apontador'::text) OR has_role(auth.uid(), 'gerente'::text))))));
drop policy "insert_checklist_entries" on public.checklist_entries;
create policy "insert_checklist_entries" on public.checklist_entries as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM equipment_diaries ed
  WHERE ((ed.id = checklist_entries.diary_id) AND ((ed.created_by = auth.uid()) OR (ed.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')))))));
drop policy "select_checklist_entries" on public.checklist_entries;
create policy "select_checklist_entries" on public.checklist_entries as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_diaries ed
  WHERE ((ed.id = checklist_entries.diary_id) AND ((ed.created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR (EXISTS ( SELECT 1
           FROM user_permissions up
          WHERE ((up.user_id = auth.uid()) AND ((up.is_admin = true) OR (up.modulo_relatorios = true))))))))));
drop policy "checklist_items_standard_admin_write" on public.checklist_items_standard;
create policy "checklist_items_standard_admin_write" on public.checklist_items_standard as permissive for all to authenticated using ((select public.wf_admin_can('equipamentos'))) with check ((select public.wf_admin_can('equipamentos')));
drop policy "ci_centros_custo_admin_write" on public.ci_centros_custo;
create policy "ci_centros_custo_admin_write" on public.ci_centros_custo as permissive for all to authenticated using ((select public.wf_admin_can('centros_custo'))) with check ((select public.wf_admin_can('centros_custo')));
drop policy "select_own_company" on public.companies;
create policy "select_own_company" on public.companies as permissive for select to authenticated using (((id IN ( SELECT profiles.company_id
   FROM profiles
  WHERE (profiles.user_id = auth.uid()))) OR (select public.wf_is_full_admin())));
drop policy "delete_configuracoes_relatorio" on public.configuracoes_relatorio;
create policy "delete_configuracoes_relatorio" on public.configuracoes_relatorio as permissive for delete to authenticated using ((select public.wf_admin_can('emails')));
drop policy "insert_configuracoes_relatorio" on public.configuracoes_relatorio;
create policy "insert_configuracoes_relatorio" on public.configuracoes_relatorio as permissive for insert to authenticated with check ((select public.wf_admin_can('emails')));
drop policy "select_configuracoes_relatorio" on public.configuracoes_relatorio;
create policy "select_configuracoes_relatorio" on public.configuracoes_relatorio as permissive for select to authenticated using ((select public.wf_admin_can('emails')));
drop policy "update_configuracoes_relatorio" on public.configuracoes_relatorio;
create policy "update_configuracoes_relatorio" on public.configuracoes_relatorio as permissive for update to authenticated using ((select public.wf_admin_can('emails')));
drop policy "eng_ogs_admin" on public.engenheiro_ogs;
create policy "eng_ogs_admin" on public.engenheiro_ogs as permissive for all to authenticated using ((select public.wf_admin_can('engenheiros_ogs')));
drop policy "delete_equip_diaries" on public.equipment_diaries;
create policy "delete_equip_diaries" on public.equipment_diaries as permissive for delete to authenticated using ((select public.wf_admin_can('equipamentos')));
drop policy "insert_equip_diaries" on public.equipment_diaries;
create policy "insert_equip_diaries" on public.equipment_diaries as permissive for insert to authenticated with check (((company_id = get_user_company_id()) OR (select public.wf_admin_can('equipamentos'))));
drop policy "update_equip_diaries" on public.equipment_diaries;
create policy "update_equip_diaries" on public.equipment_diaries as permissive for update to authenticated using (((company_id = get_user_company_id()) OR (select public.wf_admin_can('equipamentos'))));
drop policy "delete_equipment_preop_checklist_entries" on public.equipment_preop_checklist_entries;
create policy "delete_equipment_preop_checklist_entries" on public.equipment_preop_checklist_entries as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_preop_checklists h
  WHERE ((h.id = equipment_preop_checklist_entries.preop_checklist_id) AND ((h.created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos')))))));
drop policy "insert_equipment_preop_checklist_entries" on public.equipment_preop_checklist_entries;
create policy "insert_equipment_preop_checklist_entries" on public.equipment_preop_checklist_entries as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM equipment_preop_checklists h
  WHERE ((h.id = equipment_preop_checklist_entries.preop_checklist_id) AND ((h.created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos')))))));
drop policy "update_equipment_preop_checklist_entries" on public.equipment_preop_checklist_entries;
create policy "update_equipment_preop_checklist_entries" on public.equipment_preop_checklist_entries as permissive for update to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_preop_checklists h
  WHERE ((h.id = equipment_preop_checklist_entries.preop_checklist_id) AND ((h.created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos'))))))) with check ((EXISTS ( SELECT 1
   FROM equipment_preop_checklists h
  WHERE ((h.id = equipment_preop_checklist_entries.preop_checklist_id) AND ((h.created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos')))))));
drop policy "insert_equipment_preop_checklists" on public.equipment_preop_checklists;
create policy "insert_equipment_preop_checklists" on public.equipment_preop_checklists as permissive for insert to authenticated with check (((created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos'))));
drop policy "update_equipment_preop_checklists" on public.equipment_preop_checklists;
create policy "update_equipment_preop_checklists" on public.equipment_preop_checklists as permissive for update to authenticated using (((created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos')))) with check (((created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos'))));
drop policy "epa_delete" on public.equipment_production_areas;
create policy "epa_delete" on public.equipment_production_areas as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_diaries ed
  WHERE ((ed.id = equipment_production_areas.diary_id) AND ((ed.created_by = auth.uid()) OR (select public.wf_admin_can('equipamentos')))))));
drop policy "insert_production_areas" on public.equipment_production_areas;
create policy "insert_production_areas" on public.equipment_production_areas as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM equipment_diaries
  WHERE ((equipment_diaries.id = equipment_production_areas.diary_id) AND ((equipment_diaries.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR has_role(auth.uid(), 'apontador'::text) OR has_role(auth.uid(), 'gerente'::text))))));
drop policy "select_production_areas" on public.equipment_production_areas;
create policy "select_production_areas" on public.equipment_production_areas as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_diaries
  WHERE ((equipment_diaries.id = equipment_production_areas.diary_id) AND ((equipment_diaries.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR has_role(auth.uid(), 'apontador'::text) OR has_role(auth.uid(), 'gerente'::text))))));
drop policy "delete_equipment_time_entries" on public.equipment_time_entries;
create policy "delete_equipment_time_entries" on public.equipment_time_entries as permissive for delete to public using ((EXISTS ( SELECT 1
   FROM equipment_diaries ed
  WHERE ((ed.id = equipment_time_entries.diary_id) AND ((ed.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR has_role(auth.uid(), 'gerente'::text) OR has_role(auth.uid(), 'apontador'::text))))));
drop policy "insert_equipment_time_entries" on public.equipment_time_entries;
create policy "insert_equipment_time_entries" on public.equipment_time_entries as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM equipment_diaries
  WHERE ((equipment_diaries.id = equipment_time_entries.diary_id) AND ((equipment_diaries.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR has_role(auth.uid(), 'apontador'::text) OR has_role(auth.uid(), 'gerente'::text))))));
drop policy "select_equipment_time_entries" on public.equipment_time_entries;
create policy "select_equipment_time_entries" on public.equipment_time_entries as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM equipment_diaries
  WHERE ((equipment_diaries.id = equipment_time_entries.diary_id) AND ((equipment_diaries.user_id = auth.uid()) OR (select public.wf_admin_can('equipamentos')) OR has_role(auth.uid(), 'apontador'::text) OR has_role(auth.uid(), 'gerente'::text))))));
drop policy "delete_face_registrations" on public.face_registrations;
create policy "delete_face_registrations" on public.face_registrations as permissive for delete to authenticated using ((select public.wf_is_full_admin()));
drop policy "delete_fornecedores" on public.fornecedores;
create policy "delete_fornecedores" on public.fornecedores as permissive for delete to authenticated using ((select public.wf_admin_can('fornecedores')));
drop policy "insert_fornecedores" on public.fornecedores;
create policy "insert_fornecedores" on public.fornecedores as permissive for insert to authenticated with check ((select public.wf_admin_can('fornecedores')));
drop policy "update_fornecedores" on public.fornecedores;
create policy "update_fornecedores" on public.fornecedores as permissive for update to authenticated using ((select public.wf_admin_can('fornecedores')));
drop policy "delete_frotas_terceiros" on public.frotas_terceiros;
create policy "delete_frotas_terceiros" on public.frotas_terceiros as permissive for delete to authenticated using ((select public.wf_is_full_admin()));
drop policy "insert_frotas_terceiros" on public.frotas_terceiros;
create policy "insert_frotas_terceiros" on public.frotas_terceiros as permissive for insert to authenticated with check ((select public.wf_is_full_admin()));
drop policy "update_frotas_terceiros" on public.frotas_terceiros;
create policy "update_frotas_terceiros" on public.frotas_terceiros as permissive for update to authenticated using ((select public.wf_is_full_admin()));
drop policy "delete_insumos_materiais" on public.insumos_materiais;
create policy "delete_insumos_materiais" on public.insumos_materiais as permissive for delete to authenticated using ((select public.wf_admin_can('materiais')));
drop policy "insert_insumos_materiais" on public.insumos_materiais;
create policy "insert_insumos_materiais" on public.insumos_materiais as permissive for insert to authenticated with check ((select public.wf_admin_can('materiais')));
drop policy "update_insumos_materiais" on public.insumos_materiais;
create policy "update_insumos_materiais" on public.insumos_materiais as permissive for update to authenticated using ((select public.wf_admin_can('materiais')));
drop policy "delete_materiais" on public.materiais;
create policy "delete_materiais" on public.materiais as permissive for delete to authenticated using ((select public.wf_admin_can('materiais')));
drop policy "insert_materiais" on public.materiais;
create policy "insert_materiais" on public.materiais as permissive for insert to authenticated with check ((select public.wf_admin_can('materiais')));
drop policy "update_materiais" on public.materiais;
create policy "update_materiais" on public.materiais as permissive for update to authenticated using ((select public.wf_admin_can('materiais')));
drop policy "delete_ponto_registros" on public.ponto_registros;
create policy "delete_ponto_registros" on public.ponto_registros as permissive for delete to authenticated using ((select public.wf_admin_can('rh')));
drop policy "insert_ponto_registros" on public.ponto_registros;
create policy "insert_ponto_registros" on public.ponto_registros as permissive for insert to authenticated with check (((company_id = get_user_company_id()) OR (select public.wf_admin_can('rh'))));
drop policy "select_ponto_registros" on public.ponto_registros;
create policy "select_ponto_registros" on public.ponto_registros as permissive for select to authenticated using (((company_id = get_user_company_id()) OR (select public.wf_admin_can('rh'))));
drop policy "update_ponto_registros" on public.ponto_registros;
create policy "update_ponto_registros" on public.ponto_registros as permissive for update to authenticated using ((select public.wf_admin_can('rh')));
drop policy "delete_rdo_banho_ligacao" on public.rdo_banho_ligacao;
create policy "delete_rdo_banho_ligacao" on public.rdo_banho_ligacao as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_banho_ligacao.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "insert_rdo_banho_ligacao" on public.rdo_banho_ligacao;
create policy "insert_rdo_banho_ligacao" on public.rdo_banho_ligacao as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_banho_ligacao.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "select_rdo_banho_ligacao" on public.rdo_banho_ligacao;
create policy "select_rdo_banho_ligacao" on public.rdo_banho_ligacao as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_banho_ligacao.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_banho_ligacao" on public.rdo_banho_ligacao;
create policy "update_rdo_banho_ligacao" on public.rdo_banho_ligacao as permissive for update to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_banho_ligacao.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "delete_rdo_diarios" on public.rdo_diarios;
create policy "delete_rdo_diarios" on public.rdo_diarios as permissive for delete to authenticated using (((auth.uid() = user_id) OR (select public.wf_admin_can('rdo'))));
drop policy "delete_rdo_efetivo" on public.rdo_efetivo;
create policy "delete_rdo_efetivo" on public.rdo_efetivo as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_efetivo.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "insert_rdo_efetivo" on public.rdo_efetivo;
create policy "insert_rdo_efetivo" on public.rdo_efetivo as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_efetivo.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_efetivo" on public.rdo_efetivo;
create policy "update_rdo_efetivo" on public.rdo_efetivo as permissive for update to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_efetivo.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "rdo_eng_delete" on public.rdo_engenheiro;
create policy "rdo_eng_delete" on public.rdo_engenheiro as permissive for delete to authenticated using (((engenheiro_id = auth.uid()) OR (select public.wf_admin_can('rdo'))));
drop policy "rdo_eng_update" on public.rdo_engenheiro;
create policy "rdo_eng_update" on public.rdo_engenheiro as permissive for update to authenticated using (((engenheiro_id = auth.uid()) OR (select public.wf_admin_can('rdo'))));
drop policy "delete_rdo_equipamentos" on public.rdo_equipamentos;
create policy "delete_rdo_equipamentos" on public.rdo_equipamentos as permissive for delete to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_equipamentos.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_equipamentos" on public.rdo_equipamentos;
create policy "update_rdo_equipamentos" on public.rdo_equipamentos as permissive for update to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_equipamentos.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "delete_rdo_mancha_areia" on public.rdo_mancha_areia;
create policy "delete_rdo_mancha_areia" on public.rdo_mancha_areia as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_mancha_areia.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "insert_rdo_mancha_areia" on public.rdo_mancha_areia;
create policy "insert_rdo_mancha_areia" on public.rdo_mancha_areia as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_mancha_areia.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "select_rdo_mancha_areia" on public.rdo_mancha_areia;
create policy "select_rdo_mancha_areia" on public.rdo_mancha_areia as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_mancha_areia.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_mancha_areia" on public.rdo_mancha_areia;
create policy "update_rdo_mancha_areia" on public.rdo_mancha_areia as permissive for update to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_mancha_areia.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "delete_rdo_nf_concreto" on public.rdo_nf_concreto;
create policy "delete_rdo_nf_concreto" on public.rdo_nf_concreto as permissive for delete to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_nf_concreto.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "select_rdo_nf_concreto" on public.rdo_nf_concreto;
create policy "select_rdo_nf_concreto" on public.rdo_nf_concreto as permissive for select to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_nf_concreto.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_nf_concreto" on public.rdo_nf_concreto;
create policy "update_rdo_nf_concreto" on public.rdo_nf_concreto as permissive for update to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_nf_concreto.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "delete_rdo_nf_massa" on public.rdo_nf_massa;
create policy "delete_rdo_nf_massa" on public.rdo_nf_massa as permissive for delete to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_nf_massa.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "select_rdo_nf_massa" on public.rdo_nf_massa;
create policy "select_rdo_nf_massa" on public.rdo_nf_massa as permissive for select to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_nf_massa.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_nf_massa" on public.rdo_nf_massa;
create policy "update_rdo_nf_massa" on public.rdo_nf_massa as permissive for update to public using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_nf_massa.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "delete_rdo_producao" on public.rdo_producao;
create policy "delete_rdo_producao" on public.rdo_producao as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_producao.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "insert_rdo_producao" on public.rdo_producao;
create policy "insert_rdo_producao" on public.rdo_producao as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_producao.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_producao" on public.rdo_producao;
create policy "update_rdo_producao" on public.rdo_producao as permissive for update to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_producao.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "delete_rdo_temperatura" on public.rdo_temperatura_espalhamento;
create policy "delete_rdo_temperatura" on public.rdo_temperatura_espalhamento as permissive for delete to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_temperatura_espalhamento.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "insert_rdo_temperatura" on public.rdo_temperatura_espalhamento;
create policy "insert_rdo_temperatura" on public.rdo_temperatura_espalhamento as permissive for insert to authenticated with check ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_temperatura_espalhamento.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "select_rdo_temperatura" on public.rdo_temperatura_espalhamento;
create policy "select_rdo_temperatura" on public.rdo_temperatura_espalhamento as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_temperatura_espalhamento.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "update_rdo_temperatura" on public.rdo_temperatura_espalhamento;
create policy "update_rdo_temperatura" on public.rdo_temperatura_espalhamento as permissive for update to authenticated using ((EXISTS ( SELECT 1
   FROM rdo_diarios
  WHERE ((rdo_diarios.id = rdo_temperatura_espalhamento.rdo_id) AND ((rdo_diarios.user_id = auth.uid()) OR (select public.wf_admin_can('rdo')))))));
drop policy "delete_tipos_servico" on public.tipos_servico;
create policy "delete_tipos_servico" on public.tipos_servico as permissive for delete to authenticated using ((select public.wf_admin_can('tipos_servico')));
drop policy "insert_tipos_servico" on public.tipos_servico;
create policy "insert_tipos_servico" on public.tipos_servico as permissive for insert to authenticated with check ((select public.wf_admin_can('tipos_servico')));
drop policy "update_tipos_servico" on public.tipos_servico;
create policy "update_tipos_servico" on public.tipos_servico as permissive for update to authenticated using ((select public.wf_admin_can('tipos_servico')));
drop policy "admin_delete_trucker_destinations" on public.trucker_destinations;
create policy "admin_delete_trucker_destinations" on public.trucker_destinations as permissive for delete to authenticated using ((select public.wf_admin_can('destinos')));
drop policy "admin_insert_trucker_destinations" on public.trucker_destinations;
create policy "admin_insert_trucker_destinations" on public.trucker_destinations as permissive for insert to authenticated with check ((select public.wf_admin_can('destinos')));
drop policy "admin_update_trucker_destinations" on public.trucker_destinations;
create policy "admin_update_trucker_destinations" on public.trucker_destinations as permissive for update to authenticated using ((select public.wf_admin_can('destinos')));
drop policy "trucker_freight_calc_insert_scope" on public.trucker_freight_calculations;
create policy "trucker_freight_calc_insert_scope" on public.trucker_freight_calculations as permissive for insert to authenticated with check (((user_id = auth.uid()) OR (select public.wf_is_full_admin()) OR (EXISTS ( SELECT 1
   FROM profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = 'superadmin'::text))))));
drop policy "trucker_freight_calc_select_scope" on public.trucker_freight_calculations;
create policy "trucker_freight_calc_select_scope" on public.trucker_freight_calculations as permissive for select to authenticated using (((user_id = auth.uid()) OR (select public.wf_is_full_admin()) OR (EXISTS ( SELECT 1
   FROM profiles sp
  WHERE ((sp.user_id = auth.uid()) AND (sp.role = 'superadmin'::text))))));
drop policy "user_admin_panel_access_insert_admin" on public.user_admin_panel_access;
create policy "user_admin_panel_access_insert_admin" on public.user_admin_panel_access as permissive for insert to public with check ((select public.wf_is_full_admin()));
drop policy "user_admin_panel_access_update_admin" on public.user_admin_panel_access;
create policy "user_admin_panel_access_update_admin" on public.user_admin_panel_access as permissive for update to public using ((select public.wf_is_full_admin())) with check ((select public.wf_is_full_admin()));
drop policy "admin_delete_user_roles" on public.user_roles;
create policy "admin_delete_user_roles" on public.user_roles as permissive for delete to authenticated using ((select public.wf_is_full_admin()));
drop policy "admin_insert_user_roles" on public.user_roles;
create policy "admin_insert_user_roles" on public.user_roles as permissive for insert to authenticated with check ((select public.wf_is_full_admin()));
drop policy "admin_update_user_roles" on public.user_roles;
create policy "admin_update_user_roles" on public.user_roles as permissive for update to authenticated using ((select public.wf_is_full_admin()));
drop policy "delete_usinas" on public.usinas;
create policy "delete_usinas" on public.usinas as permissive for delete to authenticated using ((select public.wf_admin_can('fornecedores')));
drop policy "insert_usinas" on public.usinas;
create policy "insert_usinas" on public.usinas as permissive for insert to authenticated with check ((select public.wf_admin_can('fornecedores')));
drop policy "update_usinas" on public.usinas;
create policy "update_usinas" on public.usinas as permissive for update to authenticated using ((select public.wf_admin_can('fornecedores')));
drop policy "delete_vt_func_cond" on public.vt_funcionario_conducoes;
create policy "delete_vt_func_cond" on public.vt_funcionario_conducoes as permissive for delete to authenticated using ((select public.wf_admin_can('rh')));
drop policy "insert_vt_func_cond" on public.vt_funcionario_conducoes;
create policy "insert_vt_func_cond" on public.vt_funcionario_conducoes as permissive for insert to authenticated with check (((company_id = get_user_company_id()) OR (select public.wf_admin_can('rh'))));
drop policy "select_vt_func_cond" on public.vt_funcionario_conducoes;
create policy "select_vt_func_cond" on public.vt_funcionario_conducoes as permissive for select to authenticated using (((company_id = get_user_company_id()) OR (select public.wf_admin_can('rh'))));
drop policy "update_vt_func_cond" on public.vt_funcionario_conducoes;
create policy "update_vt_func_cond" on public.vt_funcionario_conducoes as permissive for update to authenticated using ((select public.wf_admin_can('rh')));
drop policy "delete_vt_tarifas" on public.vt_tarifas;
create policy "delete_vt_tarifas" on public.vt_tarifas as permissive for delete to authenticated using ((select public.wf_admin_can('tarifas_vt')));
drop policy "insert_vt_tarifas" on public.vt_tarifas;
create policy "insert_vt_tarifas" on public.vt_tarifas as permissive for insert to authenticated with check ((select public.wf_admin_can('tarifas_vt')));
drop policy "select_vt_tarifas" on public.vt_tarifas;
create policy "select_vt_tarifas" on public.vt_tarifas as permissive for select to authenticated using (((company_id = get_user_company_id()) OR (select public.wf_admin_can('tarifas_vt'))));
drop policy "update_vt_tarifas" on public.vt_tarifas;
create policy "update_vt_tarifas" on public.vt_tarifas as permissive for update to authenticated using ((select public.wf_admin_can('tarifas_vt')));
