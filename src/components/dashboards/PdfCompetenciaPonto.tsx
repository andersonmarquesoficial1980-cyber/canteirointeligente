/**
 * Bloco "PDF da competência (PontoMais)" do dashboard Conferência de Ponto. Somente leitura.
 * Equipe de cada dia = RDO daquele dia (matrícula + data). O total mensal nunca vai inteiro para uma equipe.
 * O ajuste de H.E. continua na tela de Conferência: cada alerta tem link para o ajuste da linha do resumo.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Info } from "lucide-react";
import { carregarReferenciasRdo, STATUS_VINCULO_LABEL, type ClienteLeitura } from "@/lib/pontoExcelConferencia";
import { SemAcessoPonto, type ClienteRpcPaginado } from "@/lib/pontoDashboardFonte";
import { hm, podeVerHistoricoPonto } from "@/lib/pontoDashboard";
import {
  MOTIVO_PESSOA_EXPLICACAO, MOTIVO_PESSOA_LABEL, PDF_DIAS_REFERENCIA_MES, PDF_MIN_DIAS_COMPARACAO,
  analisarPdfPorDia, linkAjustePdf, type AnalisePdf,
} from "@/lib/pontoPdfDashboard";
import { PONTO_DASHBOARD_PDF_RPC_HABILITADO, carregarPdfRpc, carregarPdfTabelas, type DadosPdf } from "@/lib/pontoPdfFonte";
import type { AnaliseEquipeAlerta } from "@/lib/heAnaliseEquipes";

type Estado =
  | { fase: "carregando" }
  | { fase: "sem_acesso" }
  | { fase: "erro"; mensagem: string }
  | { fase: "pronto"; analise: AnalisePdf };

export interface PdfCompetenciaProps {
  sb: ClienteLeitura & ClienteRpcPaginado;
  companyId: string;
  acesso: { role: string | null; perfil: string | null };
  /** Mês (YYYY-MM) da competência; padrão = mês do fim do período do dashboard. */
  mes: string;
  onMes: (mes: string) => void;
  rpcHabilitado?: boolean;
  podeAjustar?: boolean;
  carregar?: (sb: PdfCompetenciaProps["sb"], companyId: string, competencia: string, rpc: boolean) => Promise<DadosPdf>;
}

