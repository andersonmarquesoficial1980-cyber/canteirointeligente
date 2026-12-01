import { describe, expect, it } from "vitest";
import { isFuelGestor } from "./fuelGestor";
describe("isFuelGestor", () => {
  it("admin por perfil/role", () => { expect(isFuelGestor({ perfil: "Administrador" })).toBe(true); expect(isFuelGestor({ role: "superadmin" })).toBe(true); });
  it("role de abastecimento", () => expect(isFuelGestor({ roleNames: ["Gestor Abastecimento"] })).toBe(true));
  it("permissão manage em abastecimentos", () => expect(isFuelGestor({ permissions: [{ resource: "abastecimentos", action: "manage" }] })).toBe(true));
  it("operador (view/create) NÃO é gestor", () => {
    expect(isFuelGestor({ role: "user", perfil: "Operador", permissions: [{ resource: "abastecimentos", action: "view" }, { resource: "abastecimentos", action: "create" }] })).toBe(false);
    expect(isFuelGestor({})).toBe(false);
  });
});
