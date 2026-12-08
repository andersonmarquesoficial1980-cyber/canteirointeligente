-- ROLLBACK: tira a permissão de entrada no tanque da Camila
delete from user_admin_roles where user_id='e83d513f-c38b-4efa-9ac9-8af8f3985f90' and role_id=(select id from admin_roles where name='Abastecimento_Entrada_Tanque');
delete from admin_roles where name='Abastecimento_Entrada_Tanque' and not exists (select 1 from user_admin_roles u where u.role_id=admin_roles.id);
