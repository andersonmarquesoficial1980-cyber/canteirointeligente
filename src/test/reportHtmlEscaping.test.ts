import { describe, expect, it } from "vitest";
import { buildCarretaEmailReport, buildComboioEmailReport } from "@/lib/buildEquipmentEmailReport";

const base = {
  fleet: "CM-012",
  prancha: "PR-03",
  date: "2026-12-16",
  turno: "Diurno",
  odometerInitial: "1000",
  odometerFinal: "1250",
  ogsData: [],
};

describe("relatórios HTML — escape de dados do usuário", () => {
  it("dados normais (acentos, números) saem inalterados", () => {
    const html = buildCarretaEmailReport({
      ...base,
      operator: "João Conceição",
      observations: "Pneu traseiro trocado na obra",
      timeEntries: [],
    });
    expect(html).toContain("João Conceição");
    expect(html).toContain("Pneu traseiro trocado na obra");
    expect(html).toContain("CM-012");
    expect(html).toContain("<h1>"); // markup próprio do relatório continua HTML
  });

  it("texto malicioso vira texto, não HTML executável", () => {
    const payload = '<img src=x onerror="alert(document.cookie)">';
    const html = buildCarretaEmailReport({
      ...base,
      operator: payload,
      observations: "<script>alert(1)</script>",
      timeEntries: [],
    });
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(document.cookie)&quot;&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("comboio também escapa observações e frota", () => {
    const html = buildComboioEmailReport({
      fleet: "<b>X</b>",
      date: "2026-12-16",
      operator: "Ana",
      turno: "Noturno",
      odometerInitial: "0",
      odometerFinal: "0",
      saldoInicial: "0",
      fornecedor: "Posto",
      entries: [],
      observations: "<iframe src=//mal>",
      ogsData: [],
    });
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("<b>X</b>");
    expect(html).toContain("&lt;iframe src=//mal&gt;");
  });
});
