-- ROLLBACK: remove os 5 equipamentos Maçarico e o tipo (só se não houver lançamento de diário/RDO vinculado ao cadastro)
delete from equipamentos where company_id='a1b2c3d4-e5f6-7890-abcd-ef1234567890' and tipo='MAÇARICO' and frota in ('CE01 - MAÇARICO','CE02 - MAÇARICO','CE03 - MAÇARICO','CE04 - MAÇARICO','CE16 - MAÇARICO');
delete from equipamento_tipos where company_id='a1b2c3d4-e5f6-7890-abcd-ef1234567890' and subtipo='MACARICO';
-- (o código antigo com a lista fixa está no commit anterior ao deste)
