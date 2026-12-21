import { beforeEach, describe, expect, it, vi } from "vitest";

const recarregar = async () => { vi.resetModules(); return import("./navMemory"); };
const irPara = (idx: number, key: string, path: string) => window.history.replaceState({ idx, key }, "", path);

describe("navMemory após recarregar a página", () => {
  beforeEach(() => sessionStorage.clear());

  it("relê do sessionStorage os valores do mesmo passo", async () => {
    irPara(1, "k1", "/programador");
    let m = await recarregar();
    const passo = m.entrarNoPasso({ key: "k1", path: "/programador", url: "/programador", tipo: "PUSH" })!;
    m.guardarValor(passo, "busca", "joão");
    m = await recarregar();
    expect(m.entrarNoPasso({ key: "k1", path: "/programador", url: "/programador", tipo: "POP" })!.valores).toEqual({ busca: "joão" });
  });

  it("não reaproveita valores de outro passo que ocupou a mesma posição", async () => {
    irPara(1, "k1", "/programador");
    const m = await recarregar();
    m.guardarValor(m.entrarNoPasso({ key: "k1", path: "/programador", url: "/programador", tipo: "PUSH" })!, "busca", "x");
    irPara(1, "k2", "/programador");
    expect(m.entrarNoPasso({ key: "k2", path: "/programador", url: "/programador", tipo: "PUSH" })!.valores).toEqual({});
  });

  it("calcula quantos passos faltam até a tela de origem", async () => {
    const m = await recarregar();
    ["/", "/relatorios", "/detalhe"].forEach((path, idx) => {
      irPara(idx, `k${idx}`, path);
      m.entrarNoPasso({ key: `k${idx}`, path, url: path, tipo: "PUSH" });
    });
    expect(m.passosAte("/relatorios?restore=1")).toBe(-1);
    expect(m.passosAte("/")).toBe(-2);
    expect(m.passosAte("/nao-visitada")).toBeNull();
  });
});
