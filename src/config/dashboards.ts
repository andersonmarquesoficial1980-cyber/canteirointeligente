/**
 * Catálogo único dos dashboards do WF Dashboards.
 * Fonte para o hub, para o guard de rotas e para a tela de permissões (dashboards_permitidos).
 */
import { HardHat, Wrench, Truck, Gauge, Fuel, ClipboardList, ListChecks, Radar, Car, ClipboardCheck } from "lucide-react";

export interface DashOption {
  id: string;
  route: string;
  title: string;
  description: string;
  icon: any;
  color: string;
  tv?: boolean;
  badge?: string;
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
      { id: "central-operacoes", route: "/dashboards/central-operacoes", title: "Central de Operações", description: "Equipamentos, pessoas e obras em tempo real: quem está sem diário/RDO, onde e em qual status.", icon: Radar, color: "#ec4899", tv: true, badge: "Tempo real" },
    ],
  },
  {
    id: "frota",
    label: "Frota e Equipamentos",
    items: [
      { id: "frota", route: "/dashboards/frota", title: "Frota & Equipamentos", description: "Status em tempo real, equipamentos mais utilizados, diários lançados e abastecimento do dia.", icon: Truck, color: "#10b981", tv: true },
      { id: "manutencao", route: "/dashboards/manutencao", title: "Manutenção", description: "OS em aberto, prioridades críticas, documentos vencidos/vencendo e equipamentos inoperantes.", icon: Wrench, color: "#f97316", tv: true, badge: "Operacional" },
      { id: "confiabilidade", route: "/dashboards/confiabilidade", title: "Disponibilidade e Confiabilidade", description: "Disponibilidade operacional, MTBF, MTTR, falhas, tempo parado e produção × disponibilidade.", icon: Gauge, color: "#8b5cf6", tv: true },
      { id: "gestao-frotas", route: "/dashboards/gestao-frotas", title: "Gestão de Frotas — Equipe / Tipo", description: "Frota consolidada por equipe e por tipo de equipamento.", icon: Car, color: "#3b82f6" },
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
export const DASHBOARD_PERM_ITEMS = DASHBOARD_GROUPS.flatMap((g) => g.items.map((i) => ({ id: i.id, label: `${g.label} — ${i.title}` })));
