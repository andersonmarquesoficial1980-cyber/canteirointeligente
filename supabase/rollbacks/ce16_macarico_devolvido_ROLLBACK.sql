-- ROLLBACK: CE16 - MAÇARICO volta para ativo (mudado para devolvido em 09/12/2026, por ordem do Anderson: segue o caminhão CE16, devolvido)
-- backup: 807c4885-ad09-4973-b423-852ca3fd544e,CE16 - MAÇARICO,ativo,2026-12-08 17:13:20.963597+00
update equipamentos set status='ativo', updated_at='2026-12-08 17:13:20.963597+00' where id='807c4885-ad09-4973-b423-852ca3fd544e' and company_id='a1b2c3d4-e5f6-7890-abcd-ef1234567890';
