/**
 * Quadro executivo do Dashboard de Fresagem, no visual do controle do pessoal de frotas:
 * título, 5 KPIs, área por dia e fresadora (barras empilhadas em tons de azul), produção por fresadora,
 * destaque de produtividade e leitura executiva. Só apresenta: os números vêm de `quadroFresagem` (lib/fresagemQuadro).
 */
import type { ReactNode } from "react";
import { fmtNum, type FresadoraQuadro, type QuadroFresagem } from "@/lib/fresagemQuadro";

/** Azuis e cinzas sóbrios, com claridade bem diferente entre vizinhos. */
const AZUIS = ["#2b579a", "#6fa8dc", "#1f2a44", "#b4cde9", "#8a97a8", "#4f7fc0", "#d5e3f3", "#56627a"];
/** Cor da fresadora pela posição (maior área = azul escuro, a segunda = azul claro...). */
export const corDaFresadora = (i: number) => AZUIS[i % AZUIS.length];
/** "Sem fresadora no RDO" fica em cinza claro, para não parecer uma máquina. */
const corDe = (f: FresadoraQuadro, i: number) => (f.semFresadora ? "#c4c9d1" : corDaFresadora(i));
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function Kpi({ rotulo, valor, sub, verde }: { rotulo: string; valor: string; sub?: string; verde?: boolean }) {
  return (
    <div className="rounded-lg bg-[#eef2f8] px-4 py-3 shadow-[2px_3px_6px_rgba(15,23,42,0.22)]">
      <p className="text-[11px] font-bold uppercase tracking-wide text-[#5b6472]">{rotulo}</p>
      <p className={`mt-1 text-[22px] font-extrabold leading-tight md:text-[26px] ${verde ? "text-[#1e8449]" : "text-[#1f2a44]"}`}>{valor}</p>
      {sub && <p className="mt-0.5 text-[11px] text-[#7a8494]">{sub}</p>}
    </div>
  );
}

