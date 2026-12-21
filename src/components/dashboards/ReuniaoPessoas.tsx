/**
 * Reunião de eficiência — PESSOAS (funcionários Fremix). Espelha a reunião de equipamentos:
 * KPIs no topo, filtro lateral (Por Função / Por Equipe), filtros de status, busca, tabela e modo Apresentação.
 * Fonte única: employees (origem PROPRIO) + posição de hoje (férias/afastados/alocação temporária) do Quadro Pessoas.
 * Salário fica oculto; só admin vê, e só depois de marcar "Mostrar salário".
 */
import { useNavState } from "@/hooks/useNavState";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minimize2, Search, Users, Briefcase, X } from "lucide-react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import { useQuadroProjecao } from "@/hooks/useQuadroProjecao";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { chaveEquipe, estaDemitido, rotuloEquipe } from "@/lib/quadroEquipes";
import { projetarPessoas } from "@/lib/quadroAlocacao";
import { toLocalISODate } from "@/lib/date-local";
import { carregarUltimoApontamento, JANELA_APONTAMENTO_DIAS, type UltimoApontamento } from "@/lib/ultimoApontamentoPessoas";
import { FONTE_LABEL, areaExcluida, norm } from "@/lib/centralOperacoes";

const FichaFuncionario = lazy(() => import("@/pages/FichaFuncionario"));

type Emp = {
  id: string; name: string; matricula: string | null; role: string | null; equipe: string | null;
  status: string | null; company_id: string | null; centro_custo?: string | null; salario: number | null; obs_geral: string | null;
  data_admissao: string | null;
};
type Apont = UltimoApontamento;
type Situ = "ativo" | "ferias" | "afastado" | "emprestado";
type Visao = "funcao" | "equipe";

const JANELA_DIAS = JANELA_APONTAMENTO_DIAS;
const SEM_FUNCAO = "Sem função";
const fmtData = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const diasAtras = (iso: string, hoje: string) => Math.round((Date.parse(hoje) - Date.parse(iso)) / 86400000);
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const SITU_LABEL: Record<Situ, { label: string; bg: string; fg: string }> = {
  ativo: { label: "Ativo", bg: "#dcfce7", fg: "#166534" },
  ferias: { label: "Férias", bg: "#e0f2fe", fg: "#075985" },
  afastado: { label: "Afastado", bg: "#ffedd5", fg: "#9a3412" },
  emprestado: { label: "Emprestado", bg: "#ede9fe", fg: "#5b21b6" },
};

function normStatus(v?: string | null): "ativo" | "afastado" | "ferias" {
  const s = (v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[_\s]/g, "").toLowerCase();
  if (s === "afastado" || s === "falta" || s === "disposicao") return "afastado";
  if (s === "ferias") return "ferias";
  return "ativo";
}

