-- ROLLBACK do acerto de saldos de 09/12 (CO02 -> 2.739,39 L; tanque -> 5.900 L). Valores anteriores: CO02 3739.326 ; tanque saldo_inicial 0 (saldo 3518.870)
update comboio_saldo set saldo_atual=3739.326, updated_at=now() where company_id='a1b2c3d4-e5f6-7890-abcd-ef1234567890' and comboio_fleet='CO02';
update abastecimento_tanques set saldo_inicial=0 where id='b65bfbd1-8e86-4e8f-b676-5f8f982b7839';
