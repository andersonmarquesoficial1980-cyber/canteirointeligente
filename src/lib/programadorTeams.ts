import { loadEquipesOcultas, equipeVisivel } from "@/lib/equipesOcultas";
type EmployeeTeam = { id: string; company_id?: string | null; equipe: string | null };
type EquipmentTeam = { company_id?: string | null; setor: string | null };
type Team = { id: string; nome: string; responsavel: string | null; ativa: boolean; responsavel_employee_id: string | null };

const key = (value?: string | null) => (value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Keep returned equipment in the master registry; remove it only from allocation views. */
export function excludeReturnedFleet<T extends { status?: string | null }>(fleet: readonly T[]): T[] {
  return fleet.filter(eq => key(eq.status) !== "devolvido");
}

/** Selector value is a UI sentinel, never a persisted team name. */
export function filterByTeamSelection<T>(rows: readonly T[], selected: string, teamOf: (row: T) => string | null | undefined): T[] {
  if (!selected) return [];
  if (selected === "__sem_equipe__") return rows.filter(row => !teamOf(row)?.trim());
  return rows.filter(row => key(teamOf(row)) === key(selected));
}

/** employees is the single master for both origins; Programador manages only own staff. */
export function programadorEmployeesQuery(client: any, companyId: string) {
  return client.from("employees")
    .select("id, name, matricula, role, equipe, status, company_id, centro_custo", { count: "exact" })
    .eq("company_id", companyId)
    .eq("origem", "PROPRIO")
    .order("name");
}

/** ci_equipes is the single team catalog (no company_id). The Programador boards use the
 * same rule as Gestão de Pessoas/Frotas: every active team not flagged `ocultar_operacao`
 * becomes a column, even when empty, so people/equipment can be allocated to it. */
export async function fetchTeamsForCompany(
  client: any, companyId: string,
  _people: readonly EmployeeTeam[] = [], _equipment: readonly EquipmentTeam[] = [],
): Promise<Team[]> {
  if (!companyId) throw new Error("Empresa não identificada");
  const { data, error } = await client.from("ci_equipes")
    .select("id,nome,responsavel,ativa,responsavel_employee_id")
    .eq("ativa", true).order("nome");
  if (error) throw error;
  if (!data) throw new Error("Catálogo de equipes indisponível");
  const ocultas = await loadEquipesOcultas();
  return (data as Team[]).filter(team => team.ativa && equipeVisivel(team.nome, ocultas));
}
