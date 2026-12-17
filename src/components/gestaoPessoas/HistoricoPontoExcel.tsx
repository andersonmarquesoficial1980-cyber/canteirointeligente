import { useCallback, useEffect, useState } from "react";
import { BarChart3, CheckCircle2, ExternalLink, History, Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ConferenciaPontoExcelPainel, Tabela, type EstadoConferenciaExcel } from "@/components/gestaoPessoas/ConferenciaPontoExcel";
import {
  analisarBatidas, calcularRanking, carregarReferenciasRdo, indexarRdo, matrizDaAba, validarArquivoExcel, vincularEquipes,
  type ClienteLeitura, type ErroLinha, type ResultadoLeitura,
} from "@/lib/pontoExcelConferencia";
import {
  PONTO_EXCEL_HISTORICO_HABILITADO, carregarHistoricoPeriodo, chaveDia, diaSalvoParaLinha, diferencas, importarDias,
  lerPlanilhaParaImportacao, linhaParaPayload, planejarImportacao, resolverConflito, sha256Hex,
  type ClienteEscrita, type ConflitoSalvo, type DiaSalvo, type PlanoImportacao, type ResultadoImportacao,
} from "@/lib/pontoExcelHistorico";

/**
 * Histórico de ponto por Excel: importa semanas acumulando dias (sem substituir anteriores) e consulta
 * qualquer período a partir dos dias importados. Equipe sempre pelo RDO (matrícula + data).
 * Desligado por PONTO_EXCEL_HISTORICO_HABILITADO até a migração ser aplicada.
 */

type Cliente = ClienteLeitura & ClienteEscrita;
const br = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

export interface ConflitoView { conflito: ConflitoSalvo; vigente?: DiaSalvo; nova?: DiaSalvo; diffs: string[] }

/**
 * Apuração dos dias salvos (mesma regra da Conferência): RDO do período × matrícula + data, conflitos pendentes fora
 * do ranking, avisos de batidas. Compartilhada pela tela de Conferência e pelo dashboard (que pode receber os dias
 * por outra fonte de leitura, sem mudar o cálculo).
 */
export async function apurarDiasPonto(sb: ClienteLeitura, companyId: string, inicio: string, fim: string, dias: DiaSalvo[], pendentes: Set<string>, arquivo = "Dias importados (histórico)"): Promise<Extract<EstadoConferenciaExcel, { fase: "pronto" }>> {
  const ref = await carregarReferenciasRdo(sb, companyId, inicio, fim);
  const linhas = dias.map(diaSalvoParaLinha);
  const idx = indexarRdo(ref.empregados, ref.rdos, ref.efetivo);
  const vinculadas = vincularEquipes(linhas, idx, pendentes);
  const datas = linhas.map((l) => l.data).sort();
  const leitura: ResultadoLeitura = {
    linhaCabecalho: 0, colunasAusentesOpcionais: [], linhas, erros: [], duplicadas: [], foraDoPeriodo: 0,
    datasNoArquivo: { min: datas[0] ?? null, max: datas[datas.length - 1] ?? null },
    alertas: linhas.flatMap(analisarBatidas),
  };
  return { fase: "pronto", arquivo, leitura, vinculadas, ranking: calcularRanking(vinculadas, inicio, fim), efetivoSemChave: idx.efetivoSemChave };
}

export function useHistoricoPontoExcel(opts: { sb: Cliente; companyId?: string | null; inicio: string; fim: string; habilitado?: boolean }) {
  const { sb, companyId, inicio, fim } = opts;
  const habilitado = opts.habilitado ?? PONTO_EXCEL_HISTORICO_HABILITADO;
  const [estado, setEstado] = useState<EstadoConferenciaExcel>({ fase: "vazio" });
  const [conflitos, setConflitos] = useState<ConflitoView[]>([]);
  const [versao, setVersao] = useState(0);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  useEffect(() => {
    if (!habilitado || !companyId || !inicio || !fim || inicio > fim) return;
    let ativo = true;
    (async () => {
      const arquivo = "Dias importados (histórico)";
      setEstado({ fase: "carregando", arquivo });
      try {
        const hist = await carregarHistoricoPeriodo(sb, companyId, inicio, fim);
        const pronto = await apurarDiasPonto(sb, companyId, inicio, fim, hist.dias, new Set(hist.conflitos.map(chaveDia)), arquivo);
        const vigPorChave = new Map(hist.dias.map((d) => [chaveDia(d), d]));
        const novaPorId = new Map(hist.versoesConflito.map((d) => [d.id, d]));
        const views = hist.conflitos.map((c) => {
          const vigente = vigPorChave.get(chaveDia(c)); const nova = novaPorId.get(c.versao_nova_id);
          return { conflito: c, vigente, nova, diffs: vigente && nova ? diferencas(vigente, nova) : [] };
        });
        if (!ativo) return;
        setConflitos(views);
        setEstado(pronto);
      } catch (e) {
        if (ativo) setEstado({ fase: "erro", arquivo: "Histórico", mensagem: e instanceof Error ? e.message : "Falha ao consultar o histórico." });
      }
    })();
    return () => { ativo = false; };
  }, [habilitado, sb, companyId, inicio, fim, versao]);

  return { estado, conflitos, recarregar, habilitado };
}

