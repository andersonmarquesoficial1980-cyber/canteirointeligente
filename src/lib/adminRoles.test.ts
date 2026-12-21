import { describe, expect, it } from "vitest";
import {
  ADMIN_PANEL_SECTIONS,
  ADMIN_PERMISSION_ACTIONS,
  ADMIN_SECTION_GROUPS,
  diffUserPermissions,
  permissionKeys,
  profilePermissionKeys,
  setDraftActions,
  setDraftSection,
} from "./adminRoles";

describe("permissões do Admin Roles", () => {
  it("all/manage libera todas as áreas e ações", () => {
    expect(permissionKeys([{ resource: "all", action: "manage" }])).toHaveLength(
      ADMIN_PANEL_SECTIONS.length * ADMIN_PERMISSION_ACTIONS.length,
    );
  });

  it("toda área aparece em exatamente um grupo", () => {
    expect(ADMIN_SECTION_GROUPS.flatMap((g) => g.sections).sort()).toEqual([...ADMIN_PANEL_SECTIONS].sort());
  });

  it("perfil rápido leva as permissões do role só nas áreas do perfil e 'ver' nas demais", () => {
    const rows = [
      { resource: "admin_section.ogs", action: "manage" },
      { resource: "admin_section.auditoria", action: "view" },
    ];
    expect(profilePermissionKeys(rows, ["ogs", "tipos_servico"]).sort()).toEqual([
      "ogs::manage", "ogs::view", "tipos_servico::view",
    ]);
  });

  it("marcar área dá 'ver'; desmarcar tira as ações dela", () => {
    const on = setDraftSection({ sections: [], permissions: [] }, "ogs", true);
    expect(on).toEqual({ sections: ["ogs"], permissions: ["ogs::view"] });
    const edit = setDraftActions(on, "ogs", ["edit"], true);
    expect(setDraftSection(edit, "ogs", false)).toEqual({ sections: [], permissions: [] });
  });

  it("marcar uma ação mostra a área e tirar 'ver' a esconde", () => {
    const on = setDraftActions({ sections: [], permissions: [] }, "maquinas", ["edit"], true);
    expect(on.sections).toEqual(["maquinas"]);
    expect(on.permissions.sort()).toEqual(["maquinas::edit", "maquinas::view"]);
    expect(setDraftActions(on, "maquinas", ["view"], false)).toEqual({ sections: [], permissions: [] });
  });

  it("preserva permissões especiais que a tela não mostra", () => {
    const rows = [
      { resource: "admin_section.abastecimento_lancamentos", action: "edit" },
      { resource: "admin_section.ogs", action: "view" },
    ];
    expect(diffUserPermissions(rows, ["materiais::view"])).toEqual({ toAdd: ["materiais::view"], toRemove: ["ogs::view"] });
  });
});
