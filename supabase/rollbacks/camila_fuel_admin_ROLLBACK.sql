-- ROLLBACK: Camila deixa de ser admin de Abastecimento
update user_admin_roles set is_active=false, revoked_at=now() where user_id='e83d513f-c38b-4efa-9ac9-8af8f3985f90' and role_id='16369566-0501-4682-88f0-f66288b27d5c';
