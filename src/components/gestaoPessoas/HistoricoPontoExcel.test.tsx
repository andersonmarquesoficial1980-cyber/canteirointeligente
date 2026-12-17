import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HistoricoPontoExcelPainel, ImportarSemanaExcel, useHistoricoPontoExcel } from "./HistoricoPontoExcel";
import type { ClienteLeitura } from "@/lib/pontoExcelConferencia";
import type { ClienteEscrita } from "@/lib/pontoExcelHistorico";

// Dados sintéticos.
const DIAS = [
  { id: "v1", matricula_key: "1", matricula: "1", data: "2026-12-01", nome: "PESSOA A", cargo: null, batidas: ["07:00", "11:00", "12:00", "18:00", null, null, null, null], he70_min: 120, he100_min: 0, noturno_min: 0, normais_min: 480, debito_min: 0, vigente: true },
  { id: "v2", matricula_key: "2", matricula: "2", data: "2026-12-02", nome: "PESSOA B", cargo: null, batidas: ["07:00", "17:00", null, null, null, null, null, null], he70_min: 60, he100_min: 0, noturno_min: 0, normais_min: 480, debito_min: 0, vigente: true },
];
const NOVA = { ...DIAS[1], id: "v9", vigente: false, he70_min: 180 };
const TABELAS: Record<string, unknown[]> = {
  ponto_dia_versoes: DIAS,
  ponto_dia_conflitos: [{ id: "c1", matricula_key: "2", data: "2026-12-02", versao_nova_id: "v9", status: "pendente" }],
  employees: [],
  rdo_diarios: [{ id: "r1", data: "2026-12-01", equipe: "Equipe Norte" }, { id: "r2", data: "2026-12-02", equipe: "Equipe Sul" }],
  rdo_efetivo: [{ rdo_id: "r1", employee_id: null, matricula: "1" }, { rdo_id: "r2", employee_id: null, matricula: "2" }],
};

function fakeSb() {
  const rpc = vi.fn();
  const sb = {
    rpc,
    from(t: string) {
      let ids: string[] | null = null;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "lte", "order"]) q[m] = () => q;
      q.in = (_c: string, v: string[]) => { ids = v; return q; };
      q.range = async () => ({ data: t === "ponto_dia_versoes" && ids ? [NOVA] : TABELAS[t], error: null });
      return q;
    },
  };
  return sb as unknown as ClienteLeitura & ClienteEscrita & { rpc: typeof rpc };
}

function Tela({ sb, podeGravar }: { sb: ReturnType<typeof fakeSb>; podeGravar: boolean }) {
  const h = useHistoricoPontoExcel({ sb, companyId: "c", inicio: "2026-12-01", fim: "2026-12-31", habilitado: true });
  return <HistoricoPontoExcelPainel estado={h.estado} conflitos={h.conflitos} inicio="2026-12-01" fim="2026-12-31" podeGravar={podeGravar} sb={sb} onAlterado={h.recarregar} />;
}

describe("HistoricoPontoExcel", () => {
  it("botão de importar: ativo para RH, desligado sem permissão ou com a função desligada", () => {
    const { unmount } = render(<ImportarSemanaExcel sb={fakeSb()} companyId="c" podeGravar onImportado={() => {}} />);
    expect(screen.getByRole("button", { name: "Importar semana (Excel)" })).toBeEnabled();
    unmount();
    const r2 = render(<ImportarSemanaExcel sb={fakeSb()} companyId="c" podeGravar={false} onImportado={() => {}} />);
    expect(screen.getByRole("button", { name: "Importar semana (Excel)" })).toBeDisabled();
    r2.unmount();
    render(<ImportarSemanaExcel sb={fakeSb()} companyId="c" podeGravar habilitado={false} onImportado={() => {}} />);
    expect(screen.getByRole("button", { name: /aguarda migração/ })).toBeDisabled();
  });

  it("consulta o mês pelos dias importados, com conflito fora do ranking", async () => {
    render(<Tela sb={fakeSb()} podeGravar={false} />);
    await waitFor(() => expect(screen.getByText(/Maior total no período: Equipe Norte/)).toBeInTheDocument());
    expect(screen.getByText(/Dias reenviados com valores diferentes \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/HE 70%: 1:00 → 3:00/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar nova" })).not.toBeInTheDocument();
  });

  it("decisão de conflito chama a função do banco com confirmação", async () => {
    const sb = fakeSb();
    sb.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    render(<Tela sb={sb} podeGravar />);
    const botao = await screen.findByRole("button", { name: "Usar nova" });
    fireEvent.click(botao); // cancelado no diálogo: nada é chamado
    expect(sb.rpc).not.toHaveBeenCalled();
    fireEvent.click(botao);
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith("fn_ponto_excel_resolver_conflito", { p_conflito_id: "c1", p_acao: "substituir", p_observacao: null }));
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});
