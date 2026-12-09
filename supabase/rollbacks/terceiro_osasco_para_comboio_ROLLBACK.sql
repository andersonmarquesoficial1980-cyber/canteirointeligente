-- ROLLBACK: devolve o lançamento de terceiros (Base de Osasco, PDE 1971, 56,347 L) ao tanque e o saldo ao CO02
update abastecimentos set tanque_id='b65bfbd1-8e86-4e8f-b676-5f8f982b7839', comboio_fleet=null where id='3ff7d0c6-4d2e-42cd-b410-07f30384f7d2';
update comboio_saldo set saldo_atual = saldo_atual + 56.347, updated_at=now() where company_id='a1b2c3d4-e5f6-7890-abcd-ef1234567890' and comboio_fleet='CO02';
