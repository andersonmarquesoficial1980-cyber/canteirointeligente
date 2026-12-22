import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ehMacarico } from "@/lib/macarico";
import { placaParaExibir } from "@/lib/placa";


export interface EquipamentoPatioEntry {
  id: string;
  categoria: string; // filtro de tipo
  frota: string;
  nome: string;
  tipo: string;
  status_patio: string;
  observacao: string;
}

interface Props {
  entries: EquipamentoPatioEntry[];
  onChange: (entries: EquipamentoPatioEntry[]) => void;
}

const STATUS_PATIO = ["Disposição", "Manutenção", "Inoperante"];

function labelFrota(m: any): string {
  return m?.centro_custo || m?.frota || "-";
}

function labelModelo(m: any): string {
  return [m?.marca || m?.tipo_veiculo, m?.modelo_completo || m?.nome]
    .filter(Boolean)
    .join(" ") || m?.nome || m?.tipo || "-";
}

function emptyEntry(): EquipamentoPatioEntry {
  return { id: crypto.randomUUID(), categoria: "", frota: "", nome: "", tipo: "", status_patio: "Disposição", observacao: "" };
}

export default function SectionEquipamentosPatio({ entries, onChange }: Props) {
  // Pátio: equipamentos que ficam na base, inclusive em manutenção (o hook padrão só traz "ativo").
  // O tipo vem do cadastro (equipamentos.tipo); não existe coluna "categoria" na tabela.
  const { data: maquinas = [] } = useQuery({
    queryKey: ["equipamentos_patio"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("equipamentos" as any)
        .select("*")
        .in("status", ["ativo", "Operando", "em_manutencao"])
        .order("frota");
      if (error) throw error;
      return ((data as any[]) || []).filter((m) => !ehMacarico({ tipo: m?.tipo }));
    },
    retry: 3,
    staleTime: 5 * 60 * 1000,
    refetchOnReconnect: true,
  });
  const tipos = Array.from(new Set((maquinas as any[]).map((m) => String(m?.tipo || "").trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, "pt-BR"));

  const update = (id: string, field: keyof EquipamentoPatioEntry, value: string) => {
    onChange(entries.map(e => {
      if (e.id !== id) return e;
      const updated = { ...e, [field]: value };
      if (field === "categoria") {
        // Ao trocar categoria, limpar frota selecionada
        updated.frota = "";
        updated.nome = "";
        updated.tipo = "";
      }
      if (field === "frota") {
        const maq = (maquinas as any[]).find((m: any) => m.frota === value);
        if (maq) { updated.nome = maq.nome || ""; updated.tipo = maq.tipo || ""; }
      }
      return updated;
    }));
  };

  const add = () => onChange([...entries, emptyEntry()]);
  const remove = (id: string) => onChange(entries.filter(e => e.id !== id));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Liste todos os equipamentos presentes na base hoje.</p>

      {entries.map((entry, idx) => (
        <div key={entry.id} className="rdo-card space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-primary">Equip. {idx + 1}</span>
            {entries.length > 1 && (
              <button type="button" onClick={() => remove(entry.id)} className="text-destructive p-1">
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Linha 1: Tipo de Equipamento (filtro) */}
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Tipo de Equipamento</span>
            <Select value={entry.categoria} onValueChange={v => { if (v) update(entry.id, "categoria", v); }}>
              <SelectTrigger className="bg-secondary border-border">
                <SelectValue placeholder="Selecione o tipo..." />
              </SelectTrigger>
              <SelectContent>
                {entry.categoria && !tipos.includes(entry.categoria) && <SelectItem value={entry.categoria}>{entry.categoria}</SelectItem>}
                {tipos.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Linha 2: Frota (filtrada pelo tipo) + Status */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Frota</span>
              <Select
                value={entry.frota}
                onValueChange={v => { if (v) update(entry.id, "frota", v); }}
                disabled={!entry.categoria}
              >
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue placeholder={entry.categoria ? "Selecione..." : "Escolha o tipo primeiro"} />
                </SelectTrigger>
                <SelectContent>
                  {/* Já lançado, mas fora da lista de hoje (mudou de situação ou de tipo no cadastro). */}
                  {entry.frota && !(maquinas as any[]).some((m) => m.frota === entry.frota && String(m.tipo || "").trim() === entry.categoria) && (
                    <SelectItem value={entry.frota}>{entry.frota}{entry.nome ? ` — ${entry.nome}` : ""}</SelectItem>
                  )}
                  {(maquinas as any[])
                    .filter((m: any) => String(m?.frota || "").trim() !== "" && (!entry.categoria || String(m.tipo || "").trim() === entry.categoria))
                    .map((m: any) => (
                      <SelectItem key={m.id} value={m.frota}>{labelFrota(m)}{placaParaExibir({ placa: m.placa, frota: m.frota, centro_custo: m.centro_custo }) ? ` (${placaParaExibir({ placa: m.placa, frota: m.frota, centro_custo: m.centro_custo })})` : ""} — {labelModelo(m)}{m.status === "em_manutencao" ? " · em manutenção" : ""}</SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Status</span>
              <Select value={entry.status_patio} onValueChange={v => update(entry.id, "status_patio", v)}>
                <SelectTrigger className="bg-secondary border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_PATIO.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {(entry.status_patio === "Manutenção" || entry.status_patio === "Inoperante") && (
            <div className="space-y-1">
              <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">
                {entry.status_patio === "Manutenção" ? "Motivo / Previsão de Liberação" : "Observação"}
              </span>
              <Input
                value={entry.observacao}
                onChange={e => update(entry.id, "observacao", e.target.value)}
                placeholder={entry.status_patio === "Manutenção" ? "Ex: Troca de pneu | Previsão: 22/05" : "Detalhe..."}
                className="bg-secondary border-border"
              />
            </div>
          )}

          {entry.frota && (
            <p className="text-xs text-muted-foreground">{[entry.tipo, entry.nome].filter(Boolean).join(" — ") || "-"}</p>
          )}
        </div>
      ))}

      <Button type="button" variant="outline" onClick={add} className="w-full gap-2">
        <Plus className="w-4 h-4" /> Adicionar Equipamento
      </Button>
    </div>
  );
}
