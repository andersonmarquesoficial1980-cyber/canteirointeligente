import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, FileSpreadsheet, Lock, X } from "lucide-react";
import {
  ALERTA_LABEL, STATUS_VINCULO_LABEL, calcularRanking, carregarReferenciasRdo, diasNoPeriodo, indexarRdo,
  lerPlanilhaPonto, matrizDaAba, validarArquivoExcel, vincularEquipes,
  type CelulaPlanilha, type ClienteLeitura, type LinhaVinculada, type RankingPeriodo, type ResultadoLeitura,
} from "@/lib/pontoExcelConferencia";

/**
 * Conferência de Ponto por Excel — somente leitura.
 * O arquivo fica só na memória do navegador; nada é enviado ao storage nem gravado no banco.
 * As únicas consultas são SELECT de funcionários e RDOs para obter a equipe por matrícula + data.
 */

export type EstadoConferenciaExcel =
  | { fase: "vazio" }
  | { fase: "carregando"; arquivo: string }
  | { fase: "erro"; arquivo: string; mensagem: string }
  | { fase: "pronto"; arquivo: string; leitura: ResultadoLeitura; vinculadas: LinhaVinculada[]; ranking: RankingPeriodo; efetivoSemChave: number };

export function useConferenciaPontoExcel(opts: { sb: ClienteLeitura; companyId?: string | null; inicio: string; fim: string }) {
  const { sb, companyId, inicio, fim } = opts;
  const [arquivo, setArquivo] = useState<{ nome: string; matriz: CelulaPlanilha[][] } | null>(null);
  const [estado, setEstado] = useState<EstadoConferenciaExcel>({ fase: "vazio" });

  const selecionarArquivo = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const invalido = validarArquivoExcel(f);
      if (invalido) { setArquivo(null); setEstado({ fase: "erro", arquivo: f.name, mensagem: invalido }); return; }
      setEstado({ fase: "carregando", arquivo: f.name });
      try {
        const XLSX = await import("xlsx");
        const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
        const aba = wb.SheetNames.find((n) => {
          try { lerPlanilhaPonto(matrizDaAba(wb.Sheets[n], XLSX.utils.decode_range, XLSX.utils.encode_cell).slice(0, 31), { inicio: "2000-01-01", fim: "2100-12-31" }); return true; } catch { return false; }
        }) ?? wb.SheetNames[0];
        setArquivo({ nome: f.name, matriz: matrizDaAba(wb.Sheets[aba], XLSX.utils.decode_range, XLSX.utils.encode_cell) });
      } catch (e) {
        setArquivo(null);
        setEstado({ fase: "erro", arquivo: f.name, mensagem: e instanceof Error ? e.message : "Não foi possível ler o Excel." });
      }
    };
    input.click();
  }, []);

  // Recalcula sempre que o arquivo ou as datas selecionadas mudam.
  useEffect(() => {
    if (!arquivo || !companyId) return;
    let ativo = true;
    (async () => {
      setEstado({ fase: "carregando", arquivo: arquivo.nome });
      try {
        const leitura = lerPlanilhaPonto(arquivo.matriz, { inicio, fim });
        const ref = await carregarReferenciasRdo(sb, companyId, inicio, fim);
        const idx = indexarRdo(ref.empregados, ref.rdos, ref.efetivo);
        const vinculadas = vincularEquipes(leitura.linhas, idx);
        const ranking = calcularRanking(vinculadas, inicio, fim);
        if (ativo) setEstado({ fase: "pronto", arquivo: arquivo.nome, leitura, vinculadas, ranking, efetivoSemChave: idx.efetivoSemChave });
      } catch (e) {
        if (ativo) setEstado({ fase: "erro", arquivo: arquivo.nome, mensagem: e instanceof Error ? e.message : "Falha na conferência." });
      }
    })();
    return () => { ativo = false; };
  }, [arquivo, companyId, inicio, fim, sb]);

  const limpar = useCallback(() => { setArquivo(null); setEstado({ fase: "vazio" }); }, []);
  return { estado, selecionarArquivo, limpar, carregando: estado.fase === "carregando" };
}

