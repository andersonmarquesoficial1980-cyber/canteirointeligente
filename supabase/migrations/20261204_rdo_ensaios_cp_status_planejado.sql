-- RDO de Ensaios de CP: status do dia, motivo de cancelamento e CPs planejados x executados. Aditiva.
ALTER TABLE public.rdo_ensaios_cp
  ADD COLUMN IF NOT EXISTS status_dia text NOT NULL DEFAULT 'Trabalhou',
  ADD COLUMN IF NOT EXISTS motivo_cancelamento text,
  ADD COLUMN IF NOT EXISTS qtd_planejada_cp integer,
  ADD COLUMN IF NOT EXISTS justificativa_qtd_cp text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rdo_ensaios_cp_status_dia_check') THEN
    ALTER TABLE public.rdo_ensaios_cp
      ADD CONSTRAINT rdo_ensaios_cp_status_dia_check CHECK (status_dia IN ('Trabalhou','Disposição','Folga','Cancelou'));
  END IF;
END $$;
