-- RDO de Ensaios de CP: equipe e estacas (de/para) em campos separados. Aditiva.
ALTER TABLE public.rdo_ensaios_cp
  ADD COLUMN IF NOT EXISTS equipe text,
  ADD COLUMN IF NOT EXISTS estaca_inicial text,
  ADD COLUMN IF NOT EXISTS estaca_final text;