const h = (n: number) => {
  const neg = n < 0; const m = Math.round(Math.abs(n) * 60);
  return `${neg ? "-" : ""}${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};
const br = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
const LIMITE_LISTA = 200;

export function ConferenciaPontoExcelPainel({ estado, inicio, fim, onFechar, titulo, aviso, avisarSemana = true, extra }: {
  estado: EstadoConferenciaExcel; inicio: string; fim: string; onFechar?: () => void;
  titulo?: string; aviso?: ReactNode; avisarSemana?: boolean; extra?: ReactNode;
}) {
  if (estado.fase === "vazio") return null;
  const dias = diasNoPeriodo(inicio, fim);

  return (
    <section className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 text-xs" data-testid="painel-excel">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" /> {titulo ?? "Conferência do arquivo Excel (somente leitura)"}
          </p>
          <p className="text-muted-foreground mt-0.5">
            {estado.arquivo} · período {br(inicio)} a {br(fim)} ({dias} dia{dias === 1 ? "" : "s"})
          </p>
        </div>
        {onFechar && (
          <button onClick={onFechar} className="p-1 rounded hover:bg-emerald-100" aria-label="Fechar conferência por Excel">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {avisarSemana && dias !== 7 && (
        <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-amber-900">
          O período selecionado tem {dias} dia(s). Para conferência semanal, selecione 7 dias.
        </p>
      )}

      <p className="mt-2 rounded border border-slate-300 bg-white/80 px-2 py-1 flex items-start gap-1.5">
        <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        <span>
          {aviso ?? (
            <><b>Nada é gravado nesta conferência.</b> Ela lê só o arquivo, nas datas selecionadas. Não altera o fechamento mensal nem o fluxo PDF.</>
          )}
        </span>
      </p>

      {estado.fase === "carregando" && <p className="mt-3">Lendo planilha e cruzando com RDO…</p>}
      {estado.fase === "erro" && <p className="mt-3 text-red-700 font-semibold">{estado.mensagem}</p>}
      {estado.fase === "pronto" && <Resultado estado={estado} />}
      {extra}
    </section>
  );
}

function Resultado({ estado }: { estado: Extract<EstadoConferenciaExcel, { fase: "pronto" }> }) {
  const { leitura, ranking, vinculadas } = estado;
  const suspeitas = leitura.alertas.filter((a) => a.severidade === "suspeita");
  const pendentes = vinculadas.filter((l) => l.status !== "ok");
  const lider = ranking.ranking[0];

  return (
    <div className="mt-3 space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        <Kpi rotulo="Linhas no período" valor={leitura.linhas.length} />
        <Kpi rotulo="Fora do período" valor={leitura.foraDoPeriodo} />
        <Kpi rotulo="Linhas com erro" valor={leitura.erros.length + leitura.duplicadas.length} alerta />
        <Kpi rotulo="Batidas suspeitas" valor={suspeitas.length} alerta />
        <Kpi rotulo="Sem equipe definida" valor={pendentes.length} alerta />
      </div>

      {leitura.datasNoArquivo.min && (
        <p className="text-muted-foreground">Datas no arquivo: {br(leitura.datasNoArquivo.min)} a {br(leitura.datasNoArquivo.max)}.
          {leitura.colunasAusentesOpcionais.length > 0 && ` Colunas opcionais ausentes: ${leitura.colunasAusentesOpcionais.join(", ")}.`}</p>
      )}

      <div>
        <p className="font-semibold">Ranking de horas extras por equipe (equipe do RDO, matrícula + data)</p>
        {lider ? (
          <p className={ranking.liderConfirmado ? "text-emerald-800" : "text-amber-800"}>
            {ranking.liderConfirmado
              ? `Maior total no período: ${lider.equipe} (${h(lider.heTotal)}).`
              : `${lider.equipe} lidera com ${h(lider.heTotal)}, mas há ${h(ranking.hePendente)} de HE sem equipe definida que podem mudar a liderança. Resolva as pendências antes de concluir.`}
          </p>
        ) : <p className="text-amber-800">Nenhuma linha com equipe definida pelo RDO no período.</p>}
        {ranking.ranking.length > 0 && (
          <Tabela
            cab={["#", "Equipe", "HE 70%", "HE 100%", "HE total", "Ad. noturno", "Pessoas", "Dias"]}
            linhas={ranking.ranking.map((t, i) => [i + 1, t.equipe, h(t.he70), h(t.he100), h(t.heTotal), h(t.noturno), t.pessoas, t.dias])}
          />
        )}
      </div>

      {ranking.pendencias.length > 0 && (
        <div>
          <p className="font-semibold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> HE fora do ranking (vínculo pendente)</p>
          <Tabela
            cab={["Motivo", "Linhas", "Pessoas", "HE total"]}
            linhas={ranking.pendencias.map((p) => [STATUS_VINCULO_LABEL[p.status], p.linhas, p.pessoas, h(p.heTotal)])}
          />
          <Detalhe titulo={`Ver ${pendentes.length} linha(s) pendente(s)`}>
            <Tabela
              cab={["Linha", "Data", "Matrícula", "Nome", "HE total", "Motivo", "Equipes no RDO"]}
              linhas={pendentes.slice(0, LIMITE_LISTA).map((l) => [l.linha, br(l.data), l.matricula, l.nome, h(l.he70 + l.he100), STATUS_VINCULO_LABEL[l.status], l.equipesCandidatas.join(" | ") || "—"])}
            />
            {pendentes.length > LIMITE_LISTA && <p className="text-muted-foreground">Mostrando {LIMITE_LISTA} de {pendentes.length}.</p>}
          </Detalhe>
          {estado.efetivoSemChave > 0 && (
            <p className="text-muted-foreground mt-1">{estado.efetivoSemChave} pessoa(s) citada(s) no efetivo dos RDOs do período não têm matrícula nem funcionário vinculado e não foram usadas (não há vínculo por nome).</p>
          )}
        </div>
      )}

      {leitura.alertas.length > 0 && (
        <Detalhe titulo={`Batidas suspeitas (${suspeitas.length}) e avisos (${leitura.alertas.length - suspeitas.length}) — apenas sinalizadas, nada foi corrigido`}>
          <Tabela
            cab={["Linha", "Data", "Matrícula", "Nome", "Tipo", "Detalhe"]}
            linhas={leitura.alertas.slice(0, LIMITE_LISTA).map((a) => [a.linha, br(a.data), a.matricula, a.nome, `${a.severidade === "info" ? "ℹ️ " : "⚠️ "}${ALERTA_LABEL[a.tipo]}`, a.detalhe])}
          />
          {leitura.alertas.length > LIMITE_LISTA && <p className="text-muted-foreground">Mostrando {LIMITE_LISTA} de {leitura.alertas.length}.</p>}
        </Detalhe>
      )}

      {(leitura.erros.length > 0 || leitura.duplicadas.length > 0) && (
        <Detalhe titulo={`Linhas fora dos totais por erro (${leitura.erros.length + leitura.duplicadas.length})`}>
          <Tabela cab={["Linha", "Motivo"]} linhas={[...leitura.erros, ...leitura.duplicadas].sort((a, b) => a.linha - b.linha).slice(0, LIMITE_LISTA).map((e) => [e.linha, e.motivo])} />
        </Detalhe>
      )}
    </div>
  );
}

function Kpi({ rotulo, valor, alerta }: { rotulo: string; valor: number; alerta?: boolean }) {
  return (
    <div className="rounded-lg border bg-white/80 px-2 py-1.5">
      <span className="text-muted-foreground">{rotulo}</span>
      <p className={`font-semibold ${alerta && valor > 0 ? "text-amber-700" : ""}`}>{valor}</p>
    </div>
  );
}

function Detalhe({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <details className="rounded border bg-white/70 px-2 py-1">
      <summary className="cursor-pointer font-semibold">{titulo}</summary>
      <div className="mt-1">{children}</div>
    </details>
  );
}

export function Tabela({ cab, linhas }: { cab: string[]; linhas: Array<Array<string | number>> }) {
  return (
    <div className="overflow-x-auto mt-1">
      <table className="w-full border-collapse">
        <thead><tr>{cab.map((c) => <th key={c} className="text-left border-b px-1.5 py-1 font-semibold whitespace-nowrap">{c}</th>)}</tr></thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i} className="odd:bg-white/60">{l.map((v, j) => <td key={j} className="border-b px-1.5 py-1 whitespace-nowrap">{v}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