const fimDoMes = (mes: string) => {
  const [y, m] = mes.split("-").map(Number);
  return `${mes}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
};
const carregarPadrao: NonNullable<PdfCompetenciaProps["carregar"]> = (sb, companyId, competencia, rpc) =>
  rpc ? carregarPdfRpc(sb, companyId, competencia) : carregarPdfTabelas(sb, companyId, competencia);

export function PdfCompetenciaPonto({ sb, companyId, acesso, mes, onMes, podeAjustar = false, rpcHabilitado = PONTO_DASHBOARD_PDF_RPC_HABILITADO, carregar = carregarPadrao }: PdfCompetenciaProps) {
  // Sem a função do servidor, só lê quem já lê o ponto (perfis de RH): concessão individual não amplia para as tabelas.
  const pode = rpcHabilitado || podeVerHistoricoPonto(acesso.role, acesso.perfil);
  const competencia = `${mes}-01`;
  const [estado, setEstado] = useState<Estado>({ fase: "carregando" });

  useEffect(() => {
    if (!pode) return;
    let vivo = true;
    setEstado({ fase: "carregando" });
    (async () => {
      try {
        const inicio = competencia, fim = fimDoMes(mes);
        const [dados, refs] = await Promise.all([carregar(sb, companyId, competencia, rpcHabilitado), carregarReferenciasRdo(sb, companyId, inicio, fim)]);
        if (!vivo) return;
        setEstado({ fase: "pronto", analise: analisarPdfPorDia({ competencia, inicio, fim, ...dados, ...refs }) });
      } catch (e) {
        if (!vivo) return;
        if (e instanceof SemAcessoPonto) setEstado({ fase: "sem_acesso" });
        else setEstado({ fase: "erro", mensagem: e instanceof Error ? e.message : "Falha ao ler o PDF." });
      }
    })();
    return () => { vivo = false; };
  }, [sb, companyId, competencia, mes, pode, rpcHabilitado, carregar]);

  return (
    <section aria-labelledby="pdf-comp" className="bg-card border rounded-2xl p-3 sm:p-4 space-y-3" data-testid="pdf-competencia">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="pdf-comp" className="text-xs font-bold uppercase text-muted-foreground flex items-center gap-1.5"><FileText className="w-4 h-4" aria-hidden /> PDF da competência (PontoMais) × RDO</h2>
          <p className="text-xs text-muted-foreground max-w-2xl">
            Valores por dia lidos do PDF, com a equipe do RDO de cada dia (matrícula + data). O total mensal não é atribuído a uma equipe só.
            Estimativas por batidas e dias sem totais lidos não entram em totais, ranking nem alertas.
          </p>
        </div>
        <label className="text-xs">
          <span className="block font-semibold text-muted-foreground">Competência</span>
          <input type="month" value={mes} onChange={(e) => e.target.value && onMes(e.target.value)} className="h-9 rounded-lg border bg-background px-2 text-sm" />
        </label>
      </div>
      <CorpoPdf podeAjustar={podeAjustar} pode={pode} estado={estado} />
    </section>
  );
}

function Nota({ tom, titulo, children }: { tom: "info" | "alerta" | "erro"; titulo: string; children?: React.ReactNode }) {
  const cls = tom === "erro" ? "border-red-300 bg-red-50 text-red-900" : tom === "alerta" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-300 bg-slate-50 text-slate-900";
  const Icon = tom === "info" ? Info : AlertTriangle;
  return (
    <div role={tom === "erro" ? "alert" : "status"} className={`rounded-xl border p-3 text-sm ${cls}`}>
      <p className="font-bold flex items-center gap-2"><Icon className="w-4 h-4 shrink-0" aria-hidden /> {titulo}</p>
      {children && <div className="mt-1 text-xs leading-relaxed">{children}</div>}
    </div>
  );
}

function CorpoPdf({ podeAjustar, pode, estado }: { podeAjustar: boolean; pode: boolean; estado: Estado }) {
  if (!pode) {
    return (
      <Nota tom="info" titulo="Análise do PDF disponível só para os perfis que já leem o ponto">
        Administrador, Gerente, RH e Gestão de Pessoas. A concessão individual deste dashboard passa a valer para o PDF quando a função de leitura
        do servidor for aplicada (proposta em revisão). Nenhum número foi exibido.
      </Nota>
    );
  }
  if (estado.fase === "carregando") return <Nota tom="info" titulo="Consultando o PDF aplicado e os RDOs da competência…" />;
  if (estado.fase === "sem_acesso") return <Nota tom="info" titulo="O servidor não liberou o PDF para este usuário">Nenhum número foi exibido.</Nota>;
  if (estado.fase === "erro") return <Nota tom="erro" titulo="Não foi possível carregar o PDF">{estado.mensagem} Nenhum número foi exibido.</Nota>;
  const a = estado.analise;
  if (a.pessoas === 0) return <Nota tom="alerta" titulo="Nenhum PDF aplicado nesta competência">Isso é ausência de importação, não HE igual a zero.</Nota>;
  return <AnalisePdfView podeAjustar={podeAjustar} a={a} />;
}

const Num = ({ titulo, valor, sub, testId }: { titulo: string; valor: string; sub?: string; testId?: string }) => (
  <div className="rounded-xl border p-2.5" data-testid={testId}>
    <p className="text-[11px] font-semibold uppercase text-muted-foreground">{titulo}</p>
    <p className="text-operational-value text-lg font-extrabold tabular-nums">{valor}</p>
    {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
  </div>
);

function AnalisePdfView({ podeAjustar, a }: { podeAjustar: boolean; a: AnalisePdf }) {
  const [regra, setRegra] = useState<"dia" | "cadastro">("dia");
  const alertas = regra === "dia" ? a.alertasPorDia : a.alertasRegraAtual;
  const lid = a.lideranca;
  const pendentes = a.rankingPeriodo.pendencias;
  const porMotivo = useMemo(() => {
    const m = new Map<string, { label: string; explicacao: string; pessoas: number; he: number; nomes: string[] }>();
    for (const p of a.pessoasFora) {
      const cur = m.get(p.motivo) || { label: MOTIVO_PESSOA_LABEL[p.motivo], explicacao: MOTIVO_PESSOA_EXPLICACAO[p.motivo], pessoas: 0, he: 0, nomes: [] };
      cur.pessoas += 1; cur.he += p.heTotal; cur.nomes.push(p.nome);
      m.set(p.motivo, cur);
    }
    return [...m.entries()];
  }, [a.pessoasFora]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Num titulo="HE no PDF (mês)" valor={hm(a.heTotalPdf)} sub={`${a.pessoas} pessoa(s)`} testId="pdf-he-total" />
        <Num titulo="Atribuída a equipe" valor={hm(a.heAtribuida)} sub="dias com RDO único" testId="pdf-he-atribuida" />
        <Num titulo="Dias sem equipe única" valor={hm(a.hePendenteDias)} sub="fora do ranking" testId="pdf-he-pendente-dias" />
        <Num titulo="Pessoas fora da análise" valor={hm(a.heForaPessoas)} sub={`${a.pessoasFora.length} pessoa(s)`} testId="pdf-he-fora" />
      </div>
      {a.matriculaDoCadastro > 0 && (
        <p className="text-xs text-muted-foreground">{a.matriculaDoCadastro} pessoa(s) sem matrícula no PDF usaram a matrícula do cadastro vinculado na importação (vínculo que pode ter sido por nome).</p>
      )}

      <div data-testid="pdf-lideranca" className="rounded-xl border p-2.5 text-sm">
        {lid.tipo === "sem_he" && "Sem HE no PDF desta competência."}
        {lid.tipo === "sem_ranking" && <>Nenhuma equipe definida pelo RDO para os dias do PDF. {hm(lid.hePendente)} de HE ficam fora do ranking.</>}
        {lid.tipo === "confirmada" && <><b>{lid.lider.equipe}</b> lidera com {hm(lid.lider.heTotal)} (vantagem {hm(lid.vantagem)}, maior que os {hm(lid.hePendente)} fora do ranking).</>}
        {lid.tipo === "em_aberto" && <><b>{lid.lider.equipe}</b> aparece à frente com {hm(lid.lider.heTotal)}, mas a liderança está <b>em aberto</b>: {hm(lid.hePendente)} fora do ranking podem mudar a ordem (vantagem {hm(lid.vantagem)}).</>}
      </div>

      {a.ranking.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse" data-testid="pdf-ranking">
            <caption className="sr-only">HE do PDF por equipe do RDO do dia</caption>
            <thead><tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="py-1.5 pr-2">#</th><th scope="col" className="py-1.5 pr-2">Equipe (RDO do dia)</th>
              <th scope="col" className="py-1.5 pr-2 text-right">HE total</th><th scope="col" className="py-1.5 pr-2 text-right">70%</th>
              <th scope="col" className="py-1.5 pr-2 text-right">100%</th><th scope="col" className="py-1.5 pr-2 text-right">Pessoas</th>
              <th scope="col" className="py-1.5 text-right">Pessoa-dia</th>
            </tr></thead>
            <tbody>
              {a.ranking.map((r, i) => (
                <tr key={r.equipe} className="border-t">
                  <td className="py-1.5 pr-2">{i + 1}º</td><td className="py-1.5 pr-2">{r.equipe}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{hm(r.heTotal)}</td><td className="py-1.5 pr-2 text-right tabular-nums">{hm(r.he70)}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{hm(r.he100)}</td><td className="py-1.5 pr-2 text-right tabular-nums">{r.pessoas}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.dias}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div data-testid="pdf-pendencias">
          <h3 className="text-xs font-bold uppercase text-muted-foreground">Fora do ranking</h3>
          {pendentes.length === 0 && porMotivo.length === 0 && a.diasSemTotais.length === 0 ? (
            <p className="mt-1 text-sm text-green-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" aria-hidden /> Toda HE do PDF tem equipe definida pelo RDO.</p>
          ) : (
            <ul className="mt-1 space-y-1.5 text-xs">
              {pendentes.map((p) => (
                <li key={p.status} className="rounded-lg border border-amber-200 bg-amber-50/60 p-2">
                  <b>{STATUS_VINCULO_LABEL[p.status]}</b>: {hm(p.heTotal)} · {p.linhas} pessoa-dia · {p.pessoas} pessoa(s)
                </li>
              ))}
              {porMotivo.map(([k, m]) => (
                <li key={k} className="rounded-lg border border-amber-200 bg-amber-50/60 p-2">
                  <b>{m.label}</b>: {hm(m.he)} · {m.pessoas} pessoa(s)
                  <p className="text-muted-foreground">{m.explicacao}</p>
                </li>
              ))}
              {a.diasSemTotais.length > 0 && (
                <li className="rounded-lg border border-amber-200 bg-amber-50/60 p-2">
                  <b>Dias com batidas e sem totais lidos</b>: {a.diasSemTotais.length} pessoa-dia (valor desconhecido; não é zero).
                </li>
              )}
            </ul>
          )}
        </div>
        <div data-testid="pdf-ajustes">
          <h3 className="text-xs font-bold uppercase text-muted-foreground">Ajustes manuais de H.E. por equipe do dia</h3>
          <p className="text-[11px] text-muted-foreground">Diferença (depois − antes) registrada em cada dia ajustado. Só HE total: no ajuste o 70/100 é dividido pela proporção do mês.</p>
          {a.ajustes.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Nenhum ajuste manual nesta competência.</p> : (
            <ul className="mt-1 space-y-1 text-xs">
              {a.ajustes.map((x) => (
                <li key={`${x.equipe}|${x.status}`} className="flex justify-between gap-2 border-t pt-1">
                  <span>{x.equipe ?? (x.status === "pessoa_fora" ? "Pessoa fora da análise" : x.status === "dia_sem_linha" ? "Dia sem valor no PDF" : STATUS_VINCULO_LABEL[x.status as keyof typeof STATUS_VINCULO_LABEL] ?? x.status)}</span>
                  <span className="tabular-nums">{x.delta > 0 ? "+" : x.delta < 0 ? "−" : ""}{hm(Math.abs(x.delta))} · {x.dias} dia(s)</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div data-testid="pdf-alertas">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase text-muted-foreground">Alertas de H.E.</h3>
          <div role="group" aria-label="Regra dos alertas" className="flex gap-1">
            <button type="button" aria-pressed={regra === "dia"} onClick={() => setRegra("dia")} className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${regra === "dia" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>Por dia no RDO</button>
            <button type="button" aria-pressed={regra === "cadastro"} onClick={() => setRegra("cadastro")} className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${regra === "cadastro" ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>Regra atual (equipe do cadastro)</button>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {regra === "dia"
            ? `Compara HE por dia trabalhado na equipe do RDO, só para quem tem ${PDF_MIN_DIAS_COMPARACAO}+ dias na equipe. Limites da regra atual convertidos para dia (÷${PDF_DIAS_REFERENCIA_MES}). ${a.poucosDias.length} recorte(s) pessoa × equipe com poucos dias ficaram fora da comparação.`
            : "Mesma regra da tela de Conferência: total do mês, agrupado pela equipe atual do cadastro (comparação; pode não ser a equipe em que a HE aconteceu)."}
        </p>
        <ListaAlertas podeAjustar={podeAjustar} alertas={alertas.alertas} competencia={a.competencia} porDia={regra === "dia"} />
      </div>
    </div>
  );
}

const SEV = { CRITICO: "Crítico", ALERTA: "Alerta", ATENCAO: "Atenção" } as const;
function ListaAlertas({ podeAjustar, alertas, competencia, porDia }: { podeAjustar: boolean; alertas: AnaliseEquipeAlerta[]; competencia: string; porDia: boolean }) {
  if (alertas.length === 0) return <p className="mt-1 text-sm text-green-700 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" aria-hidden /> Sem alertas nesta regra.</p>;
  return (
    <ul className="mt-1 divide-y text-sm">
      {alertas.slice(0, 50).map((x) => (
        <li key={`${x.resumo_id}|${x.equipe}`} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
          <span><b>{SEV[x.severidade]}</b> · {x.colaborador} · {x.equipe} · desvio {hm(x.desvio_abs_horas)}{porDia ? "/dia" : " no mês"}{" "}<span className="text-muted-foreground">({x.acao_prioritaria})</span></span>
          {podeAjustar && <Link to={linkAjustePdf(competencia, x.resumo_id)} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            Abrir ajuste <ExternalLink className="w-3 h-3" aria-hidden />
          </Link>}
        </li>
      ))}
      {alertas.length > 50 && <li className="py-1.5 text-xs text-operational-neutral">+{alertas.length - 50} alerta(s); veja todos na Conferência.</li>}
    </ul>
  );
}
