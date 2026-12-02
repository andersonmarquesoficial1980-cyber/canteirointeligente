-- Cadastro de laboratórios (Painel de Controle) usado no RDO de Ensaios de CP. Aditiva.
CREATE TABLE IF NOT EXISTS public.ci_laboratorios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  nome text NOT NULL,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ci_laboratorios_company_nome ON public.ci_laboratorios (company_id, lower(nome));

ALTER TABLE public.ci_laboratorios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ci_laboratorios_company ON public.ci_laboratorios;
CREATE POLICY ci_laboratorios_company ON public.ci_laboratorios
  FOR ALL TO authenticated
  USING (company_id = public.get_user_company_id())
  WITH CHECK (company_id = public.get_user_company_id());

-- Cadastro inicial (Fremix)
INSERT INTO public.ci_laboratorios (company_id, nome)
SELECT 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'::uuid, v.nome
FROM (VALUES ('JBA'), ('COPAVEL')) AS v(nome)
WHERE EXISTS (SELECT 1 FROM public.companies WHERE id = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890')
ON CONFLICT DO NOTHING;
