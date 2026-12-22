import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { RdoAnterior } from "@/lib/rdoRepetir";

export type UltimoRdo = RdoAnterior & { id: string; data: string; obra_nome: string; origem: string };
type Filtro = { ativo: boolean; companyId?: string | null; tipoRdo: string; data: string; equipe: string; encarregado: string };

const DIAS = 30;

/** Último RDO enviado em que a equipe (ou, na falta dela, o encarregado) trabalhou antes da data escolhida. */
export function useUltimoRdoEquipe({ ativo, companyId, tipoRdo, data, equipe, encarregado }: Filtro): UltimoRdo | null {
  const [ultimo, setUltimo] = useState<UltimoRdo | null>(null);
  useEffect(() => {
    setUltimo(null);
    if (!ativo || !companyId || !tipoRdo || !data || (!equipe && !encarregado.trim())) return;
    let cancelado = false;
    const db = supabase as any;
    // O encarregado é digitado letra a letra: espera parar antes de consultar.
    const espera = setTimeout(async () => {
      const inicio = new Date(`${data}T12:00:00Z`);
      inicio.setUTCDate(inicio.getUTCDate() - DIAS);
      const buscar = async (campo: "equipe" | "encarregado", valor: string) => {
        const { data: rdo } = await db.from("rdo_diarios").select("id,data,obra_nome")
          .eq("company_id", companyId).eq("tipo_rdo", tipoRdo).eq(campo, valor).eq("clima", "Trabalhou")
          .in("status_validacao", ["enviado", "validado"]).lt("data", data).gte("data", inicio.toISOString().slice(0, 10))
          .order("data", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle();
        return rdo && { ...rdo, origem: campo === "equipe" ? `da equipe ${valor}` : `do encarregado ${valor}` };
      };
      try {
        const rdo = (equipe && await buscar("equipe", equipe)) || (encarregado.trim() && await buscar("encarregado", encarregado.trim()));
        if (!rdo || cancelado) return;
        const [eq, ef, te] = await Promise.all(["rdo_equipamentos", "rdo_efetivo", "rdo_efetivo_terceiros"]
          .map((t) => db.from(t).select("*").eq("rdo_id", rdo.id)));
        if (cancelado || eq.error || ef.error || te.error) return;
        if (!eq.data?.length && !ef.data?.length && !te.data?.length) return;
        setUltimo({ ...rdo, equipamentos: eq.data || [], efetivo: ef.data || [], terceiros: te.data || [] });
      } catch { /* sem rede: o preenchimento manual continua disponível */ }
    }, 400);
    return () => { cancelado = true; clearTimeout(espera); };
  }, [ativo, companyId, tipoRdo, data, equipe, encarregado]);
  return ultimo;
}
