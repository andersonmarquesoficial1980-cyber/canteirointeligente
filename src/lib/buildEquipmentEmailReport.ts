import type { ComboioRefuelEntry } from "@/components/equipment/ComboioRefuelingSection";
import type { TimeEntry } from "@/components/equipment/TimeEntriesSection";
import { escapeHtml } from "@/lib/escapeHtml";

const STYLE = `
body{font-family:Inter,system-ui,Arial,sans-serif;margin:0;padding:20px;color:#333;background:#F2F6F9}
h1{color:#092239;border-bottom:3px solid #006C88;padding-bottom:8px;font-size:20px}
h2{color:#092239;margin-top:24px;font-size:16px}
table{width:100%;border-collapse:collapse;margin:12px 0}
th,td{border:1px solid #C5D5DE;padding:8px 12px;text-align:left;font-size:13px}
th{background:#006C88;color:#fff;font-weight:600}
tr:nth-child(even){background:#E9F6F9}
.summary-box{background:#E9F6F9;border:2px solid #006C88;border-radius:8px;padding:16px;margin:16px 0}
.summary-grid{display:flex;gap:20px;flex-wrap:wrap}
.summary-item{text-align:center;flex:1;min-width:100px}
.summary-item .label{font-size:11px;color:#666;text-transform:uppercase;font-weight:600}
.summary-item .value{font-size:22px;font-weight:800;color:#001e50}
.badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600}
.badge-green{background:#dcfce7;color:#166534}
.badge-red{background:#fee2e2;color:#991b1b}
.footer{margin-top:30px;font-size:11px;color:#999;text-align:center;border-top:1px solid #ddd;padding-top:12px}
`;

const fmtDate = (d: string) => {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
};

const fmtNum = (v: number) => v.toLocaleString("pt-BR");

type OgsReferenceItem = {
  ogs_number: string | null;
  location_address: string | null;
};

type OgsLookupMap = Record<string, string[]>;

const BASE_OGS = { num: "BASE", addr: "PÁTIO CENTRAL / OFICINA" };
const EMPTY_OGS = { num: "—", addr: "—" };

const getLocationAddresses = (locationAddress: string | null | undefined): string[] =>
  (locationAddress || "")
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);

const buildOgsLookupMap = (ogsData: OgsReferenceItem[] = []): OgsLookupMap => {
  const map: OgsLookupMap = {};

  ogsData.forEach((row) => {
    const num = row.ogs_number?.trim();
    if (!num) return;

    const addresses = getLocationAddresses(row.location_address);
    if (!map[num]) map[num] = [];

    addresses.forEach((address) => {
      if (!map[num].includes(address)) map[num].push(address);
    });
  });

  return map;
};

const extractOgsNumber = (raw: string | null | undefined): string => {
  if (!raw) return "";
  const normalized = raw.trim();
  if (!normalized || normalized === "—") return "";

  if (normalized.toUpperCase().includes("BASE")) return "BASE";

  if (normalized.includes("|")) {
    return normalized.split("|")[0]?.trim() || "";
  }

  const sep = normalized.indexOf(" — ");
  if (sep > -1) return normalized.substring(0, sep).trim();

  return normalized;
};

const extractAddressFromRaw = (raw: string | null | undefined): string => {
  if (!raw) return "";
  const normalized = raw.trim();
  if (!normalized || normalized === "—") return "";

  if (normalized.toUpperCase().includes("BASE")) return BASE_OGS.addr;

  if (normalized.includes("|")) {
    const parts = normalized.split("|");
    return parts.slice(1).join("|").trim();
  }

  const sep = normalized.indexOf(" — ");
  if (sep > -1) return normalized.substring(sep + 3).trim();

  return "";
};

const resolveOgs = (raw: string | null | undefined, ogsLookup: OgsLookupMap): { num: string; addr: string } => {
  const num = extractOgsNumber(raw);
  if (!num) return EMPTY_OGS;
  if (num === "BASE") return BASE_OGS;

  const addressFromRaw = extractAddressFromRaw(raw);
  if (addressFromRaw) return { num, addr: addressFromRaw };

  const addresses = ogsLookup[num] || [];
  return {
    num,
    addr: addresses[0] || "—",
  };
};

