import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Trash2, FileText } from "lucide-react";
import NfPhotoCapture from "./NfPhotoCapture";
import { useFornecedores, useMateriais } from "@/hooks/useFilteredData";
import { sanitizeNotaFiscalNumero } from "@/lib/nf";

export interface NotaFiscalMassaEntry {
  id: string;
  placa: string;
  usina: string;
  nf: string;
  tonelagem: string;
  tipo_material: string;
  tipo_material_outro: string;
  photo_url?: string;
}

interface Props {
  entries: NotaFiscalMassaEntry[];
  onChange: (entries: NotaFiscalMassaEntry[]) => void;
  tipoRdo: string;
  semNota: boolean;
  onToggleSemNota: (checked: boolean) => void;
}

const emptyNF = (): NotaFiscalMassaEntry => ({
  id: crypto.randomUUID(), placa: "", usina: "", nf: "", tonelagem: "", tipo_material: "", tipo_material_outro: "",
});

export default function SectionCauq({ entries, onChange, tipoRdo, semNota, onToggleSemNota }: Props) {
  // Usinas são agora fornecedores com vínculo PAVIMENTACAO e insumo Massa Asfáltica
  const { data: fornecedoresData } = useFornecedores(tipoRdo);
  const { data: materiaisData } = useMateriais(tipoRdo, "Nota Fiscal");

  const usinas = (fornecedoresData ?? []).filter((f: any) =>
    !f.tipo_insumos?.length ||
    f.tipo_insumos.includes("Massa Asfáltica") ||
    f.tipo_insumo === "Massa Asfáltica" ||
    f.tipo_insumos.includes("Geral") ||
    f.tipo_insumo === "Geral"
  )
    .map((f: any) => String(f.nome || "").trim())
    .filter(Boolean);
  const materiais = (materiaisData?.map(m => String(m.nome || "").trim()) ?? []).filter(Boolean);
  const materiaisWithOutro = materiais.length > 0 ? [...materiais, "Outro"] : ["Outro"];
  const isMaterialOption = (value: string) => materiaisWithOutro.includes(value);
  const getMaterialSelectValue = (entry: NotaFiscalMassaEntry) => {
    if (!entry.tipo_material) return "";
    return isMaterialOption(entry.tipo_material) ? entry.tipo_material : "Outro";
  };
  const getMaterialOutroValue = (entry: NotaFiscalMassaEntry) => {
    if (entry.tipo_material_outro) return entry.tipo_material_outro;
    return isMaterialOption(entry.tipo_material) ? "" : entry.tipo_material;
  };

  const update = (id: string, field: string, value: string) =>
    onChange(entries.map(e => e.id === id ? { ...e, [field]: value } : e));

  const toNum = (val: string) => {
    if (!val) return 0;
    const clean = val.replace(/[^\d.,]/g, '');
    return Number(clean.replace(",", "."));
  };

  const totalTon = entries.reduce((sum, e) => sum + toNum(e.tonelagem), 0);

  const handleOcrExtracted = (data: Record<string, string>, photoUrl: string) => {
    const emptyIdx = entries.findIndex(e => !e.nf && !e.placa && !e.tonelagem && !e.usina);

    // Tentar match de usina OCR com a lista disponível (case-insensitive, parcial)
    let usinaMatch = "";
    if (data.usina) {
      const ocrUsina = data.usina.toLowerCase();
      usinaMatch = usinas.find(u => u.toLowerCase().includes(ocrUsina) || ocrUsina.includes(u.toLowerCase())) || data.usina;
    }

    // Tentar match de material OCR com a lista disponível
    let materialMatch = "";
    let materialOutro = "";
    if (data.tipo_material) {
      const ocrMat = data.tipo_material.toLowerCase();
      const matched = materiais.find(m => m.toLowerCase().includes(ocrMat) || ocrMat.includes(m.toLowerCase()));
      if (matched) {
        materialMatch = matched;
      } else {
        materialMatch = "Outro";
        materialOutro = data.tipo_material;
      }
    }

    const ocrData: Partial<NotaFiscalMassaEntry> = {
      nf: sanitizeNotaFiscalNumero(data.nf),
      placa: (data.placa || "").toUpperCase(),
      tonelagem: data.tonelagem || "",
      usina: usinaMatch,
      tipo_material: materialMatch,
      tipo_material_outro: materialOutro,
      photo_url: photoUrl,
    };
    let updatedEntries: NotaFiscalMassaEntry[];
    let targetId: string;
    if (emptyIdx >= 0) {
      targetId = entries[emptyIdx].id;
      updatedEntries = entries.map((e, i) => i === emptyIdx ? { ...e, ...ocrData } : e);
    } else {
      targetId = crypto.randomUUID();
      updatedEntries = [...entries, { id: targetId, ...ocrData } as NotaFiscalMassaEntry];
    }
    onChange(updatedEntries);
    setTimeout(() => {
      const newCard = document.querySelector(`[data-entry-id="${targetId}"] [data-usina-trigger]`);
      if (newCard instanceof HTMLElement) newCard.focus();
    }, 200);
  };

  return (
    <div className="space-y-4 px-4">
      <h2 className="rdo-section-title">
        <FileText className="w-5 h-5 text-emerald-500" />
        Notas Fiscais de Massa
      </h2>

      <div className="rdo-card flex items-center justify-between gap-3">
        <label htmlFor="sem-nota-cauq" className="text-sm font-semibold text-primary cursor-pointer">
          Sem Nota neste dia
        </label>
        <Checkbox
          id="sem-nota-cauq"
          checked={semNota}
          onCheckedChange={(checked) => onToggleSemNota(Boolean(checked))}
        />
      </div>

      {semNota ? (
        <div className="rdo-card border-l-4 border-l-amber-400 bg-amber-50/60">
          <p className="text-sm font-medium text-amber-900">Sem Nota marcado. O preenchimento de NF foi desobrigado para este RDO.</p>
        </div>
      ) : (
        <>
          <NfPhotoCapture tipo="CAUQ" onExtracted={handleOcrExtracted} />

          {entries.map((entry, idx) => (
            <div key={entry.id} data-entry-id={entry.id} className="rdo-card space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-display font-bold text-primary">NF {idx + 1}</span>
                  {entry.photo_url && <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full">📷 OCR</span>}
                </div>
                {entries.length > 1 && (
                  <button onClick={() => onChange(entries.filter(e => e.id !== entry.id))} className="text-destructive p-1 hover:bg-destructive/10 rounded-lg transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="rdo-label">Placa *</span>
                  <Input value={entry.placa} onChange={e => update(entry.id, "placa", e.target.value)} className="h-11 bg-white border-border rounded-xl uppercase" placeholder="ABC-1234" />
                </div>
                <div className="space-y-1.5">
                  <span className="rdo-label">Usina *</span>
                  <Select value={entry.usina} onValueChange={v => update(entry.id, "usina", v)}>
                    <SelectTrigger data-usina-trigger className="h-11 bg-white border-border rounded-xl"><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent className="max-h-[250px]">
                      {usinas.length > 0
                        ? usinas.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)
                        : <p className="text-xs text-muted-foreground p-3 text-center">Nenhum item cadastrado para este tipo de RDO</p>}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <span className="rdo-label">Nº NF *</span>
                  <Input inputMode="numeric" value={entry.nf} onChange={e => update(entry.id, "nf", sanitizeNotaFiscalNumero(e.target.value))} className="h-11 bg-white border-border rounded-xl" />
                </div>
                <div className="space-y-1.5">
                  <span className="rdo-label">Tonelagem *</span>
                  <Input inputMode="decimal" value={entry.tonelagem} onChange={e => update(entry.id, "tonelagem", e.target.value)} className="h-11 bg-white border-border rounded-xl" />
                </div>
              </div>
              <div className="space-y-1.5">
                <span className="rdo-label">Tipo Material *</span>
                <Select value={getMaterialSelectValue(entry)} onValueChange={v => {
                  const updated = entries.map(e => {
                    if (e.id !== entry.id) return e;
                    if (v === "Outro") {
                      const fallbackOutro = e.tipo_material_outro || (!isMaterialOption(e.tipo_material) ? e.tipo_material : "");
                      return { ...e, tipo_material: "Outro", tipo_material_outro: fallbackOutro };
                    }
                    return { ...e, tipo_material: v, tipo_material_outro: "" };
                  });
                  onChange(updated);
                }}>
                  <SelectTrigger className="h-11 bg-white border-border rounded-xl"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {materiaisWithOutro.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {getMaterialSelectValue(entry) === "Outro" && (
                <div className="space-y-1.5">
                  <span className="rdo-label">Especifique o Material</span>
                  <Input value={getMaterialOutroValue(entry)} onChange={e => update(entry.id, "tipo_material_outro", e.target.value)} className="h-11 bg-white border-border rounded-xl" placeholder="Digite o material..." />
                </div>
              )}
            </div>
          ))}

          <Button size="sm" onClick={() => onChange([...entries, emptyNF()])} className="w-full h-12 gap-2 text-base rounded-xl font-display font-bold">
            <Plus className="w-5 h-5" /> Adicionar NF
          </Button>

          {totalTon > 0 && (
            <div className="rdo-card border-l-4 border-l-emerald-500 text-center">
              <p className="text-xs text-muted-foreground">Total</p>
              <p className="text-2xl font-display font-bold text-operational">{totalTon.toFixed(2)} t</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
