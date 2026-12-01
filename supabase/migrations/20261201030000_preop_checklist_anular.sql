-- Anulação de checklist pré-op (em vez de exclusão): preserva histórico e libera frota+data+turno para refazer.
ALTER TABLE public.equipment_preop_checklists
  ADD COLUMN IF NOT EXISTS anulado_em timestamptz,
  ADD COLUMN IF NOT EXISTS anulado_por uuid,
  ADD COLUMN IF NOT EXISTS anulado_motivo text;

DROP INDEX IF EXISTS public.equipment_preop_checklists_company_fleet_date_period_key;
CREATE UNIQUE INDEX IF NOT EXISTS equipment_preop_checklists_company_fleet_date_period_key
  ON public.equipment_preop_checklists (company_id, equipment_fleet, date, period)
  WHERE anulado_em IS NULL;

-- Anulação irreversível: depois de anulado, os campos de anulação não mudam.
CREATE OR REPLACE FUNCTION public.trg_preop_anulacao_imutavel() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.anulado_em IS NOT NULL THEN
    NEW.anulado_em := OLD.anulado_em;
    NEW.anulado_por := OLD.anulado_por;
    NEW.anulado_motivo := OLD.anulado_motivo;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_preop_anulacao_imutavel ON public.equipment_preop_checklists;
CREATE TRIGGER trg_preop_anulacao_imutavel BEFORE UPDATE ON public.equipment_preop_checklists
  FOR EACH ROW EXECUTE FUNCTION public.trg_preop_anulacao_imutavel();

-- Só o autor (ou admin) anula; desfaz o vínculo com diários para a cobertura não contar checklist anulado.
CREATE OR REPLACE FUNCTION public.anular_preop_checklist(p_id uuid, p_motivo text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ok boolean;
BEGIN
  IF coalesce(btrim(p_motivo), '') = '' THEN RAISE EXCEPTION 'Informe o motivo da anulação'; END IF;
  UPDATE public.equipment_preop_checklists
     SET anulado_em = now(), anulado_por = auth.uid(), anulado_motivo = btrim(p_motivo)
   WHERE id = p_id AND anulado_em IS NULL
     AND (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'))
     AND company_id IN (SELECT company_id FROM public.profiles WHERE user_id = auth.uid());
  GET DIAGNOSTICS v_ok = ROW_COUNT;
  IF NOT v_ok THEN RETURN false; END IF;
  UPDATE public.equipment_diaries SET preop_checklist_id = NULL WHERE preop_checklist_id = p_id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.anular_preop_checklist(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.anular_preop_checklist(uuid, text) TO authenticated;
