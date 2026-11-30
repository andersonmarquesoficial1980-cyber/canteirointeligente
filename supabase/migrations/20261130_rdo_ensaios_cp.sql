-- RDO de Ensaios de CP (WF Engenharia): protocolo de corpos de prova (extrações) +
-- mancha de areia / pêndulo britânico. Aditiva; linhas das tabelas do laudo ficam em jsonb.
CREATE TABLE IF NOT EXISTS public.rdo_ensaios_cp (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  engenheiro_id uuid,
  ogs_id uuid,
  ogs_number text,
  data date NOT NULL,
  status text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','enviado')),
  rodovia text,
  faixa text,
  sentido text,
  km_referencia text,
  trecho text,
  contrato text,
  laboratorio text,
  laboratorista text,
  operador text,
  rice numeric,
  volume_areia_cm3 numeric DEFAULT 25,
  extracoes_finalizadas boolean NOT NULL DEFAULT false,
  ensaios_finalizados boolean NOT NULL DEFAULT false,
  resultado text CHECK (resultado IN ('pendente','aprovado','reprovado')) DEFAULT 'pendente',
  extracoes jsonb NOT NULL DEFAULT '[]'::jsonb,
  ensaios jsonb NOT NULL DEFAULT '[]'::jsonb,
  fotos jsonb NOT NULL DEFAULT '[]'::jsonb,
  observacoes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rdo_ensaios_cp_company_data ON public.rdo_ensaios_cp (company_id, data DESC);
CREATE INDEX IF NOT EXISTS idx_rdo_ensaios_cp_ogs ON public.rdo_ensaios_cp (company_id, ogs_id);

ALTER TABLE public.rdo_ensaios_cp ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rdo_ensaios_cp_company ON public.rdo_ensaios_cp;
CREATE POLICY rdo_ensaios_cp_company ON public.rdo_ensaios_cp
  FOR ALL TO authenticated
  USING (company_id = public.get_user_company_id())
  WITH CHECK (company_id = public.get_user_company_id());
