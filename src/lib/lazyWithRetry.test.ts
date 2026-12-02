import { describe, it, expect } from "vitest";
import { isStaleChunkError } from "@/components/ErrorBoundary";

describe("isStaleChunkError", () => {
  it("reconhece o erro do Safari com lazy sem módulo", () => {
    expect(isStaleChunkError(new Error("undefined is not an object (evaluating 'e._result.default')"))).toBe(true);
  });
  it("reconhece import dinâmico falho", () => {
    expect(isStaleChunkError(new Error("Failed to fetch dynamically imported module: x.js"))).toBe(true);
  });
  it("não confunde erro comum", () => {
    expect(isStaleChunkError(new Error("x is not a function"))).toBe(false);
  });
});
