import { describe, expect, it } from "vitest";
import {
  buildDiaryFromRdoPayload, buildRdoSuggestions, fallbackSuggestion, planMeters, equipmentIdleOnSite, buildBatchEntries, anchorsFrom, normalizeRestStatus, buildTimeEntries, APONT_PADRAO, climaToWorkStatus, describeSuggestion, isUsableRdo, previousMeter,
  type RdoHeader,
} from "./rdoDiarySuggestions";

const rdo = (over: Partial<RdoHeader>): RdoHeader => ({
  id: "r1", data: "2026-11-07", turno: "diurno", clima: "Trabalhou", status_validacao: "validado", tipo_rdo: "CAUQ",
  obra_nome: "2539", ogs_id: "g1", local: "RODOVIA SP-264", encarregado: "THIAGO", preenchido_por: "FRANCISCO ALVES", ...over,
});

describe("rdoDiarySuggestions", () => {
  it("lista TODOS os RDOs do mesmo dia (turnos/locais diferentes)", () => {
    const map = buildRdoSuggestions(
      [rdo({}), rdo({ id: "r2", turno: "noturno", local: "RODOVIA SP-280", preenchido_por: "WILLIAM SILVA" })],
      [{ rdo_id: "r1", frota: "bc66" }, { rdo_id: "r2", frota: "BC66 " }],
      new Map([["g1", "2539"]]),
    );
    const list = map.get("BC66")!.get("2026-11-07")!;
    expect(list.map(s => s.period)).toEqual(["diurno", "noturno"]);
    expect(list.map(s => s.local)).toEqual(["RODOVIA SP-264", "RODOVIA SP-280"]);
    expect(list[0].ogs).toBe("2539");
  });

  it("ignora rascunho, cancelado e RDO automático; não duplica frota repetida no mesmo RDO", () => {
    const map = buildRdoSuggestions(
      [rdo({ id: "a", status_validacao: "rascunho" }), rdo({ id: "b", tipo_rdo: "AUTOMATICO" }), rdo({ id: "c" })],
      [{ rdo_id: "a", frota: "X1" }, { rdo_id: "b", frota: "X1" }, { rdo_id: "c", frota: "X1" }, { rdo_id: "c", frota: "x1" }],
      new Map(),
    );
    expect(map.get("X1")!.get("2026-11-07")).toHaveLength(1);
    expect(isUsableRdo({ status_validacao: "Rascunho", tipo_rdo: "CAUQ" })).toBe(false);
  });

  it("mapeia clima do RDO para status do diário", () => {
    expect(climaToWorkStatus("Trabalhou")).toBe("Trabalhando");
    expect(climaToWorkStatus("Folga")).toBe("Folga");
    expect(climaToWorkStatus("Cancelou")).toBe("Cancelou");
    expect(climaToWorkStatus("Chuva")).toBeNull();
  });

  it("previousMeter usa o último final anterior ao dia/turno e detecta odômetro", () => {
    const rows = [
      { date: "2026-11-01", period: "noturno", meter_final: 5682, odometer_final: null, equipment_type: "Bobcat" },
      { date: "2026-11-23", period: "noturno", meter_final: 5737, odometer_final: null, equipment_type: "Bobcat" },
    ];
    expect(previousMeter(rows, "2026-11-04", "noturno")).toEqual({ kind: "hourmeter", value: 5682, equipmentType: "Bobcat" });
    expect(previousMeter(rows, "2026-10-01", "noturno").value).toBeNull();
    const km = previousMeter([{ date: "2026-11-01", period: "diurno", meter_final: null, odometer_final: 120 }], "2026-11-02", "diurno");
    expect(km).toMatchObject({ kind: "odometer", value: 120 });
  });

  it("dia sem RDO: sugestão parte do último local e payload registra que não houve RDO", () => {
    const s = fallbackSuggestion("bc66", "2026-11-02", { ogs: "2539", local: "RODOVIA SP-280" });
    expect(describeSuggestion(s)).toBe("sem RDO · último local conhecido: OGS 2539 · RODOVIA SP-280");
    const p = buildDiaryFromRdoPayload({
      suggestion: s, workStatus: "Disposição", period: "noturno", equipmentType: "Bobcat", meterKind: "hourmeter",
      meterInitial: 5682, meterFinal: 5682, companyId: "c", userId: "u", creatorName: "Anderson", createdOn: "26/11/2026",
    });
    expect(p).toMatchObject({ equipment_fleet: "BC66", ogs_number: "2539", work_status: "Disposição", status: "enviado" });
    expect(p.observations).toContain("Gerado sem RDO (conferido pelo gestor) por Anderson");
    expect(p.operator_name).toBeNull();
    const p2 = buildDiaryFromRdoPayload({
      suggestion: { ...s, ogs: "2540", local: "SP-270" }, workStatus: "Trabalhando", period: "noturno", equipmentType: "Bobcat",
      meterKind: "hourmeter", meterInitial: 1, meterFinal: 2, companyId: "c", userId: "u", creatorName: "A", createdOn: "x",
      operatorName: "TIAGO DE SOUSA", clientName: "MOTIVA",
    });
    expect(p2).toMatchObject({ ogs_number: "2540", location_address: "SP-270", operator_name: "TIAGO DE SOUSA", client_name: "MOTIVA" });
  });

  it("monta payload enviado, manual, com origem rastreável no observations", () => {
    const [s] = buildRdoSuggestions([rdo({ clima: "Cancelou" })], [{ rdo_id: "r1", frota: "BC66" }], new Map([["g1", "2539"]])).get("BC66")!.get("2026-11-07")!;
    const p = buildDiaryFromRdoPayload({
      suggestion: s, workStatus: "Cancelou", period: "diurno", equipmentType: "Bobcat", meterKind: "hourmeter",
      meterInitial: 5682, meterFinal: 5682, companyId: "c", userId: "u", creatorName: "Anderson", createdOn: "26/11/2026",
    });
    expect(p).toMatchObject({
      equipment_fleet: "BC66", date: "2026-11-07", period: "diurno", status: "enviado", is_auto: false,
      ogs_number: "2539", location_address: "RODOVIA SP-264", meter_initial: 5682, meter_final: 5682, company_id: "c", created_by: "u",
    });
    expect(p.observations).toContain("[CANCELOU: conforme RDO]");
    expect(p.observations).toContain("Gerado a partir do RDO de FRANCISCO ALVES por Anderson em 26/11/2026");
    expect(p).not.toHaveProperty("odometer_initial");
    expect(describeSuggestion(s)).toBe("turno diurno · OGS 2539 · RODOVIA SP-264 · apontador FRANCISCO ALVES · (Cancelou)");
  });

  it("rateia o intervalo de 50 h entre os dias trabalhados e encadeia os medidores", () => {
    const anchors = [
      { date: "2026-11-04", period: "noturno", initial: 5682, final: 5682 },
      { date: "2026-11-23", period: "noturno", initial: 5732, final: 5737 },
    ];
    const days = ["05", "06", "07", "08", "09"].map(d => ({ key: `2026-11-${d}|noturno`, date: `2026-11-${d}`, period: "noturno", working: d !== "08" }));
    const plan = planMeters(days, anchors);
    // 50 h / 4 dias trabalhados = 12,5; dia 08 (folga) parado
    expect(plan.get("2026-11-05|noturno")).toMatchObject({ ini: 5682, fin: 5694.5, hours: 12.5 });
    expect(plan.get("2026-11-08|noturno")).toMatchObject({ ini: 5719.5, fin: 5719.5, hours: 0 });
    expect(plan.get("2026-11-09|noturno")!.fin).toBe(5732);
    const total = [...plan.values()].reduce((a, p) => a + p.hours, 0);
    expect(total).toBe(50);
  });

  it("resto de arredondamento vai para o último dia; sem leitura posterior não inventa horas", () => {
    const a = [{ date: "2026-11-01", period: "noturno", initial: 100, final: 100 }, { date: "2026-11-10", period: "noturno", initial: 110, final: 110 }];
    const d = [1, 2, 3].map(n => ({ key: `k${n}`, date: `2026-11-0${n + 1}`, period: "noturno", working: true }));
    const p = planMeters(d, a);
    expect([p.get("k1")!.hours, p.get("k2")!.hours, p.get("k3")!.hours]).toEqual([3.3, 3.3, 3.4]);
    const tail = planMeters([{ key: "t", date: "2026-11-20", period: "noturno", working: true }], a);
    expect(tail.get("t")).toMatchObject({ ini: 110, fin: 110, note: "sem leitura posterior para ratear" });
  });

  it("buildBatchEntries cobre dias sem RDO, vários turnos e pula 2º RDO no mesmo turno", () => {
    const byDate = buildRdoSuggestions(
      [rdo({ id: "a", data: "2026-11-09", turno: "noturno" }), rdo({ id: "b", data: "2026-11-09", turno: "noturno", local: "X" }),
       rdo({ id: "c", data: "2026-11-07", turno: "diurno" }), rdo({ id: "d", data: "2026-11-07", turno: "noturno", clima: "Folga" })],
      ["a", "b", "c", "d"].map(id => ({ rdo_id: id, frota: "BC66" })), new Map()).get("BC66");
    const rows = [{ date: "2026-11-01", period: "noturno", meter_final: 1, odometer_final: null, ogs_number: "2539", location_address: "SP-280" }];
    const { entries, skipped } = buildBatchEntries("BC66", ["2026-11-03", "2026-11-07", "2026-11-09"], byDate, rows);
    // 07/11 (sáb): trabalhou no diurno → Folga do noturno não gera diário
    expect(entries.map(e => e.key)).toEqual(["2026-11-03|noturno", "2026-11-07|diurno", "2026-11-09|noturno"]);
    expect(entries[0]).toMatchObject({ status: "Disposição", working: false }); // 03/11 é terça: Disposição
    expect(entries[0].suggestion.noRdo).toBe(true);
    expect(skipped).toHaveLength(1);
    expect(anchorsFrom([{ ...rows[0], meter_initial: 1 }], "hourmeter")[0]).toMatchObject({ initial: 1, final: 1 });
  });

  it("dia sem trabalho: 1 diário só, no turno predominante; Folga só em fim de semana/feriado", () => {
    const byDate = buildRdoSuggestions(
      [rdo({ id: "a", data: "2026-11-09", turno: "diurno", clima: "Folga" }), rdo({ id: "b", data: "2026-11-09", turno: "noturno", clima: "Folga" }),
       rdo({ id: "c", data: "2026-11-08", turno: "diurno", clima: "Folga" }), rdo({ id: "d", data: "2026-11-08", turno: "noturno", clima: "Folga" }),
       rdo({ id: "e", data: "2026-11-10", turno: "noturno", clima: "Trabalhou" }), rdo({ id: "f", data: "2026-11-11", turno: "noturno", clima: "Trabalhou" }),
       rdo({ id: "g", data: "2026-11-12", turno: "diurno", clima: "Trabalhou" })],
      ["a", "b", "c", "d", "e", "f", "g"].map(id => ({ rdo_id: id, frota: "BC66" })), new Map()).get("BC66");
    const { entries } = buildBatchEntries("BC66", ["2026-11-08", "2026-11-09"], byDate, []);
    expect(entries.map(e => `${e.key}:${e.status}`)).toEqual(["2026-11-08|noturno:Folga", "2026-11-09|noturno:Disposição"]);
    expect(normalizeRestStatus("2026-11-03", "Folga")).toBe("Disposição");
    expect(normalizeRestStatus("2026-11-15", "Disposição")).toBe("Folga");
    expect(normalizeRestStatus("2026-11-20", "Cancelou")).toBe("Cancelou");
  });

  it("apontamento padrão: Check → Trabalhando com a duração do horímetro, virando a meia-noite", () => {
    expect(buildTimeEntries("noturno", 5, APONT_PADRAO)).toEqual([
      { start_time: "21:00:00", end_time: "21:30:00", activity: "Check e Preparação" },
      { start_time: "21:30:00", end_time: "02:30:00", activity: "Trabalhando" },
    ]);
    const d = buildTimeEntries("diurno", 3.5, { ...APONT_PADRAO, diurno: { start: "07:00", checkMin: 30, dispMin: 60 } });
    expect(d.map(r => `${r.start_time}-${r.end_time} ${r.activity}`)).toEqual([
      "07:00:00-07:30:00 Check e Preparação", "07:30:00-08:30:00 À Disposição", "08:30:00-12:00:00 Trabalhando"]);
    expect(buildTimeEntries("diurno", 0, APONT_PADRAO)).toHaveLength(1);
  });
});

describe("equipmentIdleOnSite", () => {
  it("obra Trabalhando com medidor parado vira Disposição", () => {
    expect(equipmentIdleOnSite("Trabalhando", { ini: 2631, fin: 2631, hours: 0 })).toBe(true);
  });
  it("com horas, sem leitura posterior ou fora de Trabalhando mantém", () => {
    expect(equipmentIdleOnSite("Trabalhando", { ini: 2631, fin: 2633, hours: 2 })).toBe(false);
    expect(equipmentIdleOnSite("Trabalhando", { ini: 2631, fin: 2631, hours: 0, note: "sem leitura posterior para ratear" })).toBe(false);
    expect(equipmentIdleOnSite("Trabalhando", { ini: null, fin: null, hours: 0, note: "sem medidor anterior" })).toBe(false);
    expect(equipmentIdleOnSite("Folga", { ini: 1, fin: 1, hours: 0 })).toBe(false);
  });
});
