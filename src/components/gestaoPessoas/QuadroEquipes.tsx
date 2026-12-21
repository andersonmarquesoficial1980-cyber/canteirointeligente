import { useNavState } from "@/hooks/useNavState";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext, DragOverlay, MeasuringStrategy, MouseSensor, TouchSensor, closestCorners, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { Loader2, GripVertical, Eye, EyeOff, SlidersHorizontal, ChevronLeft, ChevronRight, ClipboardPlus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { LARGURA_PADRAO, chaveColuna, colunasVisiveis, funcaoDe, inserirAntes, limitarLargura, montarColunas, moverChave, ordenarColunas, ordenarPessoas, SEM_EQUIPE, type ModoCards, type ColunaQuadro, type PessoaQuadro } from "@/lib/quadroEquipes";
import { formatarDataBR, rotuloSituacao, type PessoaProjetada, type ResumoEquipe } from "@/lib/quadroAlocacao";
import { rotuloPrioridade, type Vaga } from "@/lib/vagasContratacao";
import { rotuloPendencia, semDestino as calcSemDestino, tomPendencia, type PendenciaQuadro, type TomPendencia } from "@/lib/quadroPendencias";

const TOM: Record<TomPendencia, { bg: string; text: string; borda: string }> = {
  critico: { bg: "#fee2e2", text: "#991b1b", borda: "#fca5a5" },
  atencao: { bg: "#ffedd5", text: "#9a3412", borda: "#fdba74" },
  info: { bg: "#fef9c3", text: "#854d0e", borda: "#fde047" },
};

export type PessoaCard = PessoaQuadro & PessoaProjetada & { foto_url?: string | null };

type Props = {
  pessoas: PessoaCard[];
  catalogo: string[];
  busca: string;
  /** Somente quem tem permissão de Programador arrasta; os demais só visualizam. */
  podeMover: boolean;
  movendoId: string | null;
  custoDe: (p: PessoaCard) => number;
  statusVisual: (p: PessoaCard) => { label: string; bg: string; text: string } | null;
  onMover: (pessoa: PessoaCard, destino: string) => void;
  onAbrir: (id: string) => void;
  ocultas: ReadonlySet<string>;
  onAlternarColuna: (chave: string) => void;
  onMostrarTodas: () => void;
  avisoPreferencia?: string;
  /** Ordem salva (chaves), largura por coluna e ações — preferência de visualização, vale para qualquer usuário. */
  ordem: string[];
  larguras: Record<string, number>;
  onOrdem: (ordem: string[]) => void;
  onLargura: (chave: string, px: number | null) => void;
  onLarguraTodas: (chaves: string[], px: number) => void;
  onRestaurarLayout: () => void;
  layoutPersonalizado: boolean;
  modoCards: ModoCards;
  ordemCards: Record<string, string[]>;
  onModoCards: (modo: ModoCards) => void;
  onOrdemCards: (coluna: string, ids: string[]) => void;
  /** Pendências abertas por funcionário (mesma fila de Pendências RH). */
  pendencias?: Record<string, PendenciaQuadro[]>;
  onPendencia?: (pessoa: PessoaCard) => void;
  /** Efetivo da equipe (quem pertence a ela mas está fora: férias, afastado, emprestado). */
  resumoColuna?: (chave: string) => ResumoEquipe | null;
  /** Confirmar retorno de quem terminou o empréstimo temporário (só com permissão de Programador). */
  onConfirmarRetorno?: (pessoa: PessoaCard) => void;
  /** Textos do domínio. Padrão = funcionários (Gestão de Pessoas); Frotas passa os de equipamentos. */
  rotulos?: Partial<Rotulos>;
  /** Vagas de contratação abertas da equipe (cartões “A contratar”). Omitir = recurso desligado. */
  vagasColuna?: (chave: string) => Vaga[];
  onVaga?: (vaga: Vaga) => void;
  /** OGS atual da equipe (rótulo no topo da coluna). Retornar null = coluna sem OGS (Sem equipe/Férias/Afastados). */
  ogsColuna?: (chave: string, nome: string) => { ogs: string | null; atualizadoEm: string | null } | null;
  /** Editar a OGS (só com permissão de Programador). Omitir = somente leitura. */
  onEditarOgs?: (equipe: string, valor: string) => Promise<void>;
};

export type Rotulos = {
  item: string; itens: string; nenhum: string; agrupar: string; custo: string; programador: string;
  iniciais: (p: PessoaCard) => string;
};
const ROTULOS_PESSOAS: Rotulos = {
  item: "funcionário", itens: "funcionários", nenhum: "Nenhum funcionário", agrupar: "Função",
  custo: "Custo mensal", programador: "WF Programador", iniciais: (p) => iniciais(p.name),
};

const PREFIXO_CARD = "p:";
const PREFIXO_COLUNA = "col:";
// Cursor sobre uma coluna decide o destino; se não houver, cai na maior sobreposição.
const colisao: CollisionDetection = (args) => {
  const ativoColuna = String(args.active.id).startsWith(PREFIXO_COLUNA);
  const containers = args.droppableContainers.filter((c) => {
    const id = String(c.id);
    return ativoColuna ? !id.startsWith(PREFIXO_CARD) : id !== PREFIXO_CARD + String(args.active.id);
  });
  const a = { ...args, droppableContainers: containers };
  const dentro = pointerWithin(a);
  if (!ativoColuna) {
    const card = dentro.find((c) => String(c.id).startsWith(PREFIXO_CARD));
    if (card) return [card];
  }
  if (dentro.length) return dentro;
  const inter = rectIntersection(a);
  if (inter.length) return inter;
  // Cursor numa fresta entre colunas: escolhe a coluna mais próxima em vez de largar sem destino.
  return closestCorners({ ...a, droppableContainers: containers.filter((c) => !String(c.id).startsWith(PREFIXO_CARD)) });
};
const MEDIDA = { droppable: { strategy: MeasuringStrategy.Always } };
const LIMITE_CLIQUE = 5;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const iniciais = (nome: string) => nome.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase();

function Card({ p, podeArrastar, podeMover, movendo, badge, onAbrir, sobreposto, pendencias = [], semDestino = false, onPendencia, inicial, onConfirmarRetorno }: {
  inicial: string;
  p: PessoaCard; podeArrastar: boolean; podeMover: boolean; movendo: boolean; sobreposto?: boolean;
  pendencias?: PendenciaQuadro[]; semDestino?: boolean; onPendencia?: (p: PessoaCard) => void; onConfirmarRetorno?: (p: PessoaCard) => void;
  badge: { label: string; bg: string; text: string } | null; onAbrir: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({ id: p.id, disabled: !podeArrastar || movendo });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: PREFIXO_CARD + p.id, disabled: sobreposto });
  // Ref ESTÁVEL: função nova a cada render fazia o dnd-kit desregistrar/medir de novo todos os cards durante o arrasto.
  const setNodeRef = useCallback((el: HTMLElement | null) => { setDragRef(el); setDropRef(el); }, [setDragRef, setDropRef]);
  const inicioClique = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      ref={sobreposto ? undefined : setNodeRef}
      {...(sobreposto ? {} : { ...attributes, ...listeners })}
      onPointerDownCapture={(e) => { inicioClique.current = { x: e.clientX, y: e.clientY }; }}
      onDragStart={(e) => e.preventDefault()}
      onClick={(e) => {
        if (isDragging) return;
        const ini = inicioClique.current;
        inicioClique.current = null;
        // Só é clique se o cursor quase não andou; senão foi um arrasto/tremida e não deve abrir nada.
        if (ini && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) > LIMITE_CLIQUE) return;
        onAbrir(p.id);
      }}
      title={podeMover ? "Arraste para outra equipe ou para cima/baixo · clique para abrir a ficha" : podeArrastar ? "Arraste para cima/baixo para reordenar · clique para abrir a ficha" : "Clique para abrir a ficha"}
      style={{
        background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: "8px 10px",
        display: "flex", alignItems: "center", gap: 8, cursor: podeArrastar ? "grab" : "pointer",
        opacity: isDragging ? 0.35 : movendo ? 0.6 : 1, touchAction: podeArrastar ? "none" : "auto",
        userSelect: "none", WebkitUserSelect: "none",
        // inset shadow: não muda a altura do card (a borda de 3px empurrava os cards de baixo e desalinhava o alvo).
        ...(isOver && !isDragging ? { boxShadow: "inset 0 3px 0 #3b82f6" } : {}),
        ...(isOver && !isDragging ? {} : { boxShadow: sobreposto ? "0 8px 24px rgba(0,0,0,0.18)" : "0 1px 2px rgba(0,0,0,0.04)" }),
      }}
    >
      {podeArrastar && <GripVertical size={14} color="#cbd5e1" style={{ flexShrink: 0 }} />}
      <div style={{ width: 28, height: 28, borderRadius: "50%", background: "#e2e8f0", color: "#475569", fontSize: 10, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        {inicial}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: "#1e293b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</p>
        <p style={{ fontSize: 10, color: "#64748b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {p.role || "Sem função"}{p.matricula ? ` · Mat. ${p.matricula}` : ""}
        </p>
        {p.situacao && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4, alignItems: "center" }}>
            <span
              title={`${rotuloSituacao(p.situacao)} · equipe de origem: ${p.equipeOrigem || "não identificada"}${p.situacao === "emprestado" && p.fimPrevisto ? ` · retorno previsto ${formatarDataBR(p.fimPrevisto)}` : ""}`}
              style={{ fontSize: 9, fontWeight: 800, padding: "1px 6px", borderRadius: 999, background: "#eef2ff", color: "#3730a3", border: "1px solid #c7d2fe", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {p.equipeOrigem ? `de ${p.equipeOrigem}` : "origem não identificada"}
            </span>
            {p.situacao === "emprestado" && p.fimPrevisto && !p.aguardandoRetorno && (
              <span style={{ fontSize: 9, color: "#64748b" }}>até {formatarDataBR(p.fimPrevisto)}</span>
            )}
            {p.aguardandoRetorno && (
              <span title="O fim previsto já passou. Confirme o retorno para devolver à equipe de origem." style={{ fontSize: 9, fontWeight: 800, padding: "1px 6px", borderRadius: 999, background: "#fef3c7", color: "#92400e", border: "1px solid #fcd34d" }}>
                Retorno previsto {formatarDataBR(p.fimPrevisto)}
              </span>
            )}
            {p.aguardandoRetorno && onConfirmarRetorno && !sobreposto && (
              <button
                onClick={(e) => { e.stopPropagation(); onConfirmarRetorno(p); }}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                style={{ fontSize: 9, fontWeight: 800, padding: "1px 6px", borderRadius: 6, border: "1px solid #059669", color: "#047857", background: "#ecfdf5", cursor: "pointer" }}
              >
                Confirmar retorno
              </button>
            )}
          </div>
        )}
        {(pendencias.length > 0 || semDestino) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
            {pendencias.slice(0, 1).map((pd) => {
              const t = TOM[tomPendencia(pd)];
              return (
                <span
                  key={pd.id}
                  title={`${rotuloPendencia(pd)} · ${pd.status === "em_analise" ? "em análise" : "aberta"} · prioridade ${pd.prioridade}${pd.data_efetiva ? ` · previsto ${pd.data_efetiva.split("-").reverse().join("/")}` : ""}\n${pd.justificativa}${pd.solicitado_por_nome ? `\nSolicitado por ${pd.solicitado_por_nome}` : ""}`}
                  style={{ fontSize: 9, fontWeight: 800, padding: "1px 6px", borderRadius: 999, background: t.bg, color: t.text, border: `1px solid ${t.borda}`, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {tomPendencia(pd) === "critico" ? "⚠ " : ""}{rotuloPendencia(pd)}
                </span>
              );
            })}
            {pendencias.length > 1 && <span style={{ fontSize: 9, fontWeight: 800, color: "#854d0e" }} title={`Outras abertas (histórico completo na ficha):\n${pendencias.slice(1).map(rotuloPendencia).join("\n")}`}>+{pendencias.length - 1}</span>}
            {semDestino && (
              <span title="Sem equipe e sem nenhuma pendência: o destino deste funcionário ainda não foi definido" style={{ fontSize: 9, fontWeight: 800, padding: "1px 6px", borderRadius: 999, border: "1px dashed #d97706", color: "#b45309", background: "#fffbeb" }}>
                Sem destino definido
              </span>
            )}
          </div>
        )}
      </div>
      {badge && (
        <span style={{ fontSize: 9, fontWeight: 800, padding: "2px 6px", borderRadius: 999, background: badge.bg, color: badge.text, flexShrink: 0 }}>{badge.label}</span>
      )}
      {onPendencia && !sobreposto && (
        <button
          onClick={(e) => { e.stopPropagation(); onPendencia(p); }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title="Registrar pendência (demitir, alocar, férias...)"
          aria-label={`Registrar pendência de ${p.name}`}
          style={{ padding: 4, borderRadius: 6, color: pendencias.length ? "#b45309" : "#94a3b8", flexShrink: 0, cursor: "pointer" }}
        >
          <ClipboardPlus size={15} />
        </button>
      )}
      {movendo && <Loader2 size={14} className="animate-spin" color="#64748b" />}
    </div>
  );
}

/** OGS atual da equipe no topo da coluna: só o número; clicar edita (Programador). */
function OgsEquipe({ nome, info, onEditar }: { nome: string; info: { ogs: string | null; atualizadoEm: string | null }; onEditar?: (equipe: string, valor: string) => Promise<void> }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const [salvando, setSalvando] = useState(false);
  const quando = info.atualizadoEm ? new Date(info.atualizadoEm).toLocaleDateString("pt-BR") : "";
  const parar = (e: React.SyntheticEvent) => e.stopPropagation();
  const confirmar = async () => {
    if (!onEditar || salvando) return;
    if (valor.trim() === (info.ogs || "")) { setEditando(false); return; }
    setSalvando(true);
    try { await onEditar(nome, valor); setEditando(false); } catch { /* aviso já exibido */ } finally { setSalvando(false); }
  };
  if (editando) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2 }} onPointerDown={parar} onMouseDown={parar} onClick={parar}>
        <input autoFocus value={valor} maxLength={40} disabled={salvando} aria-label={`OGS da equipe ${nome}`} placeholder="Nº da OGS"
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") confirmar(); if (e.key === "Escape") setEditando(false); }}
          style={{ fontSize: 11, width: 90, height: 22, border: "1px solid #94a3b8", borderRadius: 6, padding: "0 6px", background: "white" }} />
        <button onClick={confirmar} disabled={salvando} style={{ fontSize: 10, fontWeight: 800, color: "#065f46" }}>{salvando ? "…" : "Salvar"}</button>
        <button onClick={() => setEditando(false)} disabled={salvando} style={{ fontSize: 10, color: "#64748b" }}>Cancelar</button>
      </div>
    );
  }
  const texto = info.ogs ? `OGS ${info.ogs}` : "OGS não informada";
  const dica = info.ogs ? `OGS atual da equipe${quando ? ` · atualizada em ${quando}` : ""}${onEditar ? " · clique para alterar" : ""}` : onEditar ? "Clique para informar a OGS atual da equipe" : "OGS não informada";
  return (
    <p style={{ marginTop: 2 }} onPointerDown={parar} onMouseDown={parar}>
      <button type="button" disabled={!onEditar} title={dica} onClick={() => { setValor(info.ogs || ""); setEditando(true); }}
        style={{ fontSize: 10, fontWeight: 800, color: info.ogs ? "#1d4ed8" : "#94a3b8", background: info.ogs ? "#dbeafe" : "transparent", border: info.ogs ? "none" : "1px dashed #cbd5e1", borderRadius: 6, padding: "1px 6px", cursor: onEditar ? "pointer" : "default" }}>
        {texto}{info.ogs && quando ? <span style={{ fontWeight: 500, color: "#64748b" }}> · {quando}</span> : null}
      </button>
    </p>
  );
}