export default function ReuniaoPessoas() {
  const { profile } = useUserProfile();
  const companyId = profile?.company_id || null;
  const { isAdmin } = useIsAdmin();
  const { permissions } = usePermissions();
  const { toast } = useToast();
  const podeEditar = isAdmin || permissions?.modulo_programador === true;
  const hoje = useMemo(() => toLocalISODate(), []);

  const [emps, setEmps] = useState<Emp[]>([]);
  const [apont, setApont] = useState<Record<string, Apont>>({});
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState("");
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);

  const [visao, setVisao] = useNavState<Visao>("ReuniaoPessoas.visao", "funcao");
  const [grupo, setGrupo] = useNavState<string>("ReuniaoPessoas.grupo", "__todos__");
  const [filtroSitu, setFiltroSitu] = useNavState<"todos" | Situ | "sem_rdo">("ReuniaoPessoas.filtroSitu", "todos");
  const [busca, setBusca] = useNavState("ReuniaoPessoas.busca", "");
  const [mostrarSalario, setMostrarSalario] = useState(false);
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [editObsId, setEditObsId] = useState<string | null>(null);
  const [draftObs, setDraftObs] = useState("");
  const [salvandoId, setSalvandoId] = useState<string | null>(null);
  const [apresentacao, setApresentacao] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    if (!companyId) return;
    setLoading(true); setErro("");
    try {
      const db = supabase as any;
      const { data, error } = await db.from("employees")
        .select("id, name, matricula, role, equipe, status, company_id, centro_custo, salario, obs_geral, data_admissao")
        .eq("company_id", companyId).eq("origem", "PROPRIO").order("name").limit(5000);
      if (error) throw error;
      setEmps(((data || []) as Emp[]).filter((e) => !estaDemitido(e.status)));

      // Último apontamento: mesma regra da Central de Operações (RDO + diário + RDO Técnico + Programador).
      const mapa = await carregarUltimoApontamento(db, companyId, (data || []).filter((e: any) => !estaDemitido(e.status)).map((e: any) => ({ id: e.id, name: e.name, matricula: e.matricula, role: e.role, equipe: e.equipe, status: e.status, centro_custo: e.centro_custo, origem: "PROPRIO" })));
      setApont(mapa);
      setAtualizadoEm(new Date());
    } catch (e: any) {
      setErro(e?.message || "Falha ao carregar pessoas");
    } finally {
      setLoading(false);
    }
  }, [companyId]);
  useEffect(() => { void carregar(); }, [carregar]);

  // Mesma "posição de hoje" do Quadro Pessoas (férias/afastados/alocação temporária).
  const { projetadas } = useQuadroProjecao(companyId, emps, hoje);
  const base = useMemo(() => {
    const fonte = projetadas && projetadas.length ? projetadas : emps.map((e) => ({ ...e } as any));
    return (fonte as any[]).filter((p) => !estaDemitido(p.status) && chaveEquipe(p.equipe) !== "demitidos").map((p) => {
      const original = emps.find((e) => e.id === p.id);
      const st = normStatus(original?.status ?? p.status);
      const situ: Situ = p.situacao === "ferias" ? "ferias" : p.situacao === "afastado" ? "afastado"
        : p.situacao === "emprestado" ? "emprestado" : st === "ferias" ? "ferias" : st === "afastado" ? "afastado" : "ativo";
      return { ...(original || p), equipeHoje: (p.equipe as string | null) ?? original?.equipe ?? null, equipeOrigem: (p.equipeOrigem as string | null) ?? null, situ } as Emp & { equipeHoje: string | null; equipeOrigem: string | null; situ: Situ };
    });
  }, [projetadas, emps]);

  // Mesma regra da Central: administrativos, ajudantes e áreas excluídas (GRU, COPASA, manutenção, SST...) não são cobrados de RDO.
  const monitorado = (p: Emp) => !areaExcluida(p.equipe, p.centro_custo) && !/ADMINISTRATIV|AJUDANTE/.test(norm(p.role));
  const semRdo = (id: string) => { const a = apont[id]; return !a || diasAtras(a.data, hoje) > 3; };

  const grupos = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of base) {
      const k = visao === "funcao" ? (p.role?.trim() || SEM_FUNCAO) : rotuloEquipe(p.equipeHoje);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
  }, [base, visao]);

  const linhas = useMemo(() => {
    const q = chaveEquipe(busca);
    return base.filter((p) => {
      if (grupo !== "__todos__") {
        const k = visao === "funcao" ? (p.role?.trim() || SEM_FUNCAO) : rotuloEquipe(p.equipeHoje);
        if (k !== grupo) return false;
      }
      if (filtroSitu === "sem_rdo") { if (p.situ !== "ativo" || !monitorado(p) || !semRdo(p.id)) return false; }
      else if (filtroSitu !== "todos" && p.situ !== filtroSitu) return false;
      if (q && !chaveEquipe(`${p.name} ${p.matricula || ""} ${p.role || ""} ${p.equipeHoje || ""}`).includes(q)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, grupo, visao, filtroSitu, busca, apont]);

  const kpi = useMemo(() => {
    const c = (s: Situ) => base.filter((p) => p.situ === s).length;
    return {
      total: base.length, ativos: c("ativo"), ferias: c("ferias"), afastados: c("afastado"), emprestados: c("emprestado"),
      semEquipe: base.filter((p) => !p.equipeHoje?.trim()).length,
      semRdo: base.filter((p) => p.situ === "ativo" && monitorado(p) && semRdo(p.id)).length,
      folha: base.reduce((s, p) => s + Number(p.salario || 0), 0),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, apont]);

  const salvarObs = async (id: string) => {
    setSalvandoId(id);
    try {
      const valor = draftObs.trim() || null;
      const { error } = await (supabase as any).from("employees").update({ obs_geral: valor }).eq("id", id);
      if (error) throw error;
      setEmps((prev) => prev.map((e) => (e.id === id ? { ...e, obs_geral: valor } : e)));
      setEditObsId(null);
    } catch (e: any) {
      toast({ title: "Falha ao salvar observação", description: e?.message || "Sem permissão ou erro de rede", variant: "destructive" });
    } finally { setSalvandoId(null); }
  };

  const alternarApresentacao = async () => {
    const el = raiz.current;
    if (!apresentacao) {
      setApresentacao(true);
      try { await el?.requestFullscreen?.(); } catch { /* segue sem tela cheia */ }
    } else {
      setApresentacao(false);
      try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* ok */ }
    }
  };
  useEffect(() => {
    const aoSair = () => { if (!document.fullscreenElement) setApresentacao(false); };
    document.addEventListener("fullscreenchange", aoSair);
    return () => document.removeEventListener("fullscreenchange", aoSair);
  }, []);

  const fs = apresentacao ? 15 : 12;
  const cols = mostrarSalario && isAdmin
    ? "1.7fr 1.2fr 1.5fr 110px 100px 1.6fr 1.3fr"
    : "1.7fr 1.2fr 1.5fr 110px 1.6fr 1.3fr";
  const chip = (ativo: boolean): React.CSSProperties => ({ padding: "6px 12px", borderRadius: 999, border: "1px solid #cbd5e1", background: ativo ? "#0f172a" : "#fff", color: ativo ? "#fff" : "#0f172a", fontWeight: 600, fontSize: 13, cursor: "pointer" });

  return (
    <div ref={raiz} style={{ background: "hsl(var(--page-bg))", fontFamily: "Inter, sans-serif", display: "flex", flexDirection: "column", height: apresentacao ? "100vh" : "calc(100vh - 150px)" }}>
      {/* KPIs */}
      <div style={{ background: "var(--brand-header)", color: "#fff", padding: "10px 16px", display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
        <b style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 15 }}>Reunião de eficiência — Pessoas</b>
        <span><b style={{ fontSize: 20, color: "#60a5fa" }}>{kpi.total}</b> <small>total</small></span>
        <span><b style={{ fontSize: 20, color: "#4ade80" }}>{kpi.ativos}</b> <small>ativos</small></span>
        <span><b style={{ fontSize: 20, color: "#38bdf8" }}>{kpi.ferias}</b> <small>férias</small></span>
        <span><b style={{ fontSize: 20, color: "#fb923c" }}>{kpi.afastados}</b> <small>afastados</small></span>
        <span><b style={{ fontSize: 20, color: "#facc15" }}>{kpi.semEquipe}</b> <small>sem equipe</small></span>
        <span><b style={{ fontSize: 20, color: "#f87171" }}>{kpi.semRdo}</b> <small>sem registro &gt; 3 dias</small></span>
        {mostrarSalario && isAdmin && <span style={{ color: "#fb923c" }}><b style={{ fontSize: 16 }}>{brl(kpi.folha)}</b> <small>salários/mês</small></span>}
        <span style={{ flex: 1 }} />
        <button type="button" onClick={alternarApresentacao} style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,.35)", background: "transparent", color: "#fff", fontWeight: 600, cursor: "pointer" }}>
          {apresentacao ? <><Minimize2 size={14} /> Sair</> : <><Maximize2 size={14} /> Apresentação</>}
        </button>
      </div>

      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* Lateral */}
        <aside style={{ width: 230, background: "#092239", padding: 10, overflowY: "auto", flexShrink: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
            {([["funcao", "Por Função", Briefcase], ["equipe", "Por Equipe", Users]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => { setVisao(id); setGrupo("__todos__"); }}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: 10, border: "none", cursor: "pointer", fontWeight: 700, background: visao === id ? "#006C88" : "#0A344E", color: "#fff", textAlign: "left" }}>
                <Icon size={16} /> {label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setGrupo("__todos__")} style={{ width: "100%", display: "flex", justifyContent: "space-between", padding: "8px 10px", marginBottom: 4, borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 700, background: grupo === "__todos__" ? "#006C88" : "#0A344E", color: "#fff" }}>
            <span>Todos</span><span>{base.length}</span>
          </button>
          {grupos.map(([nome, qtd]) => (
            <button key={nome} type="button" onClick={() => setGrupo(nome)} title={nome}
              style={{ width: "100%", display: "flex", justifyContent: "space-between", gap: 6, padding: "8px 10px", marginBottom: 4, borderRadius: 8, border: "none", cursor: "pointer", background: grupo === nome ? "#006C88" : "#0A344E", color: "#e2e8f0", fontSize: 13 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nome}</span><span>{qtd}</span>
            </button>
          ))}
        </aside>

        {/* Conteúdo */}
        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", padding: 12, gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            {([["todos", "Todos"], ["ativo", "Ativos"], ["ferias", "Férias"], ["afastado", "Afastados"], ["emprestado", "Emprestados"], ["sem_rdo", "Sem registro > 3 dias"]] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setFiltroSitu(id as any)} style={chip(filtroSitu === id)}>{label}</button>
            ))}
            <span style={{ flex: 1 }} />
            {isAdmin && (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: mostrarSalario ? "#f97316" : "#64748b", cursor: "pointer" }}>
                <input type="checkbox" checked={mostrarSalario} onChange={(e) => setMostrarSalario(e.target.checked)} style={{ accentColor: "#f97316" }} /> Mostrar salário
              </label>
            )}
          </div>
          <div style={{ position: "relative" }}>
            <Search size={16} style={{ position: "absolute", left: 12, top: 11, color: "#94a3b8" }} />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, matrícula, função ou equipe…" style={{ width: "100%", height: 38, borderRadius: 10, border: "1px solid #e2e8f0", padding: "0 12px 0 34px", background: "#fff" }} />
          </div>

          {erro && <p role="alert" style={{ color: "#991b1b", background: "#fee2e2", padding: 10, borderRadius: 8, fontSize: 13 }}>{erro}</p>}
          <p style={{ fontSize: 12, color: "#64748b", margin: 0 }}>
            {loading ? "Carregando…" : `${linhas.length} pessoa(s)`} · último apontamento = última presença em RDO, diário, RDO Técnico ou Programador nos últimos {JANELA_DIAS} dias
            {atualizadoEm ? ` · atualizado ${atualizadoEm.toLocaleTimeString("pt-BR")}` : ""}
            {" · "}<button type="button" onClick={() => void carregar()} style={{ color: "hsl(var(--primary))", fontWeight: 600, cursor: "pointer", background: "none", border: "none", padding: 0 }}>atualizar</button>
          </p>

          <div style={{ flex: 1, overflow: "auto", background: "#fff", borderRadius: 14, boxShadow: "0 2px 12px rgba(0,0,0,.07)" }}>
            <div style={{ display: "grid", gridTemplateColumns: cols, gap: 8, padding: "9px 14px", background: "#f1f5f9", borderBottom: "2px solid #e2e8f0", position: "sticky", top: 0, zIndex: 2, fontSize: 11, fontWeight: 700, color: "#475569", letterSpacing: .4 }}>
              <span>NOME</span><span>FUNÇÃO</span><span>EQUIPE</span><span>STATUS</span>{mostrarSalario && isAdmin && <span>SALÁRIO</span>}<span>ÚLTIMO APONTAMENTO</span><span>OBSERVAÇÃO</span>
            </div>
            {linhas.map((p, i) => {
              const a = apont[p.id];
              const dias = a ? diasAtras(a.data, hoje) : null;
              const nm = !monitorado(p);
              const cor = p.situ !== "ativo" || (nm && !a) ? "#64748b" : dias === null || dias > 3 ? "#b91c1c" : dias > 1 ? "#b45309" : "#166534";
              const s = SITU_LABEL[p.situ];
              return (
                <div key={p.id} style={{ display: "grid", gridTemplateColumns: cols, gap: 8, padding: "9px 14px", alignItems: "center", background: p.situ !== "ativo" ? "#fff7ed" : i % 2 ? "#f8fafc" : "#fff", fontSize: fs, borderBottom: "1px solid #f1f5f9" }}>
                  <button type="button" onClick={() => setFichaId(p.id)} title="Abrir ficha" style={{ textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                    <b style={{ color: "#092239", fontFamily: "Inter, system-ui, sans-serif" }}>{p.name}</b>
                    {p.matricula && <div style={{ fontSize: fs - 2, color: "#64748b" }}>Mat. {p.matricula}</div>}
                  </button>
                  <span style={{ color: "#374151", fontWeight: 600 }}>{p.role || "—"}</span>
                  <span style={{ color: "#092239", fontWeight: 600 }}>
                    {rotuloEquipe(p.equipeHoje)}
                    {p.equipeOrigem && <div style={{ fontSize: fs - 2, color: "#6d28d9" }}>origem: {p.equipeOrigem}</div>}
                  </span>
                  <span><span style={{ background: s.bg, color: s.fg, padding: "2px 8px", borderRadius: 16, fontSize: fs - 1, fontWeight: 700 }}>{s.label}</span></span>
                  {mostrarSalario && isAdmin && <span style={{ fontWeight: 600 }}>{p.salario ? brl(Number(p.salario)) : "—"}</span>}
                  <span style={{ color: cor, fontWeight: 600 }}>
                    {p.situ !== "ativo" ? "—" : a ? <>{dias === 0 ? "Hoje" : dias === 1 ? "Ontem" : `Há ${dias} dias`}<div style={{ fontWeight: 400, fontSize: fs - 2 }}>{fmtData(a.data)}{a.fonte ? ` · ${FONTE_LABEL[a.fonte]}` : ""}{a.obra ? ` · ${a.obra}` : ""}</div></> : nm ? <span style={{ fontWeight: 400 }}>Não cobrado de RDO</span> : `Sem registro há +${JANELA_DIAS} dias`}
                  </span>
                  <div>
                    {podeEditar && editObsId === p.id ? (
                      <input autoFocus value={draftObs} disabled={salvandoId === p.id} placeholder="Observação (Enter salva, Esc cancela)"
                        onChange={(e) => setDraftObs(e.target.value)} onBlur={() => setEditObsId(null)}
                        onKeyDown={(e) => { if (e.key === "Enter") void salvarObs(p.id); if (e.key === "Escape") setEditObsId(null); }}
                        style={{ width: "100%", height: 30, borderRadius: 8, border: "1px solid #d1d5db", padding: "0 8px", fontSize: 12 }} />
                    ) : (
                      <button type="button" disabled={!podeEditar} onClick={() => { setEditObsId(p.id); setDraftObs(p.obs_geral || ""); }} title={podeEditar ? "Clique para editar" : undefined}
                        style={{ background: "none", border: "none", padding: 0, textAlign: "left", cursor: podeEditar ? "pointer" : "default", color: p.obs_geral ? "#374151" : "#9ca3af", fontSize: fs - 1 }}>
                        {p.obs_geral || (podeEditar ? "adicionar observação" : "—")}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {!loading && linhas.length === 0 && <p style={{ padding: 24, textAlign: "center", color: "#64748b" }}>Nenhuma pessoa para este filtro.</p>}
          </div>
        </main>
      </div>

      <Sheet open={!!fichaId} onOpenChange={(o) => { if (!o) setFichaId(null); }}>
        <SheetContent side="right" className="w-full sm:max-w-2xl p-0 overflow-y-auto [&>button.absolute]:hidden">
          <SheetTitle className="sr-only">Ficha do funcionário</SheetTitle>
          <SheetDescription className="sr-only">Ficha completa do funcionário, sem sair da reunião</SheetDescription>
          {fichaId && (
            <Suspense fallback={<div className="h-64 flex items-center justify-center text-sm text-muted-foreground">Carregando ficha…</div>}>
              <FichaFuncionario embedded funcionarioId={fichaId} onClose={() => setFichaId(null)}
                onSalvo={(id, patch) => { setEmps((prev) => prev.map((e) => (e.id === id ? { ...e, equipe: patch.equipe ?? e.equipe, status: patch.status ?? e.status } : e))); }} />
            </Suspense>
          )}
        </SheetContent>
      </Sheet>
      {apresentacao && <button type="button" onClick={alternarApresentacao} aria-label="Sair da apresentação" style={{ position: "fixed", right: 12, bottom: 12, zIndex: 50, background: "#0f172a", color: "#fff", borderRadius: 999, padding: 8, border: "none", cursor: "pointer" }}><X size={16} /></button>}
    </div>
  );
}
