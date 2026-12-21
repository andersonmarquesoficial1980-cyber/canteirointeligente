export const ADMIN_PERMISSION_ACTIONS = [
  { key: "view", label: "👁️ Ver" },
  { key: "create", label: "✏️ Criar" },
  { key: "edit", label: "📝 Editar" },
  { key: "delete", label: "🗑️ Excluir" },
  { key: "approve", label: "✅ Liberar/Aprovar" },
  { key: "manage", label: "⚙️ Gerenciar (total da seção)" },
] as const;

export const ADMIN_PANEL_SECTIONS = [
  "assinatura",
  "visao_equipamentos",
  "usuarios",
  "permissoes",
  "ogs",
  "materiais",
  "maquinas",
  "tipos_equipamento",
  "caminhoes",
  "funcionarios",
  "equipes",
  "laboratorios",
  "centros_custo",
  "encarregados",
  "engenheiros",
  "tipos_servico",
  "empresas_parceiras",
  "funcoes",
  "fornecedores",
  "terceirizados",
  "destinos",
  "emails",
  "sst",
  "notificacoes",
  "destinatarios_notif",
  "desbloquear",
  "tarifas_vt",
  "lixeira",
  "auditoria",
  "operadores_habilitados",
  "roles",
  "engenheiros_ogs",
  "encarregados_ogs",
  "abastecimento_config",
] as const;

export type AdminPanelSection = (typeof ADMIN_PANEL_SECTIONS)[number];

export const ADMIN_PANEL_SECTION_LABELS: Record<AdminPanelSection, string> = {
  assinatura: "Assinatura",
  visao_equipamentos: "Visão Unificada (Equipamentos)",
  usuarios: "Usuários",
  permissoes: "Permissões",
  ogs: "OGS / Obras",
  materiais: "Materiais",
  maquinas: "Frota (Equipamentos)",
  tipos_equipamento: "Tipos de Equipamento",
  caminhoes: "Frota (Carreteiros)",
  funcionarios: "Funcionários",
  equipes: "Equipes",
  laboratorios: "Laboratórios",
  centros_custo: "Centros de Custo",
  encarregados: "Encarregados de Obra",
  engenheiros: "Engenheiros de Obra",
  tipos_servico: "Tipos de Serviço",
  empresas_parceiras: "Empresas Parceiras",
  funcoes: "Funções",
  fornecedores: "Fornecedores",
  terceirizados: "Terceirizados",
  destinos: "Destinos (Carreteiro)",
  emails: "E-mails",
  sst: "SST Responsáveis",
  notificacoes: "Notificações",
  destinatarios_notif: "Destinatários Push",
  desbloquear: "Desbloquear Lançamentos",
  tarifas_vt: "Tarifas de VT",
  lixeira: "Lixeira (30 dias)",
  auditoria: "Log de Auditoria",
  operadores_habilitados: "Cadastros do Sistema",
  roles: "Admin Roles",
  engenheiros_ogs: "Engenheiros por OGS",
  encarregados_ogs: "Encarregados por OGS",
  abastecimento_config: "Configurações de Abastecimento",
};

export const adminSectionResource = (section: string) => `admin_section.${section}`;

export const isAdminSectionResource = (resource: string) =>
  resource.startsWith("admin_section.");

export const sectionFromResource = (resource: string) =>
  resource.replace("admin_section.", "");

export const adminSectionLabel = (section: string) =>
  ADMIN_PANEL_SECTION_LABELS[section as AdminPanelSection] || section;

export const ADMIN_SECTION_GROUPS: Array<{
  key: string;
  label: string;
  sections: AdminPanelSection[];
}> = [
  {
    key: "geral",
    label: "Geral / Governança",
    sections: ["auditoria", "roles", "permissoes", "usuarios", "assinatura", "lixeira"],
  },
  {
    key: "rdo",
    label: "RDO / Obras",
    sections: ["ogs", "engenheiros_ogs", "encarregados_ogs", "tipos_servico", "laboratorios", "terceirizados", "desbloquear"],
  },
  {
    key: "frota",
    label: "Frota / Equipamentos",
    sections: ["visao_equipamentos", "maquinas", "tipos_equipamento", "operadores_habilitados", "caminhoes"],
  },
  {
    key: "pessoas",
    label: "Pessoas / RH",
    sections: ["funcionarios", "equipes", "funcoes", "centros_custo", "engenheiros", "encarregados", "tarifas_vt", "sst"],
  },
  {
    key: "suprimentos",
    label: "Suprimentos / Abastecimento",
    sections: ["materiais", "fornecedores", "destinos", "abastecimento_config"],
  },
  {
    key: "sistema",
    label: "Sistema / Comunicação",
    sections: ["notificacoes", "destinatarios_notif", "emails", "empresas_parceiras"],
  },
];

