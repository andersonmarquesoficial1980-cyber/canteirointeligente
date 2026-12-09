-- ROLLBACK: remove a função (somente leitura; nenhum dado é alterado)
drop function if exists public.equipamentos_ultimo_apontamento(uuid);
