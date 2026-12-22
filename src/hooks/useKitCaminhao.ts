import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMaquinasFrotaFiltered } from "@/hooks/useFilteredData";
import { montarKits, type LinhaHistorico, type UsoNoDia } from "@/lib/rdoKitCaminhao";

const DIAS = 30;
type Filtro = { ativo: boolean; companyId?: string | null; data: string; tipoRdo: string; rdoIds: (string | null | undefined)[] };

/** Kits pelos RDOs enviados nos últimos 30 dias e o que outros RDOs do mesmo dia já lançaram. Sem rede, fica vazio. */
export function useKitCaminhao({ ativo, companyId, data, tipoRdo, rdoIds }: Filtro) {
  const { data: maquinas } = useMaquinasFrotaFiltered(ativo ? tipoRdo : "");
  const { data: linhas } = useQuery({
    queryKey: ["rdo_kit_caminhao", companyId, data],
    enabled: ativo && !!companyId && !!data,
    staleTime: 60_000,
    queryFn: async () => {
      const inicio = new Date(`${data}T12:00:00Z`);
      inicio.setUTCDate(inicio.getUTCDate() - DIAS);
      const buscar = (campo: string, valor: string) => (supabase as any).from("rdo_equipamentos")
        .select("*, rdo_diarios!inner(data,company_id,status_validacao,obra_nome,equipe,turno,equipamentos_nao_utilizados)")
        .eq(campo, valor).eq("rdo_diarios.company_id", companyId).in("rdo_diarios.status_validacao", ["enviado", "validado"])
        .gte("rdo_diarios.data", inicio.toISOString().slice(0, 10)).lte("rdo_diarios.data", data);
      const respostas = await Promise.all([buscar("categoria", "PEQUENO PORTE"), buscar("sub_tipo", "CAMINHÃO CARROCERIA")]);
      for (const r of respostas) if (r.error) throw r.error;
      return respostas.flatMap((r) => r.data || []) as any[];
    },
  });

  const atuais = rdoIds.filter(Boolean).join("|");
  return useMemo(() => {
    const outras = (ativo && linhas || []).filter((l) => !atuais.split("|").includes(l.rdo_id));
    const historico: LinhaHistorico[] = outras.filter((l) => l.rdo_diarios.data < data).map((l) => ({
      ...l, data: l.rdo_diarios.data, ausencias: Array.isArray(l.rdo_diarios.equipamentos_nao_utilizados) ? l.rdo_diarios.equipamentos_nao_utilizados : [],
    }));
    const usosNoDia: UsoNoDia[] = outras.filter((l) => l.rdo_diarios.data === data && l.frota)
      .map((l) => ({ frota: l.frota, obra: l.rdo_diarios.obra_nome || "", equipe: l.rdo_diarios.equipe || "", turno: l.rdo_diarios.turno || "" }));
    return { kits: montarKits(historico, (maquinas || []).map((m: any) => m.frota)), usosNoDia, maquinas: (maquinas || []) as any[] };
  }, [ativo, linhas, atuais, data, maquinas]);
}
