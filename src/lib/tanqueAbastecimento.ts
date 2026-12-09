// Regras puras do módulo Tanque (WF Abastecimento) — testáveis sem tela.

const VEHICLE_PREFIXES = ["CM", "CC", "CP", "CE", "CB", "VT", "MCO", "BUS"];

/** Veículos medem em km (odômetro); máquinas em horas (horímetro). Mesma regra do lançamento de abastecimento. */
export function isVehicleFleet(frota: string): boolean {
  const f = (frota || "").toUpperCase();
  return VEHICLE_PREFIXES.some((p) => f.startsWith(p));
}

/** Número pt-BR → number. Vazio = null; inválido = NaN. */
export function parseLitros(v: string | number | null | undefined): number | null {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  // "1.500,5" e "1500,5" e "1500.5" → 1500.5
  const norm = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(norm);
  return Number.isFinite(n) ? n : NaN;
}

export interface OgsOption { value: string; label: string }

/** Opções de OGS (mesmo valor gravado pelo lançamento de abastecimento: "num" ou "num | endereço"). */
export function buildOgsOptions(ogsData: { ogs_number: string | null; client_name?: string | null; location_address?: string | null }[]): OgsOption[] {
  const options: OgsOption[] = [];
  const seen = new Set<string>();
  const sorted = [...ogsData].sort((a, b) => {
    if (a.ogs_number === "000") return -1;
    if (b.ogs_number === "000") return 1;
    return (parseInt(b.ogs_number || "0") || 0) - (parseInt(a.ogs_number || "0") || 0);
  });
  for (const o of sorted) {
    if (!o.ogs_number) continue;
    const addrs = o.location_address ? o.location_address.split(";").map((s) => s.trim()).filter(Boolean) : [];
    if (addrs.length === 0) {
      if (!seen.has(o.ogs_number)) { seen.add(o.ogs_number); options.push({ value: o.ogs_number, label: `${o.ogs_number} — ${o.client_name || ""}` }); }
    } else {
      for (const addr of addrs) {
        const key = `${o.ogs_number}|${addr}`;
        if (!seen.has(key)) { seen.add(key); options.push({ value: `${o.ogs_number} | ${addr}`, label: `${o.ogs_number} — ${o.client_name || ""} — ${addr}` }); }
      }
    }
  }
  return options;
}

export interface SaidaInput {
  companyId: string;
  userId: string;
  tanqueId: string;
  data: string;
  hora: string;
  litros: number;
  medidor: number | null;
  ogs: string;
  lubrificador: string;
  encarregado: string;
  observacao?: string;
}

/** Saída do Tanque → linha de `abastecimentos` (fonte 'tanque'), sincronizável com o Diário por frota+data. */
export function buildSaidaTanqueRow(i: SaidaInput, equip: { frota: string; tipo?: string | null }) {
  const veic = isVehicleFleet(equip.frota);
  return {
    company_id: i.companyId, created_by: i.userId, fonte: "tanque", tanque_id: i.tanqueId,
    data: i.data, hora: i.hora || null,
    equipment_fleet: equip.frota, equipment_type: equip.tipo || null,
    litros: i.litros,
    horimetro: !veic ? i.medidor : null,
    km_odometro: veic ? i.medidor : null,
    ogs: i.ogs || null, lubrificador: i.lubrificador || null, autorizado_por: i.encarregado || null,
    observacao: i.observacao || null,
  };
}

/** Saída para terceiros → `abastecimentos` (fonte 'terceiros'). A frota recebe prefixo para não se misturar à frota própria. */
export function buildSaidaTerceirosRow(i: SaidaInput, t: { placa: string; modelo: string; empresa?: string }) {
  const placa = t.placa.trim().toUpperCase();
  return {
    company_id: i.companyId, created_by: i.userId, fonte: "terceiros", tanque_id: i.tanqueId,
    data: i.data, hora: i.hora || null,
    equipment_fleet: `TERC ${placa}`, equipment_type: t.modelo.trim() || null,
    terceiro_placa: placa, terceiro_modelo: t.modelo.trim() || null,
    terceiro_empresa: (t.empresa ?? "").trim() || null,
    litros: i.litros, km_odometro: i.medidor,
    ogs: i.ogs || null, lubrificador: i.lubrificador || null, autorizado_por: i.encarregado || null,
    observacao: i.observacao || null,
  };
}

/** Terceiros abastecido pelo COMBOIO: sai do saldo do comboio (não tem tanque_id, então não mexe no saldo do tanque). */
export function buildSaidaTerceirosComboioRow(
  i: Omit<SaidaInput, "tanqueId">,
  t: { placa: string; modelo: string; empresa?: string; comboioFleet: string; motorista?: string | null },
) {
  const { tanque_id: _t, ...row } = buildSaidaTerceirosRow({ ...i, tanqueId: "" }, t) as any;
  return { ...row, comboio_fleet: t.comboioFleet, motorista_comboio: t.motorista || null };
}

/** Total da nota = litros × valor unitário (null se faltar valor). */
export function totalNota(litros: number | null, valorUnit: number | null): number | null {
  if (litros == null || valorUnit == null || !Number.isFinite(litros) || !Number.isFinite(valorUnit)) return null;
  return Math.round(litros * valorUnit * 100) / 100;
}
