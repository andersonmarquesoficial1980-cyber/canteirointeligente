import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMaquinasFrotaFiltered } from "@/hooks/useFilteredData";
import { Plus, Trash2 } from "lucide-react";
import { useRef, useEffect } from "react";
import EquipamentoCombobox from "@/components/rdo/EquipamentoCombobox";
import EquipamentosMultiSeletor, { type EquipamentoEscolhido } from "@/components/rdo/EquipamentosMultiSeletor";
import { CATEGORIAS, SUB_TIPOS } from "@/lib/rdoEquipamentoCategoria";
import { equipamentoGravavel } from "@/lib/rdoEquipamentoLista";
import { caminhoesDoRdo, chaveFrota, ehPequenoPorte } from "@/lib/rdoKitCaminhao";

export interface EquipamentoEntry {
  id: string;
  categoria: string;
  subTipo: string;
  frota: string;
  tipo: string;
  nome: string;
  patrimonio: string;
  empresa_dona: string;
  is_menor: boolean;
  fresadora_conica: string;
  /** Frota do caminhão carroceria que levou o equipamento de pequeno porte. */
  caminhao?: string;
}

interface Props {
  entries: EquipamentoEntry[];
  onChange: (entries: EquipamentoEntry[]) => void;
  tipoRdo: string;
}

// Map RDO categories to filters in maquinas_frota (tipo ou categoria)
const CATEGORIA_TIPO_MAP: Record<string, { tipos?: string[]; categorias?: string[] }> = {
  FRESADORA: { tipos: ["FRESADORA", "FRESADORA CÔNICA"], categorias: ["FRESAGEM", "FRESA/BOB"] },
  BOBCAT: { tipos: ["BOBCAT", "MINI TRATOR", "MINITRATOR"], categorias: ["FRESAGEM", "FRESA/BOB"] },
  VIBROACABADORA: { tipos: ["VIBRO ACABADORA", "VIBROACABADORA"], categorias: ["PAVIMENTAÇÃO", "VIBRO/ROLO"] },
  "USINA MÓVEL": { tipos: ["KMA", "USINA MÓVEL", "USINA MOVEL"], categorias: ["USINAGEM"] },
  "PEQUENO PORTE": { categorias: ["PEQUENO PORTE"] },
  "LINHA AMARELA": { categorias: ["LINHA AMARELA"] },
  "ROLO COMPACTADOR": { categorias: ["PAVIMENTAÇÃO", "VIBRO/ROLO"] },
  "VEÍCULOS EM GERAL": { categorias: ["VEÍCULOS", "VEÍCULOS EM GERAL"] },
};

const FC_OPTIONS = ["FC001", "FC002", "FC003", "FC004", "FC005"];

function normTxt(value: string | null | undefined): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function normCompact(value: string | null | undefined): string {
  return normTxt(value).replace(/[^A-Z0-9]/g, "");
}

const SUBTIPO_VINCULO_HINTS: Record<string, string[]> = {
  MICROONIBUS: ["VEICULO_MICROONIBUS", "MICROONIBUS", "ONIBUS"],
  VAN: ["VEICULO_VAN", "VAN"],
  "CAVALO MECANICO": ["CARRETA", "CAVALO"],
};

const emptyEquip = (): EquipamentoEntry => ({
  id: crypto.randomUUID(),
  categoria: "",
  subTipo: "",
  frota: "",
  tipo: "",
  nome: "",
  patrimonio: "",
  empresa_dona: "",
  is_menor: false,
  fresadora_conica: "",
});