function Painel({ titulo, extra, children, className = "" }: { titulo: string; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-[26px] border border-[#d5dbe5] bg-white p-4 shadow-[3px_4px_10px_rgba(15,23,42,0.16)] md:p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <h2 className="text-[15px] font-extrabold uppercase tracking-wide text-[#1f2a44]">{titulo}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}

function Legenda({ fresadoras }: { fresadoras: FresadoraQuadro[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {fresadoras.map((f, i) => (
        <span key={f.frota} className="flex items-center gap-1.5 text-xs text-[#1f2a44]">
          <span className="inline-block h-3 w-3" style={{ background: corDe(f, i) }} />
          {f.frota}
        </span>
      ))}
    </div>
  );
}

function GraficoDias({ q }: { q: QuadroFresagem }) {
  const frotas = q.fresadoras.map((f) => f.frota);
  const max = Math.max(1, ...q.serie.map((d) => d.total));
  const n = q.serie.length;
  const totais = n <= 31;
  const passo = n <= 16 ? 1 : n <= 31 ? 2 : Math.ceil(n / 16);
  const fonte = n <= 16 ? "text-[11px]" : "text-[9px]";
  if (!n) return <p className="py-16 text-center text-sm text-[#5b6472]">Sem área de fresagem nos RDOs do período.</p>;
  return (
    <div>
      <div className="flex h-[300px] items-end gap-[1.5%] border-b-[3px] border-[#d9dee7] px-1">
        {q.serie.map((d) => (
          <div key={d.data} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
            {totais && <span className={`mb-1 whitespace-nowrap font-bold text-[#1f2a44] ${fonte}`}>{fmtNum(d.total, 0)}</span>}
            <div
              className="flex w-[72%] max-w-[46px] flex-col-reverse shadow-[2px_0_4px_rgba(15,23,42,0.25)]"
              style={{ height: `${(d.total / max) * 86}%` }}
            >
              {frotas.map((f, i) => (d.porFrota[f] ? (
                <div
                  key={f}
                  title={`${ddmm(d.data)} · ${f}: ${fmtNum(d.porFrota[f])} m²`}
                  className="w-full border-t border-black/25 first:border-t-0"
                  style={{ height: `${(d.porFrota[f] / d.total) * 100}%`, background: corDe(q.fresadoras[i], i) }}
                />
              ) : null))}
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-[1.5%] px-1 pt-2">
        {q.serie.map((d, i) => (
          <span key={d.data} className={`min-w-0 flex-1 text-center text-[11px] text-[#5b6472] ${i % passo ? "invisible" : ""}`}>{ddmm(d.data)}</span>
        ))}
      </div>
    </div>
  );
}

type Linha = { rotulo: string; valor: (f: FresadoraQuadro) => string; forte?: "participacao" | "m2Dia" };
const LINHAS: Linha[] = [
  { rotulo: "Área (m²)", valor: (f) => fmtNum(f.area) },
  { rotulo: "Volume (m³)", valor: (f) => fmtNum(f.volume) },
  { rotulo: "Participação", valor: (f) => `${fmtNum(f.participacao, 1)}%`, forte: "participacao" },
  { rotulo: "Dias com fresagem", valor: (f) => String(f.dias) },
  { rotulo: "m²/dia", valor: (f) => fmtNum(f.m2Dia, 1), forte: "m2Dia" },
  { rotulo: "Equipe", valor: (f) => f.equipe || "—" },
];

function TabelaFresadoras({ q }: { q: QuadroFresagem }) {
  const fs = q.fresadoras;
  if (!fs.length) return <p className="py-6 text-center text-sm text-[#5b6472]">Nenhuma área de fresagem nos RDOs do período.</p>;
  const reais = fs.filter((f) => !f.semFresadora);
  const maior = (k: "participacao" | "m2Dia") => Math.max(...reais.map((f) => f[k] ?? -Infinity));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-[13px] text-[#1f2a44]">
        <thead>
          <tr>
            <th className="rounded-l-md bg-[#1f2a44] px-3 py-2.5 text-left text-xs font-bold uppercase text-white">Indicador</th>
            {fs.map((f, i) => (
              <th key={f.frota} className={`whitespace-nowrap bg-[#1f2a44] px-3 py-2.5 text-right text-xs font-bold text-white ${i === fs.length - 1 ? "rounded-r-md" : ""}`}>
                {f.frota}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LINHAS.map((l, li) => (
            <tr key={l.rotulo} className={li % 2 === 0 ? "bg-[#eef2f8]" : ""}>
              <td className={`whitespace-nowrap px-3 py-2.5 ${l.forte ? "font-bold" : ""}`}>{l.rotulo}</td>
              {fs.map((f) => (
                <td key={f.frota} className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${l.forte && reais.length > 1 && !f.semFresadora && f[l.forte] === maior(l.forte) ? "font-bold" : ""}`}>
                  {l.valor(f)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FresagemQuadro({ q }: { q: QuadroFresagem }) {
  const fs = q.fresadoras;
  return (
    <div className="space-y-4 text-[#1f2a44]">
      <div>
        <h1 className="text-[22px] font-extrabold uppercase leading-tight tracking-tight md:text-[28px]">
          {`FRESAGEM${q.cliente ? ` ${q.cliente}` : ""}`}
          <span className="mx-2 md:mx-3">|</span>
          PRODUÇÃO DAS FRESADORAS
        </h1>
        <p className="mt-1 text-[13px] text-[#5b6472]">
          {q.periodo.titulo}
          {fs.some((f) => !f.semFresadora) &&
            ` • ${fs.filter((f) => !f.semFresadora).map((f) => (f.equipe ? `${f.frota} (${f.equipe})` : f.frota)).join(" | ")}`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi rotulo="Área fresada" valor={`${fmtNum(q.area)} m²`} sub={`No diário: ${fmtNum(q.areaDiario)} m²`} />
        <Kpi rotulo="Volume fresado" valor={`${fmtNum(q.volume)} m³`} sub={`No diário: ${fmtNum(q.volumeDiario)} m³`} />
        <Kpi rotulo="Dias com fresagem" valor={String(q.dias)} />
        <Kpi rotulo="Média por dia" valor={q.mediaDia == null ? "—" : `${fmtNum(q.mediaDia, 1)} m²`} verde />
        <Kpi rotulo="Espessura média" valor={q.espMedia == null ? "—" : `${fmtNum(q.espMedia, 1)} cm`} />
      </div>

      {/* Até 3 fresadoras, gráfico e tabela lado a lado (como no controle de frotas); com mais, a tabela vai para baixo, na largura toda. */}
      <div className={`grid gap-4 ${fs.length <= 3 ? "lg:grid-cols-[1.6fr_1fr]" : ""}`}>
        <Painel titulo="Área fresada por dia e fresadora (m²)" extra={<Legenda fresadoras={fs} />}>
          <GraficoDias q={q} />
        </Painel>
        <Painel titulo="Produção por fresadora">
          <TabelaFresadoras q={q} />
          {q.destaque && (
            <div className="mt-4 rounded-md bg-[#e6f4ea] px-4 py-3 text-[13px] font-bold text-[#1e8449] shadow-[2px_3px_6px_rgba(15,23,42,0.15)]">
              {q.destaque}
            </div>
          )}
        </Painel>
      </div>

      <section className="rounded-lg bg-[#eef2f8] px-5 py-3 shadow-[2px_3px_6px_rgba(15,23,42,0.18)]">
        <p className="text-[13px] font-extrabold uppercase text-[#1f4e8c]">Leitura executiva</p>
        <p className="mt-1 text-[12.5px] leading-relaxed">{q.leitura.producao}</p>
        {q.leitura.espessuras && <p className="text-[12.5px] font-bold leading-relaxed">{q.leitura.espessuras}</p>}
      </section>
      <div className="h-1.5 rounded-full bg-[#2b579a]" />
    </div>
  );
}