function Coluna({ coluna, ogsInfo, onEditarOgs, custo, custoRotulo, resumo, semDestinoQtd = 0, vagasQtd = 0, destaqueAtivo, arrastandoColuna, largura, onLargura, onOcultar, children }: {
  coluna: ColunaQuadro<PessoaCard>; ogsInfo: { ogs: string | null; atualizadoEm: string | null } | null; onEditarOgs?: (equipe: string, valor: string) => Promise<void>; custo?: number; custoRotulo: string; resumo?: ResumoEquipe | null; semDestinoQtd?: number; vagasQtd?: number; destaqueAtivo: boolean; arrastandoColuna: boolean;
  largura: number; onLargura: (px: number | null) => void; onOcultar: () => void; children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: coluna.chave });
  const { attributes, listeners, setNodeRef: setHandleRef, isDragging } = useDraggable({ id: PREFIXO_COLUNA + coluna.chave });
  const [ao_vivo, setAoVivo] = useState<number | null>(null);
  const largAtual = ao_vivo ?? largura;
  const corDestino = arrastandoColuna ? { bg: "#eff6ff", borda: "#3b82f6" } : { bg: "#ecfdf5", borda: "#10b981" };

  const iniciarRedimensao = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const alvo = e.currentTarget;
    alvo.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const l0 = largAtual;
    let ultimo = l0;
    const mover = (ev: PointerEvent) => { ultimo = limitarLargura(l0 + ev.clientX - x0); setAoVivo(ultimo); };
    const soltar = () => {
      alvo.removeEventListener("pointermove", mover);
      alvo.removeEventListener("pointerup", soltar);
      alvo.removeEventListener("pointercancel", soltar);
      if (ultimo !== l0) onLargura(ultimo);
      setAoVivo(null);
    };
    alvo.addEventListener("pointermove", mover);
    alvo.addEventListener("pointerup", soltar);
    alvo.addEventListener("pointercancel", soltar);
  };

  return (
    <section
      ref={setNodeRef}
      style={{
        position: "relative", width: largAtual, flexShrink: 0, background: isOver ? corDestino.bg : "#f1f5f9", borderRadius: 14, padding: 10,
        border: isOver ? `2px dashed ${corDestino.borda}` : destaqueAtivo ? "2px dashed #cbd5e1" : "2px solid transparent",
        display: "flex", flexDirection: "column", maxHeight: "calc(100vh - 230px)", opacity: isDragging ? 0.45 : 1,
      }}
    >
      <header style={{ marginBottom: 8, padding: "0 2px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
            <button
              ref={setHandleRef}
              {...attributes}
              {...listeners}
              title="Arraste para mudar a posição desta equipe"
              aria-label={`Mover coluna ${coluna.nome}`}
              style={{ padding: 2, borderRadius: 6, color: "#94a3b8", cursor: "grab", touchAction: "none", flexShrink: 0 }}
            >
              <GripVertical size={14} />
            </button>
            <h3 style={{ fontSize: 12, fontWeight: 800, color: coluna.chave === SEM_EQUIPE ? "#b45309" : "#065f46", textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={coluna.nome}>{coluna.nome}</h3>
          </div>
          <span style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
            <span style={{ fontSize: 11, fontWeight: 800, background: "white", borderRadius: 999, padding: "1px 8px", color: "#334155" }}>{coluna.pessoas.length}</span>
            <button onClick={onOcultar} title="Ocultar esta equipe do quadro" aria-label={`Ocultar ${coluna.nome}`} style={{ padding: 3, borderRadius: 6, color: "#94a3b8" }}>
              <EyeOff size={13} />
            </button>
          </span>
        </div>
        {ogsInfo && <OgsEquipe nome={coluna.nome} info={ogsInfo} onEditar={onEditarOgs} />}
        {custo !== undefined && <p style={{ fontSize: 10, color: "#0f766e", fontWeight: 700 }}>{custoRotulo}: {brl(custo)}</p>}
        {vagasQtd > 0 && <p style={{ fontSize: 10, color: "#b45309", fontWeight: 800 }}>{vagasQtd} vaga(s) a contratar</p>}
        {semDestinoQtd > 0 && <p style={{ fontSize: 10, color: "#b45309", fontWeight: 800 }}>{semDestinoQtd} sem destino definido</p>}
        {resumo && (
          <details style={{ marginTop: 2 }}>
            <summary style={{ fontSize: 10, color: "#92400e", fontWeight: 800, cursor: "pointer" }} title="Quem pertence a esta equipe mas está fora dela agora">
              Efetivo: {resumo.presentes} de {resumo.nominal} ({resumo.fora.length} fora)
            </summary>
            <ul style={{ margin: "4px 0 0", padding: 0, listStyle: "none", fontSize: 10, color: "#475569" }}>
              {resumo.fora.map((f) => (
                <li key={f.id} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`${f.name} — ${f.destino}`}>
                  {f.name} <span style={{ color: "#94a3b8" }}>→ {f.situacao === "emprestado" ? f.destino : rotuloSituacao(f.situacao)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </header>
      <div data-quadro-lista style={{ display: "flex", flexDirection: "column", gap: 6, overflowY: "auto", minHeight: 40 }}>{children}</div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Largura da coluna ${coluna.nome}`}
        title="Arraste para ajustar a largura · duplo clique restaura"
        onPointerDown={iniciarRedimensao}
        onDoubleClick={() => onLargura(null)}
        style={{ position: "absolute", top: 0, right: -2, width: 10, height: "100%", cursor: "col-resize", touchAction: "none", display: "flex", justifyContent: "center", alignItems: "center", zIndex: 5 }}
      >
        <span style={{ width: 3, height: 36, borderRadius: 3, background: ao_vivo !== null ? "#10b981" : "#cbd5e1" }} />
      </div>
    </section>
  );
}

export default function QuadroEquipes({ pessoas, catalogo, busca, podeMover, movendoId, custoDe, statusVisual, onMover, onAbrir, ocultas, onAlternarColuna, onMostrarTodas, avisoPreferencia, ordem, larguras, onOrdem, onLargura, onLarguraTodas, onRestaurarLayout, layoutPersonalizado, modoCards, ordemCards, onModoCards, onOrdemCards, pendencias: pendenciasProp, onPendencia, resumoColuna, onConfirmarRetorno, rotulos: rotulosProp, vagasColuna, onVaga, ogsColuna, onEditarOgs }: Props) {
  const R: Rotulos = { ...ROTULOS_PESSOAS, ...rotulosProp };
  const pendencias = useMemo(() => pendenciasProp ?? {}, [pendenciasProp]);
  const [soPendencia, setSoPendencia] = useNavState("QuadroEquipes.soPendencia", false);
  const colunasBase = useMemo(
    () => montarColunas(pessoas, catalogo, busca, soPendencia ? (p) => (pendencias[p.id]?.length ?? 0) > 0 : undefined),
    [pessoas, catalogo, busca, soPendencia, pendencias],
  );
  const totalComPendencia = useMemo(() => pessoas.filter((p) => (pendencias[p.id]?.length ?? 0) > 0).length, [pessoas, pendencias]);
  const todasColunas = useMemo(
    () => ordenarColunas(colunasBase, ordem).map((c) => ({ ...c, pessoas: ordenarPessoas(c.pessoas, modoCards, ordemCards[chaveColuna(c)]) })),
    [colunasBase, ordem, modoCards, ordemCards],
  );
  // Reordenar dentro da equipe é só visual e vale para todos; trocar de equipe segue exclusivo do Programador.
  const podeArrastarCard = podeMover || modoCards === "manual";
  const colunas = useMemo(() => colunasVisiveis(todasColunas, ocultas), [todasColunas, ocultas]);
  const totalOcultas = todasColunas.length - colunas.length;
  const quadroRef = useRef<HTMLDivElement>(null);
  const [rolagem, setRolagem] = useState({ esquerda: false, direita: false });

  // Setas só aparecem quando há conteúdo escondido naquele lado.
  useEffect(() => {
    const el = quadroRef.current;
    if (!el) return;
    const atualizar = () => setRolagem({
      esquerda: el.scrollLeft > 1,
      direita: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
    });
    atualizar();
    el.addEventListener("scroll", atualizar, { passive: true });
    const ro = new ResizeObserver(atualizar);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", atualizar); ro.disconnect(); };
  }, [colunas.length]);
  const rolarLado = (sentido: -1 | 1) =>
    quadroRef.current?.scrollBy({ left: sentido * 560, behavior: "smooth" });

  // Só a roda HORIZONTAL (ou Shift + roda) move o quadro. A roda vertical nunca é desviada:
  // rola a lista de cards da coluna e, no fim dela, a página inteira (comportamento nativo).
  useEffect(() => {
    const el = quadroRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const delta = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      if (delta === 0 || (!e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY))) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const proximo = Math.min(max, Math.max(0, el.scrollLeft + delta));
      if (proximo === el.scrollLeft) return;
      e.preventDefault();
      el.scrollLeft = proximo;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const [arrastando, setArrastando] = useState<PessoaCard | null>(null);
  const [colunaArrastada, setColunaArrastada] = useState<ColunaQuadro<PessoaCard> | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  );

  const aoIniciar = (e: DragStartEvent) => {
    const id = String(e.active.id);
    if (id.startsWith(PREFIXO_COLUNA)) {
      setColunaArrastada(todasColunas.find((c) => c.chave === id.slice(PREFIXO_COLUNA.length)) || null);
      return;
    }
    setArrastando(pessoas.find((p) => p.id === id) || null);
  };
  const cancelar = () => { setArrastando(null); setColunaArrastada(null); };
  const aoSoltar = (e: DragEndEvent) => {
    const id = String(e.active.id);
    cancelar();
    if (!e.over) return;
    if (id.startsWith(PREFIXO_COLUNA)) {
      // Reordenar é só preferência de visualização: vale para qualquer usuário, não mexe em cadastro.
      const origem = todasColunas.find((c) => c.chave === id.slice(PREFIXO_COLUNA.length));
      const destino = todasColunas.find((c) => c.chave === String(e.over!.id));
      if (!origem || !destino) return;
      const chaves = todasColunas.map(chaveColuna);
      const proximo = moverChave(chaves, chaveColuna(origem), chaveColuna(destino));
      if (proximo.join("|") !== chaves.join("|")) onOrdem(proximo);
      return;
    }
    const pessoa = pessoas.find((p) => p.id === id);
    if (!pessoa) return;
    const sobre = String(e.over.id);
    const colunaDe = (pid: string) => todasColunas.find((c) => c.pessoas.some((x) => x.id === pid));
    const origem = colunaDe(id);

    if (sobre.startsWith(PREFIXO_CARD)) {
      const alvoId = sobre.slice(PREFIXO_CARD.length);
      const destino = colunaDe(alvoId);
      if (!origem || !destino || alvoId === id) return;
      const idsDestino = destino.pessoas.map((x) => x.id);
      if (origem === destino) {
        // Mesma equipe: só reordena (liga o modo Manual, guardando a ordem hoje visível).
        onOrdemCards(chaveColuna(destino), moverChave(idsDestino, id, alvoId));
        return;
      }
      if (!podeMover) return;
      onMover(pessoa, destino.chave);
      if (modoCards === "manual") onOrdemCards(chaveColuna(destino), inserirAntes(idsDestino, id, alvoId));
      return;
    }
    if (!podeMover) return;
    onMover(pessoa, sobre);
  };

  return (
    <>
      {!podeMover && (
        <p style={{ fontSize: 11, color: "#92400e", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "6px 10px", marginBottom: 10 }}>
          Modo visualização: somente usuários com acesso ao {R.programador} podem mover {R.itens} entre equipes.
        </p>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <Popover>
          <PopoverTrigger asChild>
            <button className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2">
              <SlidersHorizontal size={13} /> Equipes visíveis ({colunas.length}/{todasColunas.length})
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-2">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "2px 6px 6px" }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#475569" }}>Escolha o que aparece no quadro</span>
              <button onClick={onMostrarTodas} disabled={totalOcultas === 0} className="text-[11px] font-semibold text-emerald-700 disabled:opacity-40">Mostrar todas</button>
            </div>
            <div style={{ maxHeight: 320, overflowY: "auto" }}>
              {todasColunas.map((c) => {
                const k = chaveColuna(c);
                const oculta = ocultas.has(k);
                return (
                  <label key={k} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", borderRadius: 6, cursor: "pointer", fontSize: 12, color: oculta ? "#94a3b8" : "#1e293b" }}>
                    <input type="checkbox" checked={!oculta} onChange={() => onAlternarColuna(k)} style={{ accentColor: "#059669" }} />
                    <span style={{ flex: 1, textTransform: "uppercase", fontWeight: 600 }}>{c.nome}</span>
                    <span style={{ fontSize: 11, color: "#64748b" }}>{c.pessoas.length}</span>
                  </label>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
        {totalOcultas > 0 && (
          <button onClick={onMostrarTodas} className="text-xs text-slate-600 inline-flex items-center gap-1 hover:text-slate-900">
            <Eye size={13} /> {totalOcultas} oculta{totalOcultas > 1 ? "s" : ""} · mostrar todas
          </button>
        )}
        {onPendencia && (
        <button
          onClick={() => setSoPendencia((v) => !v)}
          aria-pressed={soPendencia}
          disabled={totalComPendencia === 0 && !soPendencia}
          className={`h-7 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 ${soPendencia ? "border-amber-500 bg-amber-50 text-amber-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
          title={`Mostrar só ${R.itens} com pendência aberta`}
        >
          <ClipboardPlus size={13} /> Só com pendência ({totalComPendencia})
        </button>
        )}
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "#475569" }}>
          <span style={{ fontWeight: 700 }}>Ordenar cards:</span>
          {([["nome", "Nome"], ["funcao", R.agrupar], ["manual", "Manual"]] as const).map(([modo, rotulo]) => (
            <button
              key={modo}
              onClick={() => onModoCards(modo)}
              aria-pressed={modoCards === modo}
              className={`h-7 px-2 rounded-md border font-semibold ${modoCards === modo ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white hover:bg-slate-50"}`}
              title={modo === "nome" ? "Ordem alfabética" : modo === "funcao" ? "Agrupa por função (ajudantes, rasteleiros...)" : "Sua ordem: arraste os cards para cima ou para baixo"}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "#475569" }}>
          <span style={{ fontWeight: 700 }}>Largura:</span>
          {([["Estreita", 220], ["Padrão", LARGURA_PADRAO], ["Larga", 380], ["Nome completo", 460]] as const).map(([rotulo, px]) => (
            <button
              key={rotulo}
              onClick={() => onLarguraTodas(colunas.map(chaveColuna), px)}
              className="h-7 px-2 rounded-md border border-slate-300 bg-white font-semibold hover:bg-slate-50"
              title={`Aplicar largura ${px}px em todas as equipes visíveis`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        {layoutPersonalizado && (
          <button onClick={onRestaurarLayout} className="text-xs text-slate-600 hover:text-slate-900 underline underline-offset-2">Restaurar ordem e largura</button>
        )}
        {avisoPreferencia && <span style={{ fontSize: 11, color: "#b45309" }}>{avisoPreferencia}</span>}
      </div>
      <DndContext sensors={sensors} collisionDetection={colisao} measuring={MEDIDA} autoScroll={{ threshold: { x: 0.08, y: 0.12 }, acceleration: 6 }} onDragStart={aoIniciar} onDragEnd={aoSoltar} onDragCancel={cancelar}>
        <div style={{ position: "relative" }}>
        {(["esquerda", "direita"] as const).map((lado) => rolagem[lado] && (
          <button
            key={lado}
            onClick={() => rolarLado(lado === "esquerda" ? -1 : 1)}
            aria-label={lado === "esquerda" ? "Ver equipes à esquerda" : "Ver equipes à direita"}
            title={lado === "esquerda" ? "Equipes à esquerda" : "Equipes à direita"}
            style={{ position: "absolute", top: 120, [lado === "esquerda" ? "left" : "right"]: 4, zIndex: 20, width: 36, height: 36, borderRadius: 999, background: "white", border: "1px solid #cbd5e1", boxShadow: "0 2px 8px rgba(0,0,0,0.2)", display: "flex", alignItems: "center", justifyContent: "center", color: "#334155" }}
          >
            {lado === "esquerda" ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
          </button>
        ))}
        <div ref={quadroRef} style={{ display: "flex", gap: 12, overflowX: "scroll", overflowY: "hidden", paddingBottom: 12, alignItems: "flex-start", width: "100%" }}>
          {colunas.map((c) => (
            <Coluna key={c.chave} coluna={c} ogsInfo={ogsColuna?.(c.chave, c.nome) ?? null} onEditarOgs={onEditarOgs} vagasQtd={vagasColuna?.(c.chave).length ?? 0} custoRotulo={R.custo} resumo={resumoColuna?.(c.chave)} semDestinoQtd={c.chave === SEM_EQUIPE ? c.pessoas.filter((p) => calcSemDestino(p.equipe, pendencias[p.id])).length : 0} destaqueAtivo={!!arrastando || !!colunaArrastada} arrastandoColuna={!!colunaArrastada} largura={larguras[chaveColuna(c)] ?? LARGURA_PADRAO} onLargura={(px) => onLargura(chaveColuna(c), px)} onOcultar={() => onAlternarColuna(chaveColuna(c))} custo={busca.trim() ? undefined : c.pessoas.reduce((acc, p) => acc + custoDe(p), 0)}>
              {c.pessoas.length === 0 && <p style={{ fontSize: 11, color: "#94a3b8", textAlign: "center", padding: "10px 0" }}>{R.nenhum}</p>}
              {c.pessoas.map((p, i) => (
                <Fragment key={p.id}>
                  {modoCards === "funcao" && (i === 0 || funcaoDe(c.pessoas[i - 1]) !== funcaoDe(p)) && (
                    <p style={{ fontSize: 10, fontWeight: 800, color: "#475569", textTransform: "uppercase", letterSpacing: 0.3, padding: i === 0 ? "0 2px" : "6px 2px 0", display: "flex", justifyContent: "space-between" }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{funcaoDe(p)}</span>
                      <span>{c.pessoas.filter((x) => funcaoDe(x) === funcaoDe(p)).length}</span>
                    </p>
                  )}
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <div>
                        <Card inicial={R.iniciais(p)} p={p} podeArrastar={podeArrastarCard} podeMover={podeMover} movendo={movendoId === p.id} badge={statusVisual(p)} onAbrir={onAbrir}
                    onConfirmarRetorno={podeMover ? onConfirmarRetorno : undefined} pendencias={pendencias[p.id]} semDestino={!!onPendencia && c.chave === SEM_EQUIPE && calcSemDestino(p.equipe, pendencias[p.id])} onPendencia={onPendencia} />
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent className="w-60">
                      <ContextMenuLabel className="truncate">{p.name}</ContextMenuLabel>
                      <ContextMenuItem onSelect={() => onAbrir(p.id)}>Abrir ficha</ContextMenuItem>
                      {podeMover && (
                        <>
                          <ContextMenuSeparator />
                          <ContextMenuSub>
                            <ContextMenuSubTrigger>Enviar para…</ContextMenuSubTrigger>
                            <ContextMenuSubContent className="max-h-80 overflow-y-auto w-64">
                              {todasColunas.filter((d) => d.chave !== c.chave).map((d) => (
                                <ContextMenuItem key={d.chave} onSelect={() => {
                                  onMover(p, d.chave);
                                  if (modoCards === "manual") onOrdemCards(chaveColuna(d), [...d.pessoas.map((x) => x.id), p.id]);
                                }}>
                                  <span className="flex-1 truncate uppercase">{d.nome}</span>
                                  <span className="ml-2 text-[11px] text-operational-neutral">{d.pessoas.length}</span>
                                </ContextMenuItem>
                              ))}
                            </ContextMenuSubContent>
                          </ContextMenuSub>
                        </>
                      )}
                    </ContextMenuContent>
                  </ContextMenu>
                </Fragment>
              ))}
              {(vagasColuna?.(c.chave) ?? []).map((v) => (
                <button key={v.id} type="button" onClick={() => onVaga?.(v)} title="Vaga a contratar — clique para abrir as vagas"
                  style={{ textAlign: "left", background: "#fffbeb", border: "2px dashed #f59e0b", borderRadius: 10, padding: "6px 8px", cursor: "pointer", display: "block", width: "100%" }}>
                  <span style={{ display: "flex", justifyContent: "space-between", gap: 6, fontSize: 9, fontWeight: 800, color: "#b45309", textTransform: "uppercase" }}>
                    <span>A contratar</span>
                    {(v.prioridade === "urgente" || v.prioridade === "alta") && <span style={{ color: v.prioridade === "urgente" ? "#dc2626" : "#ea580c" }}>{rotuloPrioridade(v.prioridade)}</span>}
                  </span>
                  <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#78350f", textTransform: "uppercase" }}>{v.funcao}{v.observacao ? ` · ${v.observacao}` : ""}</span>
                  {v.data_prevista && <span style={{ display: "block", fontSize: 10, color: "#92400e" }}>prevista {v.data_prevista.split("-").reverse().join("/")}</span>}
                </button>
              ))}
            </Coluna>
          ))}
        </div>
        </div>
        <DragOverlay>
          {colunaArrastada && (
            <div style={{ background: "white", border: "2px solid #3b82f6", borderRadius: 10, padding: "8px 14px", fontSize: 12, fontWeight: 800, color: "#1e3a8a", textTransform: "uppercase", boxShadow: "0 8px 24px rgba(0,0,0,0.22)" }}>
              {colunaArrastada.nome} · {colunaArrastada.pessoas.length}
            </div>
          )}
          {arrastando && <Card inicial={R.iniciais(arrastando)} p={arrastando} podeArrastar={false} podeMover={false} movendo={false} sobreposto badge={statusVisual(arrastando)} onAbrir={() => undefined} />}
        </DragOverlay>
      </DndContext>
    </>
  );
}