/* ═══════════════════════════════════════════════════════
   COMBOIO — Relatório de Abastecimento por e-mail
   ═══════════════════════════════════════════════════════ */
export function buildComboioEmailReport(params: {
  fleet: string;
  date: string;
  operator: string;
  turno: string;
  odometerInitial: string;
  odometerFinal: string;
  saldoInicial: string;
  fornecedor: string;
  entries: ComboioRefuelEntry[];
  observations: string;
  ogsData?: OgsReferenceItem[];
}): string {
  const {
    fleet, date, operator, turno,
    odometerInitial, odometerFinal,
    saldoInicial, entries, observations, ogsData,
  } = params;

  const ogsLookup = buildOgsLookupMap(ogsData);
  const validEntries = entries.filter((e) => e.fleetFueled);
  const totalAbastecido = validEntries.reduce((s, e) => s + (Number(e.litersFueled) || 0), 0);
  const saldoIni = Number(saldoInicial) || 0;
  const saldoFinal = saldoIni - totalAbastecido;
  const kmIni = Number(odometerInitial) || 0;
  const kmFin = Number(odometerFinal) || 0;
  const kmRodado = kmFin - kmIni;

  let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${STYLE}</style></head><body>`;
  html += `<h1>🛢️ Relatório Diário de Comboio — Abastecimento</h1>`;

  html += `<div class="summary-box"><div class="summary-grid">
    <div class="summary-item"><div class="label">Comboio</div><div class="value" style="font-size:16px">${escapeHtml(fleet || "—")}</div></div>
    <div class="summary-item"><div class="label">Data</div><div class="value" style="font-size:16px">${escapeHtml(fmtDate(date))}</div></div>
    <div class="summary-item"><div class="label">Operador</div><div class="value" style="font-size:14px">${escapeHtml(operator || "—")}</div></div>
    <div class="summary-item"><div class="label">Turno</div><div class="value" style="font-size:14px">${escapeHtml(turno || "—")}</div></div>
  </div></div>`;

  html += `<div class="summary-box"><div class="summary-grid">
    <div class="summary-item"><div class="label">KM Inicial</div><div class="value" style="font-size:16px">${escapeHtml(kmIni > 0 ? fmtNum(kmIni) : "—")}</div></div>
    <div class="summary-item"><div class="label">KM Final</div><div class="value" style="font-size:16px">${escapeHtml(kmFin > 0 ? fmtNum(kmFin) : "—")}</div></div>
    <div class="summary-item"><div class="label">KM Percorrido</div><div class="value" style="font-size:16px;color:#0047ab">${escapeHtml(kmRodado > 0 ? fmtNum(kmRodado) : "—")}</div></div>
    <div class="summary-item"><div class="label">Total Abastecido</div><div class="value" style="color:#dc2626">${escapeHtml(fmtNum(totalAbastecido))} L</div></div>
    <div class="summary-item"><div class="label">Saldo Final</div><div class="value" style="color:${saldoFinal < 0 ? "#dc2626" : "#166534"}">${escapeHtml(fmtNum(saldoFinal))} L</div></div>
  </div></div>`;

  if (validEntries.length > 0) {
    html += `<h2>📋 Tabela de Atendimento (${escapeHtml(validEntries.length)})</h2>`;
    html += `<table><tr><th>Data</th><th>Prefixo</th><th>Equipamento Abastecido</th><th>Litros</th><th>Medição (H/KM)</th><th>Nº OGS</th><th>Endereço / Local</th><th>Serviços</th></tr>`;
    validEntries.forEach((e) => {
      const services: string[] = [];
      if (e.isLubricated) services.push("Lubrificação");
      if (e.isWashed) services.push("Lavagem");
      const ogs = resolveOgs(e.ogsDestination, ogsLookup);
      html += `<tr>
        <td>${escapeHtml(fmtDate(date))}</td>
        <td><strong>${escapeHtml(fleet)}</strong></td>
        <td><strong>${escapeHtml(e.fleetFueled)}</strong></td>
        <td>${escapeHtml(e.litersFueled ? fmtNum(Number(e.litersFueled)) : "—")}</td>
        <td>${escapeHtml(e.equipmentMeter ? fmtNum(Number(e.equipmentMeter)) : "—")}</td>
        <td><strong>${escapeHtml(ogs.num)}</strong></td>
        <td>${escapeHtml(ogs.addr)}</td>
        <td>${escapeHtml(services.length > 0 ? services.join(", ") : "—")}</td>
      </tr>`;
    });
    html += `<tr style="background:#dbeafe;font-weight:700">
      <td colspan="3">TOTAL</td>
      <td>${escapeHtml(fmtNum(totalAbastecido))} L</td>
      <td colspan="4"></td>
    </tr></table>`;
  }

  if (observations) {
    html += `<h2>📝 Observações</h2><p>${escapeHtml(observations)}</p>`;
  }

  html += `<div class="footer">Documento gerado automaticamente pelo sistema Workflux — ${escapeHtml(new Date().toLocaleString("pt-BR"))}</div>`;
  html += `</body></html>`;
  return html;
}

/* ═══════════════════════════════════════════════════════
   CARRETA — Relatório de Transporte por e-mail
   ═══════════════════════════════════════════════════════ */
export function buildCarretaEmailReport(params: {
  fleet: string;
  prancha: string;
  date: string;
  operator: string;
  turno: string;
  odometerInitial: string;
  odometerFinal: string;
  timeEntries: TimeEntry[];
  observations: string;
  ogsData?: OgsReferenceItem[];
}): string {
  const {
    fleet, prancha, date, operator, turno,
    odometerInitial, odometerFinal, timeEntries, observations, ogsData,
  } = params;

  const ogsLookup = buildOgsLookupMap(ogsData);
  const validEntries = timeEntries.filter((t) => t.startTime && t.activity);
  const kmIni = Number(odometerInitial) || 0;
  const kmFin = Number(odometerFinal) || 0;
  const kmRodado = kmFin - kmIni;

  let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${STYLE}</style></head><body>`;
  html += `<h1>🚛 Relatório Diário de Carreta — Transporte de Equipamentos</h1>`;

  html += `<div class="summary-box"><div class="summary-grid">
    <div class="summary-item"><div class="label">Cavalo Mecânico</div><div class="value" style="font-size:16px">${escapeHtml(fleet || "—")}</div></div>
    <div class="summary-item"><div class="label">Prancha</div><div class="value" style="font-size:16px">${escapeHtml(prancha || "—")}</div></div>
    <div class="summary-item"><div class="label">Data</div><div class="value" style="font-size:16px">${escapeHtml(fmtDate(date))}</div></div>
    <div class="summary-item"><div class="label">Operador</div><div class="value" style="font-size:14px">${escapeHtml(operator || "—")}</div></div>
    <div class="summary-item"><div class="label">Turno</div><div class="value" style="font-size:14px">${escapeHtml(turno || "—")}</div></div>
  </div></div>`;

  html += `<div class="summary-box"><div class="summary-grid">
    <div class="summary-item"><div class="label">KM Inicial</div><div class="value" style="font-size:16px">${escapeHtml(kmIni > 0 ? fmtNum(kmIni) : "—")}</div></div>
    <div class="summary-item"><div class="label">KM Final</div><div class="value" style="font-size:16px">${escapeHtml(kmFin > 0 ? fmtNum(kmFin) : "—")}</div></div>
    <div class="summary-item"><div class="label">KM Percorrido</div><div class="value" style="font-size:16px;color:#0047ab">${escapeHtml(kmRodado > 0 ? fmtNum(kmRodado) : "—")}</div></div>
  </div></div>`;

  if (validEntries.length > 0) {
    html += `<h2>📋 Apontamento de Horas (${escapeHtml(validEntries.length)})</h2>`;
    html += `<table><tr><th>Data</th><th>Prefixo</th><th>Equip. 01</th><th>Equip. 02</th><th>Equip. 03</th><th>Nº OGS (Origem)</th><th>Endereço (Origem)</th><th>Nº OGS (Destino)</th><th>Endereço (Destino)</th><th>Horário</th><th>Observações</th></tr>`;
    validEntries.forEach((t) => {
      const eq1 = t.transportEquip1 === "Outro" ? t.transportEquip1Custom : t.transportEquip1;
      const eq2 = t.transportEquip2 === "Outro" ? t.transportEquip2Custom : t.transportEquip2;
      const eq3 = t.transportEquip3 === "Outro" ? t.transportEquip3Custom : t.transportEquip3;

      const orig = resolveOgs(t.origin, ogsLookup);
      const dest = resolveOgs(t.destination, ogsLookup);
      const origAddr = t.originKm ? `${orig.addr} (KM ${t.originKm})` : orig.addr;
      const destAddr = t.destinationKm ? `${dest.addr} (KM ${t.destinationKm})` : dest.addr;

      const obsParts: string[] = [];
      if (t.activity && t.activity !== "Transporte") obsParts.push(t.activity);
      if (t.destination === "BASE / PÁTIO CENTRAL" && t.returnReason) {
        obsParts.push(t.returnReason);
        if (t.returnReason === "Manutenção / Oficina" && t.returnDetails) obsParts.push(t.returnDetails);
      }
      if (t.origin === t.destination && t.transportInternalDetails) obsParts.push(`Trecho: ${t.transportInternalDetails}`);
      if (t.activity === "Manutenção" && t.maintenanceDetails) obsParts.push(t.maintenanceDetails);
      if (t.transportObs) obsParts.push(t.transportObs);

      html += `<tr>
        <td>${escapeHtml(fmtDate(date))}</td>
        <td><strong>${escapeHtml(fleet)}</strong></td>
        <td>${escapeHtml(eq1 || "—")}</td>
        <td>${escapeHtml(eq2 || "—")}</td>
        <td>${escapeHtml(eq3 || "—")}</td>
        <td><strong>${escapeHtml(orig.num)}</strong></td>
        <td>${escapeHtml(origAddr)}</td>
        <td><strong>${escapeHtml(dest.num)}</strong></td>
        <td>${escapeHtml(destAddr)}</td>
        <td>${escapeHtml(t.startTime || "—")} — ${escapeHtml(t.endTime || "—")}</td>
        <td>${escapeHtml(obsParts.length > 0 ? obsParts.join(" | ") : "—")}</td>
      </tr>`;
    });
    html += `</table>`;

    const baseReturns = validEntries.filter(
      (t) => t.activity === "Transporte" && t.destination === "BASE / PÁTIO CENTRAL"
    );
    if (baseReturns.length > 0) {
      html += `<div class="summary-box" style="border-color:#dc2626;background:#fef2f2">
        <h2 style="margin-top:0;color:#991b1b">⚠️ Retornos à Base (${escapeHtml(baseReturns.length)})</h2>`;
      baseReturns.forEach((t) => {
        const origP = resolveOgs(t.origin, ogsLookup);
        const hasManut = t.returnReason?.includes("Manutenção");
        html += `<p>• <strong>${escapeHtml(origP.num)} (${escapeHtml(origP.addr)}) → BASE</strong> — ${hasManut ? '<span class="badge badge-red">Manutenção</span>' : '<span class="badge badge-green">Término de Obra</span>'} ${escapeHtml(t.returnDetails || "")}</p>`;
      });
      html += `</div>`;
    }
  }

  if (observations) {
    html += `<h2>📝 Observações</h2><p>${escapeHtml(observations)}</p>`;
  }

  html += `<div class="footer">Documento gerado automaticamente pelo sistema Workflux — ${escapeHtml(new Date().toLocaleString("pt-BR"))}</div>`;
  html += `</body></html>`;
  return html;
}
