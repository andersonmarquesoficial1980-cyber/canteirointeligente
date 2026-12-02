-- RDO de Ensaios de CP: lançamento simplificado por quantidades. Aditiva.
ALTER TABLE public.rdo_ensaios_cp
  ADD COLUMN IF NOT EXISTS qtd_cps integer,
  ADD COLUMN IF NOT EXISTS qtd_pendulos integer,
  ADD COLUMN IF NOT EXISTS qtd_mancha_areia integer;
