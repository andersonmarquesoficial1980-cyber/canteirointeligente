import { describe, expect, it } from "vitest";
import { escapeHtml } from "@/lib/escapeHtml";

describe("escapeHtml", () => {
  it("neutraliza tags e atributos", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(escapeHtml("<script>alert('x')</script>")).toBe("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
  });
  it("escapa & primeiro (sem dupla conversão errada)", () => {
    expect(escapeHtml("A & B &lt;")).toBe("A &amp; B &amp;lt;");
  });
  it("aceita números e vazios", () => {
    expect(escapeHtml(12.5)).toBe("12.5");
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
    expect(escapeHtml("")).toBe("");
  });
});
