-- ROLLBACK: recria a entrada de 20,019 L (devolução do balde de aferição, CO02, 09/12) e devolve o saldo
-- backup da linha removida:
-- id,company_id,comboio_fleet,litros,data,hora,fornecedor,observacao,created_by,created_at,lubrificador,tanque_id
-- 6ce1ed73-3aec-4f49-b9e2-6830db8452bd,a1b2c3d4-e5f6-7890-abcd-ef1234567890,CO02,20.019,2026-12-09,08:07,Posto Fremix,Hoje foi feito aferição normal sem alteração,ce3379a9-a260-44cb-aab3-8a297da5cc27,2026-12-09 11:08:23.839064+00,JOSE MARTINHO DE SOUSA SILVA,NULL
-- 
-- (reinserir a linha com os valores acima, id 6ce1ed73-3aec-4f49-b9e2-6830db8452bd) e:
update comboio_saldo set saldo_atual = saldo_atual + 20.019, updated_at=now() where company_id='a1b2c3d4-e5f6-7890-abcd-ef1234567890' and comboio_fleet='CO02';
