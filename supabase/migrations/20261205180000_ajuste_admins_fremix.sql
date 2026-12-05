-- Ajuste de admins Fremix (decisão do Anderson em 05/12/2026)
-- Gabrielli: igual ao Adenilton (só RDO_Admin, mesmas seções/módulos), deixa de ser Administrador.
-- Gustavo: admin só de diários de equipamento + checklists (+ desbloqueio de diários e RDO); perde RDO_Admin.
-- Leticia e Adenilton: sem mudança. Adilson, Camila, Mariana: deixam de ser admin.
-- Não destrutivo: snapshot completo em bkp_20261205_permissoes_admin antes de qualquer alteração.

create table if not exists public.bkp_20261205_permissoes_admin (tabela text, linha jsonb, salvo_em timestamptz default now());
revoke all on public.bkp_20261205_permissoes_admin from anon, authenticated;

with alvo(uid) as (values
  ('01e48480-d95b-47b8-a7b1-e77af33d39e7'::uuid), -- Gabrielli
  ('30e43d50-b19e-4716-8854-6f0e50747ac4'),       -- Gustavo
  ('53906cb0-9248-4ddc-a10b-01f41f25390a'),       -- Adilson
  ('e83d513f-c38b-4efa-9ac9-8af8f3985f90'),       -- Camila
  ('309849f0-0f4a-4a15-84f6-c343dc5cee9a'))       -- Mariana
insert into public.bkp_20261205_permissoes_admin(tabela, linha)
select 'profiles', to_jsonb(x) from public.profiles x join alvo on alvo.uid = x.user_id
union all select 'user_roles', to_jsonb(x) from public.user_roles x join alvo on alvo.uid = x.user_id
union all select 'user_permissions', to_jsonb(x) from public.user_permissions x join alvo on alvo.uid = x.user_id
union all select 'user_admin_roles', to_jsonb(x) from public.user_admin_roles x join alvo on alvo.uid = coalesce(x.user_id, x.employee_id)
union all select 'user_admin_permissions', to_jsonb(x) from public.user_admin_permissions x join alvo on alvo.uid = x.user_id
union all select 'user_admin_panel_access', to_jsonb(x) from public.user_admin_panel_access x join alvo on alvo.uid = x.user_id;

-- 1) Funções de admin (desativa, não apaga)
update public.user_admin_roles uar set is_active = false, revoked_at = now()
from public.admin_roles ar
where ar.id = uar.role_id and coalesce(uar.is_active, true)
  and (
    (coalesce(uar.user_id, uar.employee_id) = '01e48480-d95b-47b8-a7b1-e77af33d39e7' and ar.name <> 'RDO_Admin')        -- Gabrielli
 or (coalesce(uar.user_id, uar.employee_id) = '30e43d50-b19e-4716-8854-6f0e50747ac4' and ar.name = 'RDO_Admin')         -- Gustavo
 or (coalesce(uar.user_id, uar.employee_id) in ('53906cb0-9248-4ddc-a10b-01f41f25390a',
                                                 'e83d513f-c38b-4efa-9ac9-8af8f3985f90',
                                                 '309849f0-0f4a-4a15-84f6-c343dc5cee9a'))                                  -- Adilson, Camila, Mariana
  );

-- 2) Gabrielli = Adenilton
update public.profiles set role = 'user', perfil = 'Usuário' where user_id = '01e48480-d95b-47b8-a7b1-e77af33d39e7';
update public.user_roles set role = 'user' where user_id = '01e48480-d95b-47b8-a7b1-e77af33d39e7' and role = 'admin';
update public.user_permissions g set
  modulo_abastecimento = a.modulo_abastecimento, modulo_carreteiros = a.modulo_carreteiros, modulo_checklist = a.modulo_checklist,
  modulo_dashboard = a.modulo_dashboard, modulo_demandas = a.modulo_demandas, modulo_documentos = a.modulo_documentos,
  modulo_encarregado = a.modulo_encarregado, modulo_engenharia = a.modulo_engenharia, modulo_equipamentos = a.modulo_equipamentos,
  modulo_gestao_frotas = a.modulo_gestao_frotas, modulo_gestao_pessoas = a.modulo_gestao_pessoas, modulo_manutencao = a.modulo_manutencao,
  modulo_medicoes = a.modulo_medicoes, modulo_obras = a.modulo_obras, modulo_orcamentos = a.modulo_orcamentos,
  modulo_planejamento = a.modulo_planejamento, modulo_programador = a.modulo_programador, modulo_refeicoes = a.modulo_refeicoes,
  modulo_relatorios = a.modulo_relatorios, modulo_rh = a.modulo_rh, modulo_sst = a.modulo_sst, modulo_suprimentos = a.modulo_suprimentos,
  is_admin = false
from public.user_permissions a
where g.user_id = '01e48480-d95b-47b8-a7b1-e77af33d39e7' and a.user_id = '54900f26-da3b-4b0d-ac90-b2f4721de54a';
update public.user_admin_panel_access g set allowed_sections = a.allowed_sections, can_access_panel = a.can_access_panel
from public.user_admin_panel_access a
where g.user_id = '01e48480-d95b-47b8-a7b1-e77af33d39e7' and a.user_id = '54900f26-da3b-4b0d-ac90-b2f4721de54a';
delete from public.user_admin_permissions where user_id = '01e48480-d95b-47b8-a7b1-e77af33d39e7';
insert into public.user_admin_permissions(company_id, user_id, resource, action)
select company_id, '01e48480-d95b-47b8-a7b1-e77af33d39e7', resource, action
from public.user_admin_permissions where user_id = '54900f26-da3b-4b0d-ac90-b2f4721de54a';

-- 3) Gustavo: só diários de equipamento / checklists / desbloqueio
update public.user_admin_panel_access
   set allowed_sections = array['maquinas','tipos_equipamento','operadores_habilitados','desbloquear','dashboard']
 where user_id = '30e43d50-b19e-4716-8854-6f0e50747ac4';
delete from public.user_admin_permissions
 where user_id = '30e43d50-b19e-4716-8854-6f0e50747ac4'
   and resource not in ('admin_section.maquinas','admin_section.tipos_equipamento','admin_section.desbloquear','admin_section.dashboard');
update public.user_permissions set modulo_checklist = true where user_id = '30e43d50-b19e-4716-8854-6f0e50747ac4';

-- 4) Adilson e Mariana: sem painel admin (Camila já não tinha)
update public.user_admin_panel_access set can_access_panel = false
 where user_id in ('53906cb0-9248-4ddc-a10b-01f41f25390a', '309849f0-0f4a-4a15-84f6-c343dc5cee9a');
delete from public.user_admin_permissions
 where user_id in ('53906cb0-9248-4ddc-a10b-01f41f25390a', '309849f0-0f4a-4a15-84f6-c343dc5cee9a');
