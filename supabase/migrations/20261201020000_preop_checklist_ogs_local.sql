-- Checklist pré-op separado do diário: guarda OGS, cliente e local informados pelo operador.
ALTER TABLE public.equipment_preop_checklists
  ADD COLUMN IF NOT EXISTS ogs_number text,
  ADD COLUMN IF NOT EXISTS client_name text,
  ADD COLUMN IF NOT EXISTS location_address text;