/** Decisão dos dias reenviados com valores diferentes (ação de processamento: grava só pela RPC de resolução). */
export function ConflitosPontoExcel({ conflitos, podeGravar, sb, onAlterado }: {
  conflitos: ConflitoView[]; podeGravar: boolean; sb: ClienteEscrita; onAlterado: () => void;
}) {
  const [resolvendo, setResolvendo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const resolver = async (id: string, acao: "manter" | "substituir") => {
    const msg = acao === "substituir"
      ? "Passar a usar a versão NOVA deste dia? A versão atual continua guardada no histórico."
      : "Manter a versão ATUAL deste dia? A versão nova continua guardada no histórico.";
    if (!window.confirm(msg)) return;
    setResolvendo(id); setErro(null);
    try { await resolverConflito(sb, id, acao); onAlterado(); } catch (e) { setErro(e instanceof Error ? e.message : "Falha."); } finally { setResolvendo(null); }
  };

  if (conflitos.length === 0) return null;
  return (
    <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-2" data-testid="conflitos-ponto">
      <p className="font-semibold">Dias reenviados com valores diferentes ({conflitos.length}) — fora do ranking até a decisão</p>
      <p className="text-muted-foreground">A versão atual continua valendo e nenhuma batida foi corrigida. Escolha qual versão vale para cada dia.</p>
      {erro && <p className="text-red-700 font-semibold mt-1">{erro}</p>}
      <div className="mt-1 space-y-1">
        {conflitos.slice(0, 200).map((c) => (
          <div key={c.conflito.id} className="rounded border bg-white/80 px-2 py-1 flex flex-wrap items-center justify-between gap-2">
            <span>
              <b>{br(c.conflito.data)}</b> · matrícula {c.vigente?.matricula ?? c.conflito.matricula_key}
              {c.vigente?.nome ? ` · ${c.vigente.nome}` : ""} — {c.diffs.length ? c.diffs.join("; ") : "diferença não carregada"}
            </span>
            {podeGravar && (
              <span className="flex gap-1">
                <Button size="sm" variant="outline" disabled={resolvendo === c.conflito.id} onClick={() => resolver(c.conflito.id, "manter")}>Manter atual</Button>
                <Button size="sm" variant="outline" disabled={resolvendo === c.conflito.id} onClick={() => resolver(c.conflito.id, "substituir")}>Usar nova</Button>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Versão da tela de Conferência (envio e processamento): mostra o que há no histórico do período e as decisões
 * pendentes. Ranking, pendências de vínculo e avisos de batidas ficam no WF Dashboards (Gestão de Pessoas).
 */
export function HistoricoPontoExcelProcessamento({ estado, conflitos, inicio, fim, podeGravar, sb, onAlterado }: {
  estado: EstadoConferenciaExcel; conflitos: ConflitoView[]; inicio: string; fim: string;
  podeGravar: boolean; sb: ClienteEscrita; onAlterado: () => void;
}) {
  if (estado.fase === "vazio") return null;
  const linkDashboard = `/dashboards/conferencia-ponto?${new URLSearchParams({ inicio, fim }).toString()}`;
  const pessoaDia = estado.fase === "pronto" ? estado.leitura.linhas.length : 0;
  return (
    <section className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 text-xs" data-testid="historico-processamento">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold flex items-center gap-2"><History className="w-4 h-4 text-emerald-700" /> Histórico de ponto importado (Excel)</p>
          <p className="text-muted-foreground mt-0.5" role="status">
            {estado.fase === "carregando" && "Consultando os dias importados…"}
            {estado.fase === "erro" && <span className="text-red-700 font-semibold">{estado.mensagem}</span>}
            {estado.fase === "pronto" && (pessoaDia > 0
              ? `${pessoaDia} pessoa-dia importada(s) entre ${br(inicio)} e ${br(fim)}.`
              : `Nenhum dia importado entre ${br(inicio)} e ${br(fim)} (ausência de importação, não HE zero).`)}
          </p>
        </div>
        <Link to={linkDashboard} className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-50">
          <BarChart3 className="w-4 h-4" /> Ver análise no dashboard <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>
      <p className="mt-1 text-muted-foreground">Ranking de HE por equipe, pendências de vínculo e avisos de batidas: WF Dashboards → Conferência de Ponto.</p>
      <ConflitosPontoExcel conflitos={conflitos} podeGravar={podeGravar} sb={sb} onAlterado={onAlterado} />
    </section>
  );
}

export function HistoricoPontoExcelPainel({ estado, conflitos, inicio, fim, podeGravar, sb, onAlterado }: {
  estado: EstadoConferenciaExcel; conflitos: ConflitoView[]; inicio: string; fim: string;
  podeGravar: boolean; sb: ClienteEscrita; onAlterado: () => void;
}) {
  const extra = <ConflitosPontoExcel conflitos={conflitos} podeGravar={podeGravar} sb={sb} onAlterado={onAlterado} />;

  return (
    <ConferenciaPontoExcelPainel
      estado={estado} inicio={inicio} fim={fim} avisarSemana={false}
      titulo="Horas extras pelo histórico importado (Excel)"
      aviso={<><b>Calculado a partir dos dias importados</b> entre as datas selecionadas (semana, mês ou qualquer período). Independe do PDF e do fechamento mensal.</>}
      extra={extra}
    />
  );
}

// ─── Importar semana ─────────────────────────────────────────────────────────

type EstadoImport =
  | { fase: "vazio" }
  | { fase: "lendo"; arquivo: string }
  | { fase: "previa"; arquivo: string; sha: string; leitura: ResultadoLeitura; plano: PlanoImportacao; foraDaImportacao: ErroLinha[] }
  | { fase: "gravando"; arquivo: string }
  | { fase: "concluido"; arquivo: string; resultado: ResultadoImportacao }
  | { fase: "erro"; arquivo: string; mensagem: string };

export function ImportarSemanaExcel({ sb, companyId, podeGravar, habilitado = PONTO_EXCEL_HISTORICO_HABILITADO, onImportado }: {
  sb: Cliente; companyId?: string | null; podeGravar: boolean; habilitado?: boolean; onImportado: () => void;
}) {
  const [estado, setEstado] = useState<EstadoImport>({ fase: "vazio" });

  const escolher = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f || !companyId) return;
      const invalido = validarArquivoExcel(f);
      if (invalido) { setEstado({ fase: "erro", arquivo: f.name, mensagem: invalido }); return; }
      setEstado({ fase: "lendo", arquivo: f.name });
      try {
        const buf = await f.arrayBuffer();
        const sha = await sha256Hex(buf);
        const XLSX = await import("xlsx");
        const wb = XLSX.read(buf, { type: "array" });
        let leitura: ResultadoLeitura | null = null; let ultimoErro: unknown = null;
        for (const n of wb.SheetNames) {
          try { leitura = lerPlanilhaParaImportacao(matrizDaAba(wb.Sheets[n], XLSX.utils.decode_range, XLSX.utils.encode_cell)); break; } catch (e) { ultimoErro = e; }
        }
        if (!leitura) throw ultimoErro instanceof Error ? ultimoErro : new Error("Planilha não reconhecida.");
        const dias = leitura.linhas.map(linhaParaPayload);
        if (!dias.length) throw new Error("Nenhuma linha válida (com data e matrícula) para importar.");
        const datas = dias.map((d) => d.data).sort();
        const hist = await carregarHistoricoPeriodo(sb, companyId, datas[0], datas[datas.length - 1], { incluirDecididas: true });
        const plano = planejarImportacao(dias, hist.dias, hist.versoesConflito, hist.versoesDecididas);
        setEstado({ fase: "previa", arquivo: f.name, sha, leitura, plano, foraDaImportacao: [...leitura.erros, ...leitura.duplicadas].sort((a, b) => a.linha - b.linha) });
      } catch (e) {
        setEstado({ fase: "erro", arquivo: f.name, mensagem: e instanceof Error ? e.message : "Falha ao ler o arquivo." });
      }
    };
    input.click();
  };

  const confirmar = async () => {
    if (estado.fase !== "previa" || !companyId) return;
    const { arquivo, sha, plano } = estado;
    setEstado({ fase: "gravando", arquivo });
    try {
      const resultado = await importarDias(sb, companyId, arquivo, sha, plano.itens.map((i) => i.dia));
      setEstado({ fase: "concluido", arquivo, resultado });
      onImportado();
    } catch (e) {
      setEstado({ fase: "erro", arquivo, mensagem: e instanceof Error ? e.message : "Falha ao importar." });
    }
  };

  const desabilitado = !habilitado || !podeGravar || estado.fase === "lendo" || estado.fase === "gravando";
  const motivo = !habilitado ? "Aguardando revisão e aplicação da migração do histórico" : !podeGravar ? "Sem permissão de RH para importar" : "Acumula os dias no histórico, sem substituir semanas anteriores";

  return (
    <>
      <Button size="sm" variant="outline" onClick={escolher} disabled={desabilitado} title={motivo}>
        <Upload className="w-3.5 h-3.5 mr-1" />
        {estado.fase === "lendo" ? "Lendo..." : estado.fase === "gravando" ? "Gravando..." : habilitado ? "Importar semana (Excel)" : "Importar semana (aguarda migração)"}
      </Button>
      {estado.fase !== "vazio" && estado.fase !== "lendo" && (
        <div className="basis-full mt-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs" data-testid="previa-importacao">
          <p className="font-semibold flex items-center gap-1"><History className="w-4 h-4" /> Importação para o histórico · {estado.arquivo}</p>
          {estado.fase === "erro" && <p className="text-red-700 font-semibold mt-1">{estado.mensagem}</p>}
          {estado.fase === "gravando" && <p className="mt-1">Gravando…</p>}
          {estado.fase === "concluido" && (
            <p className="mt-1 text-emerald-800 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" />
              {estado.resultado.novas} dia(s) novos · {estado.resultado.iguais} já existentes e iguais (ignorados) · {estado.resultado.conflitos} conflito(s) para decidir · {estado.resultado.ja_pendentes} já pendentes · {estado.resultado.ja_decididas ?? 0} já decididos antes (ignorados).
            </p>
          )}
          {estado.fase === "previa" && (
            <>
              <p className="mt-1">Datas no arquivo: {br(estado.plano.dataMin)} a {br(estado.plano.dataMax)}.</p>
              <Tabela cab={["Novos", "Iguais (ignorados)", "Conflitos (não substituem)", "Conflito já pendente", "Já decididos antes", "Fora da importação (erro)"]}
                linhas={[[estado.plano.novas, estado.plano.iguais, estado.plano.conflitos, estado.plano.jaPendentes, estado.plano.jaDecididas, estado.foraDaImportacao.length]]} />
              <p className="text-muted-foreground mt-1">
                Dias já importados com os mesmos valores não contam duas vezes. Dias com valores diferentes ficam guardados como conflito,
                sem substituir o que já existe, até alguém decidir. Batidas não são corrigidas.
              </p>
              {estado.plano.conflitos > 0 && (
                <Tabela cab={["Data", "Matrícula", "Diferenças"]}
                  linhas={estado.plano.itens.filter((i) => i.decisao === "conflito").slice(0, 100)
                    .map((i) => [br(i.dia.data), i.dia.matricula, i.vigente ? diferencas(i.vigente, i.dia).join("; ") : "—"])} />
              )}
              {estado.foraDaImportacao.length > 0 && (
                <Tabela cab={["Linha", "Não será importada porque"]} linhas={estado.foraDaImportacao.slice(0, 100).map((e) => [e.linha, e.motivo])} />
              )}
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={confirmar} disabled={estado.plano.novas + estado.plano.conflitos === 0}>Confirmar importação</Button>
                <Button size="sm" variant="outline" onClick={() => setEstado({ fase: "vazio" })}>Cancelar</Button>
              </div>
            </>
          )}
          {(estado.fase === "erro" || estado.fase === "concluido") && (
            <Button size="sm" variant="outline" className="mt-2" onClick={() => setEstado({ fase: "vazio" })}>Fechar</Button>
          )}
        </div>
      )}
    </>
  );
}
