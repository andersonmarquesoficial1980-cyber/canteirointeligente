/**
 * Catálogo único dos dashboards do WF Dashboards.
 * Fonte para o hub, para o guard de rotas e para a tela de permissões (dashboards_permitidos).
 */
import { HardHat, Wrench, Truck, Fuel, ClipboardList, ListChecks, Radar, ClipboardCheck, Layers, Users, Clock } from "lucide-react";

export interface DashOption {
  id: string;
  route: string;
  title: string;
  description: string;
  icon: any;
  color: string;
  tv?: boolean;
  badge?: string;
  /**
   * Dado sensível: só abre com concessão NOMINAL (id listado em dashboards_permitidos).
   * "Todos os dashboards" (null) não inclui itens restritos. O servidor aplica a mesma regra
   * (ver supabase/migrations/20261217200000_ponto_dashboard_leitura.sql).
   */
  restrito?: boolean;
}
export interface DashGroup { id: string; label: string; items: DashOption[] }

export const DASHBOARD_GROUPS: DashGroup[] = [
  {
    id: "obras",
    label: "Obras",
    items: [
      { id: "obras", route: "/dashboards/obras", title: "Obras & RDOs", description: "Obras ativas, andamento, RDOs e visão consolidada dos lançamentos no período.", icon: HardHat, color: "#6366f1", tv: true, badge: "Sala Exec." },
      { id: "rdo-tecnico", route: "/dashboards/rdo-tecnico", title: "RDO Técnico — Obra", description: "O que aconteceu na obra: dias trabalhados, produção, motivos de não produção, clima e usina.", icon: ClipboardList, color: "#0ea5e9" },
      { id: "rdo-tecnico-controle", route: "/dashboards/rdo-tecnico-controle", title: "Controle de Preenchimento RDO Técnico", description: "Quem lançou ou não o RDO e fila de validações dos apontadores.", icon: ListChecks, color: "#14b8a6" },
      { id: "fresagem", route: "/dashboards/fresagem", title: "Fresagem", description: "Produção das fresadoras por equipamento e por obra, espessuras e volumes, troca de bits, diesel e conferência RDO × diário.", icon: Layers, color: "#a16207" },
      { id: "central-operacoes", route: "/dashboards/central-operacoes", title: "Central de Operações", description: "Equipamentos, pessoas e obras em tempo real: quem está sem diário/RDO, onde e em qual status.", icon: Radar, color: "#ec4899", tv: true, badge: "Tempo real" },
    ],
  },
  {
    id: "frota",
    label: "Frota e Equipamentos",
    items: [
      { id: "frota", route: "/dashboards/frota", title: "Frota & Equipamentos", description: "Quadro de equipes (mover equipamentos), reunião de eficiência (status, terceiros, valores, exportação) e operação de hoje.", icon: Truck, color: "#10b981", tv: true },
      { id: "manutencao", route: "/dashboards/manutencao", title: "Manutenção", description: "Duas abas: OS e documentos (OS em aberto, críticas, documentos vencendo, inoperantes) e Disponibilidade e confiabilidade (MTBF, MTTR, falhas, tempo parado).", icon: Wrench, color: "#f97316", tv: true, badge: "Operacional" },
    ],
  },
  {
    id: "pessoas",
    label: "Pessoas",
    items: [
      { id: "pessoas", route: "/dashboards/pessoas", title: "Gestão de Pessoas", description: "Quadro de equipes, reunião de eficiência (função, equipe, status, férias/afastados, último apontamento) e operação de hoje.", icon: Users, color: "#8b5cf6", tv: true, badge: "Novo" },
      { id: "conferencia_ponto", route: "/dashboards/conferencia-ponto", title: "Conferência de Ponto", description: "HE por equipe (RDO do dia), liderança, pendências de vínculo e avisos de batidas, com detalhes por pessoa e data. Acesso concedido individualmente.", icon: Clock, color: "#7c3aed", restrito: true, badge: "Restrito" },
    ],
  },
  {
    id: "qualidade",
    label: "Checklists",
    items: [
      { id: "checklists", route: "/dashboards/checklists", title: "Checklists", description: "Todos os checklists do Workflux: pré-operação, Comboio, Área de Abastecimento e inspeções SST, com não conformidades.", icon: ClipboardCheck, color: "#06b6d4", badge: "Novo" },
    ],
  },
  {
    id: "abastecimento",
    label: "Abastecimento",
    items: [
      { id: "combustivel", route: "/dashboards/combustivel", title: "Combustível", description: "Entradas, saídas por origem, saldo do tanque, checklists, consumo por equipamento e OGS, fornecedores.", icon: Fuel, color: "#f59e0b", badge: "Novo" },
    ],
  },
];

export const DASHBOARD_IDS = DASHBOARD_GROUPS.flatMap((g) => g.items.map((i) => i.id));
export const DASHBOARD_PERM_ITEMS = DASHBOARD_GROUPS.flatMap((g) => g.items.map((i) => ({ id: i.id, label: `${g.label} — ${i.title}`, restrito: !!i.restrito })));
export const DASHBOARDS_RESTRITOS = new Set(DASHBOARD_GROUPS.flatMap((g) => g.items.filter((i) => i.restrito).map((i) => i.id)));

/** Marcado na tela de permissões: item restrito só conta se listado; "Todos" (null) cobre só os não restritos. */
export const dashboardMarcado = (id: string, lista: string[] | null) =>
  lista === null ? !DASHBOARDS_RESTRITOS.has(id) : lista.includes(id);

/** Nova lista ao marcar/desmarcar. Partindo de "Todos", vira lista explícita dos não restritos (sem conceder restritos). */
export function alternarDashboard(lista: string[] | null, id: string, marcado: boolean): string[] {
  const base = lista === null ? DASHBOARD_IDS.filter((x) => !DASHBOARDS_RESTRITOS.has(x)) : lista;
  const sem = base.filter((x) => x !== id);
  return marcado ? [...sem, id] : sem;
}