export default function SectionEquipamentos({ entries, onChange, tipoRdo }: Props) {
  const { data: maquinas } = useMaquinasFrotaFiltered(tipoRdo);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const prevCountRef = useRef(entries.length);

  useEffect(() => {
    if (entries.length > prevCountRef.current && addBtnRef.current) {
      addBtnRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    prevCountRef.current = entries.length;
  }, [entries.length]);

  const update = (id: string, field: string, value: any) => {
    if (field === "categoria") {
      onChange(
        entries.map((e) =>
          e.id === id
            ? { ...e, categoria: value, subTipo: "", frota: "", tipo: "", nome: "", empresa_dona: "", fresadora_conica: "", caminhao: "" }
            : e
        )
      );
    } else if (field === "subTipo") {
      onChange(
        entries.map((e) =>
          e.id === id
            ? { ...e, subTipo: value, frota: "", tipo: "", nome: "", empresa_dona: "" }
            : e
        )
      );
    } else if (field === "frota") {
      const maq = maquinas?.find((m: any) => m.frota === value);
      onChange(
        entries.map((e) =>
          e.id === id
            ? { ...e, frota: value, tipo: maq?.tipo || "", nome: maq?.nome || "", empresa_dona: maq?.empresa_proprietaria || "" }
            : e
        )
      );
    } else {
      onChange(entries.map((e) => (e.id === id ? { ...e, [field]: value } : e)));
    }
  };

  // Mapeamento categoria do RDO → chave do campo vinculos no banco
  const CATEGORIA_TO_VINCULO: Record<string, string> = {
    "FRESADORA": "FRESADORA",
    "BOBCAT": "BOBCAT",
    "VIBROACABADORA": "VIBRO",
    "ROLO COMPACTADOR": "ROLO",
    "VEÍCULOS EM GERAL": "VEICULO",
    "USINA MÓVEL": "KMA",
    "LINHA AMARELA": "LINHA_AMARELA",
    "PEQUENO PORTE": "RDO",
  };

  // Aliases: categoria_rdo no banco pode ter nome diferente da categoria do RDO
  const CATEGORIA_RDO_ALIAS: Record<string, string[]> = {
    FRESADORA: ["FRESADORA", "FRESAGEM"],
    BOBCAT: ["BOBCAT"],
    VIBROACABADORA: ["VIBROACABADORA"],
    "ROLO COMPACTADOR": ["ROLO COMPACTADOR"],
    "VEÍCULOS EM GERAL": ["VEÍCULOS EM GERAL", "VEÍCULOS"],
    "USINA MÓVEL": ["USINA MÓVEL", "USINA MOVEL"],
    "LINHA AMARELA": ["LINHA AMARELA"],
    "PEQUENO PORTE": ["PEQUENO PORTE"],
  };

  const getFilteredMaquinas = (categoria: string, subTipo: string) => {
    if (!maquinas) return [];

    // Sub-tipos: filtra pelo tipo exato (ex: ROLO CHAPA, RETROESCAVADEIRA)
    const hasSubTypes = SUB_TIPOS[categoria];
    if (hasSubTypes) {
      if (!subTipo) return [];

      const subtipoNorm = normTxt(subTipo);
      const subtipoCompact = normCompact(subTipo);

      const byTipo = maquinas.filter((m: any) => {
        const tipoNorm = normTxt(m.tipo);
        const tipoCompact = normCompact(m.tipo);
        return (
          tipoNorm === subtipoNorm ||
          tipoCompact === subtipoCompact ||
          tipoCompact.includes(subtipoCompact) ||
          subtipoCompact.includes(tipoCompact)
        );
      });

      if (byTipo.length > 0) return byTipo;

      // Fallback defensivo: usa hints de vínculos para evitar falso vazio por variação de cadastro
      const hintKeys = SUBTIPO_VINCULO_HINTS[subtipoNorm] || [subtipoNorm];
      return maquinas.filter((m: any) => {
        const vinculos: string[] = Array.isArray(m.vinculos) ? m.vinculos : [];
        const raw = [m.tipo, m.nome, m.categoria, ...(vinculos || [])]
          .map((v) => normCompact(v))
          .filter(Boolean)
          .join(" ");
        return hintKeys.some((h) => raw.includes(normCompact(h)));
      });
    }

    return maquinas.filter((m: any) => {
      // 1. Prioridade: categoria_rdo do banco (campo mais confiável, com aliases)
      if (m.categoria_rdo) {
        const aliases = CATEGORIA_RDO_ALIAS[categoria] || [categoria];
        const categoriaNorm = normTxt(m.categoria_rdo);
        return aliases.some((a) => categoriaNorm === normTxt(a));
      }
      // 2. Vínculos específicos (não genéricos): usa como filtro
      const vinculos: string[] = m.vinculos || [];
      const vinculoKey = CATEGORIA_TO_VINCULO[categoria];
      if (vinculos.length > 0 && !vinculos.includes("TODOS") && !vinculos.includes("RDO")) {
        return vinculos.includes(vinculoKey || categoria);
      }
      // 3. Legado (vinculos genérico ou vazio): usa mapeamento por tipo/categoria do JSON
      const map = CATEGORIA_TIPO_MAP[categoria];
      if (map) {
        const tipoNorm = normTxt(m.tipo);
        const categoriaNorm = normTxt(m.categoria);
        const tipoOk = map.tipos?.some((t) => tipoNorm === normTxt(t));
        const catOk = map.categorias?.some((c) => categoriaNorm === normTxt(c));
        return tipoOk || catOk;
      }
      return normTxt(m.categoria) === normTxt(categoria);
    });
  };

  /** Entram no fim da lista; a linha em branco inicial sai. */
  const adicionarVarios = (escolhidos: EquipamentoEscolhido[]) => onChange([
    ...entries.filter((e) => e.categoria || e.is_menor || equipamentoGravavel(e)),
    ...escolhidos.map((m) => ({
      ...emptyEquip(), categoria: m.categoria, subTipo: m.subTipo, frota: String(m.frota), tipo: m.tipo || "",
      nome: m.nome || "", empresa_dona: m.empresa_proprietaria || "",
    })),
  ]);

  const caminhoes = caminhoesDoRdo(entries);
  const needsSubType = (categoria: string) => !!SUB_TIPOS[categoria];

  return (
    <div className="space-y-4">
      {entries.map((entry, idx) => {
        const previstos = SUB_TIPOS[entry.categoria] || [];
        const subTypes = previstos.length && entry.subTipo && !previstos.includes(entry.subTipo) ? [...previstos, entry.subTipo] : previstos;
        const showFleet = entry.categoria && (!needsSubType(entry.categoria) || entry.subTipo);
        const filteredFleets = getFilteredMaquinas(entry.categoria, entry.subTipo);

        return (
          <div key={entry.id} className="rdo-card space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-display font-bold text-primary">Equip. {idx + 1}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChange(entries.map((e) => (e.id === entry.id ? { ...emptyEquip(), id: e.id, is_menor: !e.is_menor } : e)))}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                    entry.is_menor
                      ? "bg-accent text-accent-foreground border-accent"
                      : "bg-white text-muted-foreground border-border"
                  }`}
                >
                  {entry.is_menor ? "Menor ✓" : "Menor?"}
                </button>
                {entries.length > 1 && (
                  <button
                    onClick={() => onChange(entries.filter((e) => e.id !== entry.id))}
                    className="text-destructive p-1 hover:bg-destructive/10 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {entry.is_menor ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="rdo-label">Patrimônio</span>
                  <Input
                    value={entry.patrimonio}
                    onChange={(e) => update(entry.id, "patrimonio", e.target.value)}
                    className="h-11 bg-white border-border rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <span className="rdo-label">Empresa Dona</span>
                  <Input
                    value={entry.empresa_dona}
                    onChange={(e) => update(entry.id, "empresa_dona", e.target.value)}
                    className="h-11 bg-white border-border rounded-xl"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Step 1: Category */}
                <div className="space-y-1.5">
                  <span className="rdo-label">Categoria *</span>
                  <Select value={entry.categoria} onValueChange={(v) => update(entry.id, "categoria", v)}>
                    <SelectTrigger className="h-11 bg-white border-border rounded-xl">
                      <SelectValue placeholder="Selecione a categoria" />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIAS.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Step 2: Sub-type (only for Rolo, Veículos, Linha Amarela) */}
                {entry.categoria && subTypes.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="rdo-label">Tipo *</span>
                    <Select value={entry.subTipo} onValueChange={(v) => update(entry.id, "subTipo", v)}>
                      <SelectTrigger className="h-11 bg-white border-border rounded-xl">
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                      <SelectContent>
                        {subTypes.map((st) => (
                          <SelectItem key={st} value={st}>
                            {st}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* Step 3: Fleet selection */}
                {showFleet && (
                  <div className="space-y-1.5">
                    <span className="rdo-label">Equipamento (Frota)</span>
                    {filteredFleets.length > 0 || entry.frota ? (
                      <EquipamentoCombobox
                        opcoes={filteredFleets}
                        value={entry.frota}
                        jaLancadas={entries.filter((e) => e.id !== entry.id).map((e) => e.frota).filter(Boolean)}
                        onChange={(v) => update(entry.id, "frota", v)}
                      />
                    ) : (
                      <p className="text-xs text-muted-foreground italic py-2">
                        Nenhum equipamento disponível para este tipo.
                      </p>
                )}

                {/* Fresadora Cônica removida — não faz sentido no RDO de Pavimentação */}
              </div>
            )}
                {caminhoes.length > 0 && ehPequenoPorte(entry) && (
                  <label className="block space-y-1.5">
                    <span className="rdo-label">Veio em qual caminhão?</span>
                    <select value={caminhoes.find((c) => chaveFrota(c) === chaveFrota(entry.caminhao)) || ""} onChange={(e) => update(entry.id, "caminhao", e.target.value)}
                      className="h-11 w-full rounded-xl border border-border bg-white px-3 text-sm">
                      <option value="">Nenhum destes</option>
                      {caminhoes.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                )}
              </div>
            )}
          </div>
        );
      })}

      <Button
        ref={addBtnRef}
        size="sm"
        onClick={() => onChange([...entries, emptyEquip()])}
        className="w-full h-12 gap-2 text-base rounded-xl font-display font-bold"
      >
        <Plus className="w-5 h-5" /> Adicionar Equipamento
      </Button>
      <EquipamentosMultiSeletor maquinas={maquinas || []} jaLancadas={entries.map((e) => e.frota).filter(Boolean)} onAdicionar={adicionarVarios} />
    </div>
  );
}