/** Seções que marcar aqui não basta: o Painel e o banco exigem mais do que a permissão de seção. */
export const ADMIN_SECTION_RESTRICTIONS: Partial<Record<AdminPanelSection, string>> = {
  roles: "só o dono da plataforma",
  usuarios: "consulta; Gerenciar libera resetar senha",
  permissoes: "acesso limitado; exige Gerenciar",
  abastecimento_config: "só administrador geral grava",
};

export const userPermKey = (section: string, action: string) => `${section}::${action}`;
export const userPermParse = (key: string) => {
  const [section, action] = key.split("::");
  return { section, action };
};

const isPanelSection = (section: string): section is AdminPanelSection =>
  (ADMIN_PANEL_SECTIONS as readonly string[]).includes(section);

interface PermissionRow {
  resource: string | null;
  action: string | null;
}

/** Converte linhas de permissão em chaves seção::ação ("all/manage" vira tudo). */
export function permissionKeys(rows: PermissionRow[]): string[] {
  const keys = new Set<string>();
  rows.forEach(({ resource, action }) => {
    if (!resource || !action) return;
    if (resource === "all" && action === "manage") {
      ADMIN_PANEL_SECTIONS.forEach((s) => ADMIN_PERMISSION_ACTIONS.forEach((a) => keys.add(userPermKey(s, a.key))));
      return;
    }
    if (!isAdminSectionResource(resource)) return;
    const section = sectionFromResource(resource);
    if (isPanelSection(section)) keys.add(userPermKey(section, action));
  });
  return Array.from(keys);
}

/** Permissões de um perfil rápido: o que o role define nas áreas do perfil + "ver" em todas elas. */
export function profilePermissionKeys(rows: PermissionRow[], sections: string[]): string[] {
  return Array.from(new Set([
    ...permissionKeys(rows).filter((k) => sections.includes(userPermParse(k).section)),
    ...sections.filter(isPanelSection).map((s) => userPermKey(s, "view")),
  ]));
}

export interface AccessDraft {
  sections: string[];
  permissions: string[];
}

/** Área marcada precisa de ao menos "ver"; área desmarcada perde as ações (senão o Painel ignora a escolha). */
export function setDraftSection(draft: AccessDraft, section: string, enabled: boolean): AccessDraft {
  const others = draft.sections.filter((s) => s !== section);
  return enabled
    ? { sections: [...others, section], permissions: Array.from(new Set([...draft.permissions, userPermKey(section, "view")])) }
    : { sections: others, permissions: draft.permissions.filter((k) => userPermParse(k).section !== section) };
}

/** Marca/desmarca ações mantendo a área visível em sincronia. */
export function setDraftActions(draft: AccessDraft, section: string, actions: string[], enabled: boolean): AccessDraft {
  const changed = actions.map((a) => userPermKey(section, a));
  // Sem "ver" não existe nenhuma outra ação na área.
  if (!enabled && actions.includes("view")) return setDraftSection(draft, section, false);
  if (!enabled) return { ...draft, permissions: draft.permissions.filter((k) => !changed.includes(k)) };
  return setDraftSection({ ...draft, permissions: Array.from(new Set([...draft.permissions, ...changed])) }, section, true);
}

/** Diferença a gravar. Só mexe em seções desta tela: permissões especiais do usuário são preservadas. */
export function diffUserPermissions(rows: PermissionRow[], desired: string[]) {
  const previous = new Set(
    rows
      .filter((r) => r.resource && r.action && isAdminSectionResource(r.resource) && isPanelSection(sectionFromResource(r.resource)))
      .map((r) => userPermKey(sectionFromResource(r.resource!), r.action!)),
  );
  const wanted = new Set(desired);
  return {
    toAdd: Array.from(wanted).filter((k) => !previous.has(k)),
    toRemove: Array.from(previous).filter((k) => !wanted.has(k)),
  };
}
