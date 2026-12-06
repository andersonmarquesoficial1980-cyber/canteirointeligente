// Fonte única da navegação do HUB (Home e barra lateral).
// Menu organizado por áreas (decisão do Anderson, 05/12/2026). Cada usuário continua vendo só os módulos liberados.
// It is intentionally decoupled from any database or Edge Function logic.

import { ClipboardList, Cog, Truck, Users, ShieldCheck, ListChecks, CalendarClock, FileCheck, Wrench, Fuel, BarChart3, LayoutDashboard, Car, UserCheck, Receipt, HardHat, FolderOpen, Calculator, LineChart, UtensilsCrossed, ClipboardCheck } from "lucide-react";

export const HUB_MODULES = [
  { id: "obras", label: "WF Obras", subtitle: "Diário de Obras", icon: ClipboardList, route: "/obras", adminOnly: false },
  { id: "equipamentos", label: "WF Equipamentos", subtitle: "Gestão de Equipamentos", icon: Cog, route: "/equipamentos", adminOnly: false },
  { id: "carreteiros", label: "WF Carreteiros", subtitle: "Logística de Materiais", icon: Truck, route: "/carreteiros", adminOnly: false },
  // rh: unificado em gestao-pessoas (ver /rh redirect no App.tsx)
  { id: "programador", label: "WF Programador", subtitle: "Equipes e Movimentações", icon: CalendarClock, route: "/programador", adminOnly: false },
  { id: "demandas", label: "WF Transporte & Logística", subtitle: "Gestão de Tarefas", icon: ListChecks, route: "/demandas", adminOnly: false },
  // WF Documentos foi migrado para dentro do WF SST → aba Integração
  // { id: "documentos", label: "WF Documentos", subtitle: "Documentos com IA", icon: FileCheck, route: "/documentos", adminOnly: false },
  { id: "checklist", label: "WF Checklist", subtitle: "Pré-operação antes de operar", icon: ClipboardCheck, route: "/checklist", adminOnly: false },
  { id: "manutencao", label: "WF Manutenção", subtitle: "OS & Documentos de Frotas", icon: Wrench, route: "/manutencao", adminOnly: false },
  { id: "abastecimento", label: "WF Abastecimento", subtitle: "Comboio, Posto e Shelbox", icon: Fuel, route: "/abastecimento", adminOnly: false },
  { id: "relatorios", label: "WF Relatórios", subtitle: "Relatórios por Equipamento", icon: BarChart3, route: "/relatorios", adminOnly: false },
  { id: "dashboards", label: "WF Dashboards", subtitle: "Painéis, TVs e indicadores", icon: LayoutDashboard, route: "/dashboards", adminOnly: false },
  { id: "gestao-frotas", label: "WF Gestão de Frotas", subtitle: "Veículos, máquinas e documentos", icon: Car, route: "/gestao-frotas", adminOnly: false },
  { id: "gestao-pessoas", label: "WF Gestão de Pessoas", subtitle: "Pessoas, ponto, VT e histórico", icon: UserCheck, route: "/gestao-pessoas", adminOnly: false },
  { id: "suprimentos", label: "WF Suprimentos", subtitle: "Fretes, Peças e Estoque", icon: Truck, route: "/suprimentos", adminOnly: false },
  { id: "medicoes", label: "WF Medições", subtitle: "Equipamentos terceirizados", icon: Receipt, route: "/medicoes", adminOnly: false },
  { id: "sst", label: "WF Segurança do Trabalho", subtitle: "Inspeções, checklists e Integração", icon: HardHat, route: "/sst", adminOnly: false },
  { id: "engenharia", label: "WF Engenharia", subtitle: "RDO Técnico e Validações", icon: HardHat, route: "/engenharia", adminOnly: false },
  { id: "encarregado", label: "WF Encarregado", subtitle: "Validação de RDO e Equipamentos", icon: HardHat, route: "/encarregado", adminOnly: false },
  { id: "orcamentos", label: "WF Orçamentos", subtitle: "Composição detalhada por obra", icon: Calculator, route: "/orcamentos", adminOnly: false },
  { id: "planejamento", label: "WF Planejamento", subtitle: "Planejado x Realizado e saldo", icon: LineChart, route: "/planejamento", adminOnly: false },
  { id: "refeicoes", label: "WF Refeições", subtitle: "Pedidos e entregas de marmitas", icon: UtensilsCrossed, route: "/refeicoes", adminOnly: false },
  { id: "admin", label: "Painel de Controle", subtitle: "Gestão e configurações", icon: ShieldCheck, route: "/admin/configuracoes", adminOnly: true },
] as const;

/** Áreas do menu, na ordem em que aparecem. Módulo fora de qualquer área cai em "Outros" (nada some). */
export const MENU_AREAS: { id: string; label: string; modulos: string[] }[] = [
  { id: "obras", label: "Obras", modulos: ["obras", "engenharia", "encarregado"] },
  { id: "equipamentos", label: "Equipamentos", modulos: ["equipamentos", "checklist", "manutencao", "gestao-frotas", "medicoes"] },
  { id: "abastecimento", label: "Central de Abastecimento", modulos: ["abastecimento"] },
  { id: "logistica", label: "Logística", modulos: ["carreteiros", "programador", "demandas", "suprimentos"] },
  { id: "pessoas", label: "Pessoas", modulos: ["gestao-pessoas", "sst", "refeicoes"] },
  { id: "gestao", label: "Gestão", modulos: ["relatorios", "dashboards", "orcamentos", "planejamento"] },
  { id: "admin", label: "Administração", modulos: ["admin"] },
];

/** Agrupa os módulos liberados por área, mantendo a ordem das áreas e omitindo áreas vazias. */
export function agruparPorArea<T extends { id: string }>(modules: readonly T[]): { id: string; label: string; modules: T[] }[] {
  const usados = new Set<string>();
  const grupos = MENU_AREAS.map((a) => {
    const lista = a.modulos.map((id) => modules.find((m) => m.id === id)).filter(Boolean) as T[];
    lista.forEach((m) => usados.add(m.id));
    return { id: a.id, label: a.label, modules: lista };
  }).filter((g) => g.modules.length > 0);
  const resto = modules.filter((m) => !usados.has(m.id));
  if (resto.length) grupos.push({ id: "outros", label: "Outros", modules: resto });
  return grupos;
}
