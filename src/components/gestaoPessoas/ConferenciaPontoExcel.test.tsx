import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ConferenciaPontoExcelPainel } from "./ConferenciaPontoExcel";
import { calcularRanking, indexarRdo, vincularEquipes, type LinhaPonto, type ResultadoLeitura } from "@/lib/pontoExcelConferencia";

// Dados sintéticos.
const linha = (mat: string, data: string, he70: number): LinhaPonto => ({
  linha: 2, data, nome: "PESSOA SINTETICA", cargo: "", matricula: mat, matriculaKey: mat,
  batidas: [420, 900, null, null, null, null, null, null], batidasTexto: ["07:00", "15:00", null, null, null, null, null, null], he70, he100: 0, noturno: 0, normais: 8, debito: 0,
});

function estadoPronto() {
  const linhas = [linha("1", "2026-12-07", 3), linha("2", "2026-12-07", 1), linha("9", "2026-12-08", 5)];
  const idx = indexarRdo([], [{ id: "a", data: "2026-12-07", equipe: "Equipe Alfa" }, { id: "b", data: "2026-12-07", equipe: "Equipe Beta" }],
    [{ rdo_id: "a", employee_id: null, matricula: "1" }, { rdo_id: "b", employee_id: null, matricula: "2" }]);
  const vinculadas = vincularEquipes(linhas, idx);
  const leitura: ResultadoLeitura = {
    linhaCabecalho: 1, colunasAusentesOpcionais: [], linhas, erros: [], duplicadas: [], foraDoPeriodo: 0,
    datasNoArquivo: { min: "2026-12-07", max: "2026-12-08" },
    alertas: [{ linha: 2, data: "2026-12-07", matricula: "1", nome: "PESSOA SINTETICA", tipo: "INTERVALO_CURTO", detalhe: "Sem intervalo registrado", severidade: "suspeita" }],
  };
  return { fase: "pronto" as const, arquivo: "sintetico.xlsx", leitura, vinculadas, ranking: calcularRanking(vinculadas, "2026-12-07", "2026-12-13"), efetivoSemChave: 0 };
}

describe("ConferenciaPontoExcelPainel", () => {
  it("não renderiza nada sem arquivo", () => {
    const { container } = render(<ConferenciaPontoExcelPainel estado={{ fase: "vazio" }} inicio="2026-12-07" fim="2026-12-13" onFechar={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("mostra ranking, aviso de liderança não confirmada e que nada é gravado", () => {
    render(<ConferenciaPontoExcelPainel estado={estadoPronto()} inicio="2026-12-07" fim="2026-12-13" onFechar={() => {}} />);
    expect(screen.getByText(/Nada é gravado nesta conferência/)).toBeInTheDocument();
    expect(screen.getAllByText("Equipe Alfa").length).toBeGreaterThan(0);
    expect(screen.getByText(/podem mudar a liderança/)).toBeInTheDocument();
    expect(screen.getAllByText(STATUS_SEM_RDO).length).toBeGreaterThan(0);
    expect(screen.queryByText(/selecione 7 dias/)).not.toBeInTheDocument();
  });

  it("avisa quando o período não é semanal", () => {
    render(<ConferenciaPontoExcelPainel estado={estadoPronto()} inicio="2026-12-01" fim="2026-12-31" onFechar={() => {}} />);
    expect(screen.getByText(/selecione 7 dias/)).toBeInTheDocument();
  });
});

const STATUS_SEM_RDO = "Sem RDO com esta matrícula na data";
