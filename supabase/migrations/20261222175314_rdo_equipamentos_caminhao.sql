-- Aplicada em produção em 22/12/2026. Liga o equipamento de pequeno porte ao caminhão carroceria que o levou (kit do caminhão).
-- Só acrescenta uma coluna opcional; os RDOs já lançados ficam com ela vazia. Usa as permissões que a tabela já tem.
set local lock_timeout = '5s';
alter table public.rdo_equipamentos add column if not exists caminhao_frota text;
comment on column public.rdo_equipamentos.caminhao_frota is 'Frota do caminhão carroceria que levou o equipamento de pequeno porte neste RDO.';

notify pgrst, 'reload schema';

-- Desfazer (apaga os vínculos gravados):
--   alter table public.rdo_equipamentos drop column caminhao_frota;
