import { useNavState } from "@/hooks/useNavState";
import { StorageImage, StorageLink } from "@/components/StorageMedia";
/**
 * FichaFuncionario — Prontuário completo do funcionário
 * Rota: /gestao-pessoas/:id
 * Abas: Cadastro | Documentos | Ponto | VT & Custos | Histórico
 */
import { useState, useEffect, useRef } from "react";
import { ProgramarFeriasPorFuncionario } from "@/components/gestaoPessoas/ProgramarFeriasModal";
import { isPendenciaFerias } from "@/lib/feriasPendencia";
import { useParams, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { useSmartBack } from "@/hooks/useSmartBack";
import {
  ArrowLeft, User, Clock, Bus, FileText, Plus, Trash2,
  Calendar, Briefcase, Phone, Mail, Shield, Edit2, Check, X,
  Camera, Upload, FolderOpen, AlertTriangle, CheckCircle2, Eye, ListChecks
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useFuncoes } from "@/hooks/useFuncoes";
import { useUserProfile } from "@/hooks/useUserProfile";
import { toast } from "@/hooks/use-toast";
import { DESTINOS_RAPIDOS, montarNovaPendencia, rotuloPendencia, type DestinoRapido } from "@/lib/quadroPendencias";
import { LogoHomeButton } from "@/components/LogoHomeButton";
import { EmployeeVacationTimeline } from "@/components/EmployeeVacationTimeline";

// ─── Tipos ────────────────────────────────────────────────────────────────────
interface Funcionario {
  id: string;
  name: string;
  role: string;
  funcao_id?: string | null;
  matricula: string;
  equipe: string;
  responsavel: string;
  responsavel_employee_id?: string | null;
  data_admissao: string;
  data_demissao?: string | null;
  data_nascimento: string;
  salario: number | null;
  obs_geral: string | null;
  obs_ponto: string | null;
  cpf?: string | null;
  rg?: string | null;
  status?: string;
  telefone?: string | null;
  email?: string | null;
  foto_url?: string | null;
  company_id?: string | null;
  centro_custo?: string | null;
  centro_custo_codigo?: string | null;
  centro_custo_descricao?: string | null;
  origem?: string | null;
}

interface HistoricoItem {
  id: string;
  tipo: string;
  descricao: string;
  data: string;
  criado_por?: string;
}

interface Documento {
  id: string;
  tipo: string;
  descricao: string | null;
  arquivo_url: string | null;
  validade: string | null;
  status: string;
  created_at: string;
}

interface PontoResumo {
  total_registros: number;
  dias_trabalhados: number;
  faltas: number;
}

interface CustoFuncionarioMensal {
  competencia: string;
  salario: number | null;
  total_encargos: number | null;
  assistencia_medica: number | null;
  seguro_vida: number | null;
  vale_refeicao: number | null;
  totalpass: number | null;
  custo_total_mensal: number | null;
}

interface RhPendencia {
  id: string;
  tipo: "classificacao" | "aumento_salarial" | "demissao" | "substituicao" | "outros";
  status: "aberta" | "em_analise" | "aprovada" | "reprovada" | "cancelada";
  prioridade: "baixa" | "normal" | "alta" | "urgente";
  justificativa: string;
  data_efetiva: string | null;
  payload: Record<string, any> | null;
  parecer_gp: string | null;
  motivo_reprovacao: string | null;
  solicitado_por_nome: string | null;
  created_at: string;
  updated_at: string;
}

const TIPOS_DOCUMENTO = [
  // Documentos pessoais
  "RG", "CPF", "CNH", "CTPS", "PIS/PASEP",
  "Comprovante de Residência", "Certidão de Nascimento", "Certidão de Casamento", "Foto",
  // ASOs
  "ASO - Admissional", "ASO - Periódico", "ASO - Demissional",
  // NRs de integração (SST)
  "NR06 — Ficha de EPI", "NR18 — Construção Civil", "NR35 — Trabalho em Altura",
  "NR10", "NR11", "NR12",
  // Certificados / cursos
  "COVE", "Habilitação Equipamento",
  "Certificado NR-10", "Certificado NR-35", "Certificado NR-11", "Certificado NR-12",
  "Comprovante Escolar", "Contrato de Trabalho", "Outro",
];

const TIPO_HISTORICO = [
  { value: "admissao",       label: "Admissão",          cor: "bg-green-500" },
  { value: "promocao",       label: "Promoção",           cor: "bg-blue-500" },
  { value: "mudanca_equipe", label: "Mudança de Equipe",  cor: "bg-purple-500" },
  { value: "advertencia",    label: "Advertência",        cor: "bg-yellow-500" },
  { value: "afastamento",    label: "Afastamento",        cor: "bg-orange-500" },
  { value: "retorno",        label: "Retorno",            cor: "bg-teal-500" },
  { value: "ferias",         label: "Férias",             cor: "bg-sky-500" },
  { value: "aumento",        label: "Aumento Salarial",   cor: "bg-emerald-500" },
  { value: "demissao",       label: "Demissão",           cor: "bg-red-500" },
  { value: "outro",          label: "Outro",              cor: "bg-gray-500" },
];

const STATUS_CONFIG: Record<string, { label: string; cor: string }> = {
  ativo:    { label: "Ativo",    cor: "bg-green-500/20 text-green-400 border-green-500/30" },
  ferias:   { label: "Férias",   cor: "bg-sky-500/20 text-sky-400 border-sky-500/30" },
  afastado: { label: "Afastado", cor: "bg-orange-500/20 text-orange-400 border-orange-500/30" },
  demitido: { label: "Demitido", cor: "bg-red-500/20 text-red-400 border-red-500/30" },
};

const PENDENCIA_TIPO_LABEL: Record<RhPendencia["tipo"], string> = {
  classificacao: "Classificar",
  aumento_salarial: "Aumento Salarial",
  demissao: "Demissão",
  substituicao: "Substituição",
  outros: "Outros",
};

const PENDENCIA_STATUS_LABEL: Record<RhPendencia["status"], string> = {
  aberta: "Aberta",
  em_analise: "Em análise",
  aprovada: "Aprovada",
  reprovada: "Reprovada",
  cancelada: "Cancelada",
};

const PENDENCIA_STATUS_BADGE: Record<RhPendencia["status"], string> = {
  aberta: "bg-yellow-100 text-yellow-700 border-yellow-300",
  em_analise: "bg-blue-100 text-blue-700 border-blue-300",
  aprovada: "bg-green-100 text-green-700 border-green-300",
  reprovada: "bg-red-100 text-red-700 border-red-300",
  cancelada: "bg-zinc-100 text-zinc-700 border-zinc-300",
};

function fmtDate(d?: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function fmtBRL(v?: number | null) {
  if (!v) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function calcIdade(nascimento: string) {
  if (!nascimento) return "";
  const n = new Date(nascimento);
  const hoje = new Date();
  let idade = hoje.getFullYear() - n.getFullYear();
  if (hoje.getMonth() < n.getMonth() || (hoje.getMonth() === n.getMonth() && hoje.getDate() < n.getDate())) idade--;
  return `${idade} anos`;
}

function tempoEmpresa(admissao: string) {
  if (!admissao) return "";
  const adm = new Date(admissao);
  const hoje = new Date();
  let anos = hoje.getFullYear() - adm.getFullYear();
  let meses = hoje.getMonth() - adm.getMonth();
  if (meses < 0) { anos--; meses += 12; }
  if (anos > 0) return `${anos} ano${anos > 1 ? "s" : ""} e ${meses} mês${meses !== 1 ? "es" : ""}`;
  return `${meses} mês${meses !== 1 ? "es" : ""}`;
}

function docVencido(validade: string | null) {
  if (!validade) return false;
  return new Date(validade) < new Date();
}

function docVenceBreve(validade: string | null) {
  if (!validade) return false;
  const d = new Date(validade);
  const limite = new Date();
  limite.setDate(limite.getDate() + 30);
  return d >= new Date() && d <= limite;
}

// ─── Componente principal ──────────────────────────────────────────────────────
// ─── EquipeField ─────────────────────────────────────────────────────────────
function EquipeField({ editando, value, displayValue, onChange }: { editando: boolean; value: string; displayValue: string; onChange: (v: string) => void }) {
  const [opcoes, setOpcoes] = useState<string[]>([]);
  useEffect(() => {
    if (!editando) return;
    (supabase as any).from("ci_equipes").select("nome").eq("ativa", true).order("nome").then(({ data }: any) => {
      setOpcoes((data || []).map((e: any) => e.nome));
    });
  }, [editando]);
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <Briefcase className="w-4 h-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-muted-foreground">Equipe</p>
        {editando ? (
          <select
            value={value}
            onChange={e => onChange(e.target.value)}
            className="w-full text-sm bg-transparent border-b border-primary/40 outline-none py-0.5 text-foreground"
          >
            <option value="">Sem equipe</option>
            {opcoes.map(op => <option key={op} value={op}>{op}</option>)}
          </select>
        ) : (
          <p className="text-sm font-medium text-foreground truncate">{displayValue}</p>
        )}
      </div>
    </div>
  );
}

function ResponsavelField({
  editando,
  value,
  selectedId,
  displayValue,
  companyId,
  employeeId,
  onChange,
}: {
  editando: boolean;
  value: string;
  selectedId?: string | null;
  displayValue: string;
  companyId?: string | null;
  employeeId?: string;
  onChange: (nome: string, id: string | null) => void;
}) {
  const [opcoes, setOpcoes] = useState<{ id: string; nome: string }[]>([]);

  useEffect(() => {
    if (!editando || !companyId) return;

    (supabase as any)
      .from("employees")
      .select("id, name, status")
      .eq("company_id", companyId)
      .order("name")
      .then(({ data }: any) => {
        const byId = new Map<string, { id: string; nome: string }>();
        for (const e of (data || [])) {
          if (e?.id === employeeId) continue;
          if (String(e?.status || "ativo").toLowerCase() === "demitido") continue;
          const id = String(e?.id || "").trim();
          const nome = String(e?.name || "").trim().toUpperCase();
          if (!id || !nome) continue;
          byId.set(id, { id, nome });
        }

        const nomes: { id: string; nome: string }[] = Array.from(byId.values()) as { id: string; nome: string }[];
        nomes.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

        if (displayValue && !nomes.some((n) => n.nome === displayValue)) {
          nomes.unshift({ id: "", nome: displayValue });
        }
        setOpcoes(nomes);
      });
  }, [editando, companyId, employeeId, displayValue]);

  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <User className="w-4 h-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-muted-foreground">Responsável</p>
        {editando ? (
          <select
            value={selectedId || (value ? `legacy:${value}` : "")}
            onChange={(e) => {
              const selected = e.target.value;
              if (!selected) {
                onChange("", null);
                return;
              }
              if (selected.startsWith("legacy:")) {
                onChange(selected.replace("legacy:", ""), null);
                return;
              }
              const opt = opcoes.find((o) => o.id === selected);
              onChange(opt?.nome || "", selected);
            }}
            className="w-full text-sm bg-transparent border-b border-primary/40 outline-none py-0.5 text-foreground"
          >
            <option value="">Sem responsável</option>
            {value && !selectedId && (
              <option value={`legacy:${value}`}>{value} (legado)</option>
            )}
            {opcoes.map((op) => (
              <option key={op.id} value={op.id}>{op.nome}</option>
            ))}
          </select>
        ) : (
          <p className="text-sm font-medium text-foreground truncate">{displayValue || "—"}</p>
        )}
      </div>
    </div>
  );
}

function CentroCustoField({
  editando,
  codigo,
  descricao,
  displayCodigo,
  displayDescricao,
  onChange,
}: {
  editando: boolean;
  codigo: string;
  descricao: string;
  displayCodigo: string;
  displayDescricao: string;
  onChange: (codigo: string, descricao: string) => void;
}) {
  const [opcoes, setOpcoes] = useState<{ codigo: string; nome: string }[]>([]);

  useEffect(() => {
    if (!editando) return;

    (supabase as any)
      .from("ci_centros_custo")
      .select("codigo, nome")
      .eq("ativo", true)
      .order("nome")
      .then(({ data }: any) => {
        const list = (data || [])
          .map((c: any) => ({
            codigo: String(c?.codigo || "").trim(),
            nome: String(c?.nome || "").trim().toUpperCase(),
          }))
          .filter((c: any) => c.nome);

        list.sort((a: any, b: any) => a.nome.localeCompare(b.nome, "pt-BR"));

        if (displayDescricao && !list.some((c: any) => c.nome === displayDescricao)) {
          list.unshift({ codigo: displayCodigo || "", nome: displayDescricao });
        }

        setOpcoes(list);
      });
  }, [editando, displayCodigo, displayDescricao]);

  const descricaoAtual = descricao || displayDescricao || "";
  const codigoAtual = codigo || displayCodigo || "";

  return (
    <>
      <div className="flex items-center gap-3 px-4 py-3">
        <Briefcase className="w-4 h-4 text-muted-foreground shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-[10px] text-muted-foreground">Centro de Custo (descrição)</p>
          {editando ? (
            <select
              value={descricaoAtual}
              onChange={(e) => {
                const nome = e.target.value;
                const cc = opcoes.find((o) => o.nome === nome);
                onChange(cc?.codigo || "", nome);
              }}
              className="w-full text-sm bg-transparent border-b border-primary/40 outline-none py-0.5 text-foreground"
            >
              <option value="">Sem centro de custo</option>
              {opcoes.map((op) => (
                <option key={`${op.codigo}-${op.nome}`} value={op.nome}>
                  {op.codigo ? `[${op.codigo}] ` : ""}{op.nome}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-sm font-medium text-foreground truncate">{descricaoAtual || "—"}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 px-4 py-3">
        <Shield className="w-4 h-4 text-muted-foreground shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-[10px] text-muted-foreground">Centro de Custo (código)</p>
          <p className="text-sm font-medium text-foreground truncate">{codigoAtual || "—"}</p>
        </div>
      </div>
    </>
  );
}

type FichaFuncionarioProps = { embedded?: boolean; funcionarioId?: string; onClose?: () => void; onSalvo?: (id: string, patch: { equipe: string | null; status: string }) => void };

export default function FichaFuncionario({ embedded = false, funcionarioId, onClose, onSalvo }: FichaFuncionarioProps = {}) {
  const params = useParams<{ id: string }>();
  const id = embedded ? funcionarioId : params.id;
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const goBack = useSmartBack("/gestao-pessoas/equipe");
  const origem = searchParams.get("origem") || "";
  const withContext = (path: string) => {
    const [pathname, queryString = ""] = path.split("?");
    const params = new URLSearchParams(queryString);
    if (origem) params.set("origem", origem);
    const returnToParams = new URLSearchParams(location.search);
    returnToParams.delete("returnTo");
    if (aba === "ferias") returnToParams.set("aba", "ferias");
    const returnToBase = `${location.pathname}${returnToParams.toString() ? `?${returnToParams.toString()}` : ""}`;
    params.set("returnTo", returnToBase);
    return `${pathname}?${params.toString()}`;
  };
  const { isAdmin } = useIsAdmin();
  const { funcoes } = useFuncoes();
  const { profile } = useUserProfile();
  const fotoRef = useRef<HTMLInputElement>(null);
  const docFileRef = useRef<HTMLInputElement>(null);

  const [func, setFunc] = useState<Funcionario | null>(null);
  const [historico, setHistorico] = useState<HistoricoItem[]>([]);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [loading, setLoading] = useState(true);
  const [aba, setAba] = useNavState<"cadastro" | "documentos" | "ponto" | "vt" | "custos" | "historico" | "ferias" | "pendencias">(`FichaFuncionario.aba.${id}`, searchParams.get("aba") === "ferias" ? "ferias" : "cadastro");
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState<Partial<Funcionario>>({});
  const [salvando, setSalvando] = useState(false);
  const [uploadandoFoto, setUploadandoFoto] = useState(false);

  const [pendencias, setPendencias] = useState<RhPendencia[]>([]);
  const [aprovarFeriasPend, setAprovarFeriasPend] = useState<RhPendencia | null>(null);
  const [carregandoPendencias, setCarregandoPendencias] = useState(false);
  const [abrirNovaPendencia, setAbrirNovaPendencia] = useState(false);
  const [salvandoPendencia, setSalvandoPendencia] = useState(false);
  const [tipoPendencia, setTipoPendencia] = useState<DestinoRapido>("classificar");
  const [equipeSugeridaPend, setEquipeSugeridaPend] = useState("");
  const [equipesPend, setEquipesPend] = useState<string[]>([]);
  const [prioridadePendencia, setPrioridadePendencia] = useState<RhPendencia["prioridade"]>("normal");
  const [dataEfetivaPendencia, setDataEfetivaPendencia] = useState("");
  const [justificativaPendencia, setJustificativaPendencia] = useState("");
  const [classificacaoNova, setClassificacaoNova] = useState("");
  const [novoSalario, setNovoSalario] = useState("");
  const [tipoDemissao, setTipoDemissao] = useState("sem_justa_causa");
  const [substitutoSugerido, setSubstitutoSugerido] = useState("");
  const [outroTipoSolicitacao, setOutroTipoSolicitacao] = useState("");
  const [observacaoExtra, setObservacaoExtra] = useState("");

  // Modal novo documento
  const [modalDoc, setModalDoc] = useState(false);
  const [docTipo, setDocTipo] = useState("RG");
  const [docDescricao, setDocDescricao] = useState("");
  const [docValidade, setDocValidade] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [salvandoDoc, setSalvandoDoc] = useState(false);

  // Modal novo histórico
  const [modalHistorico, setModalHistorico] = useState(false);
  const [novoEvento, setNovoEvento] = useState({ tipo: "outro", descricao: "", data: new Date().toISOString().split("T")[0] });
  const [salvandoEvento, setSalvandoEvento] = useState(false);

  // Ponto resumo
  const [pontoResumo, setPontoResumo] = useState<PontoResumo | null>(null);
  const [vtTotal, setVtTotal] = useState<number | null>(null);
  const [custoMdo, setCustoMdo] = useState<CustoFuncionarioMensal | null>(null);

  useEffect(() => { if (id) carregarTudo(); }, [id]);

  useEffect(() => {
    if (!editando || !func) return;
    setForm((prev) => {
      if ((prev as any).funcao_id) return prev;
      const roleAtual = String((prev as any).role || func.role || "").trim().toUpperCase();
      if (!roleAtual) return prev;
      const porNome = funcoes.find((f) => f.nome.trim().toUpperCase() === roleAtual);
      if (!porNome) return prev;
      return { ...prev, funcao_id: porNome.id };
    });
  }, [editando, func, funcoes]);

  async function carregarTudo() {
    setLoading(true);
    setVtTotal(null);
    setCustoMdo(null);
    try {
      const [funcResp, histResp, pontoResp, docResp] = await Promise.all([
        supabase.from("employees").select("*").eq("id", id!).maybeSingle(),
        supabase.from("employee_historico").select("*").eq("employee_id", id!).order("data", { ascending: false }),
        supabase.from("ponto_registros").select("data").eq("staff_id", id!),
        (supabase as any).from("employee_documentos").select("*").eq("employee_id", id!).order("created_at", { ascending: false }),
      ]);

      if (funcResp.data) { setFunc(funcResp.data as any); setForm(funcResp.data as any); }
      if (histResp.data) setHistorico(histResp.data as any);
      if (docResp.data) setDocumentos(docResp.data as Documento[]);

      if (pontoResp.data) {
        const diasUnicos = new Set(pontoResp.data.map((p: any) => p.data)).size;
        setPontoResumo({ total_registros: pontoResp.data.length, dias_trabalhados: diasUnicos, faltas: 0 });
      }

      const { data: vtData } = await supabase
        .from("vt_funcionario_conducoes")
        .select("quantidade, vt_tarifas(valor)")
        .eq("funcionario_id", id!);
      if (vtData) {
        const total = vtData.reduce((s: number, c: any) => s + (c.vt_tarifas?.valor || 0) * c.quantidade * 2, 0);
        setVtTotal(total);
      }

      const { data: custoRow } = await (supabase as any)
        .from("wf_custo_funcionario_mensal")
        .select("competencia, salario, total_encargos, assistencia_medica, seguro_vida, vale_refeicao, totalpass, custo_total_mensal")
        .eq("employee_id", id!)
        .order("competencia", { ascending: false })
        .limit(1)
        .maybeSingle();
      setCustoMdo((custoRow || null) as CustoFuncionarioMensal | null);

      await carregarPendencias();
      const { data: eqs } = await (supabase as any).from("ci_equipes").select("nome").eq("ativa", true).order("nome");
      setEquipesPend(((eqs || []) as { nome: string }[]).map((e) => e.nome));
    } catch {}
    setLoading(false);
  }

  async function carregarPendencias() {
    if (!id) return;
    setCarregandoPendencias(true);
    try {
      const { data, error } = await (supabase as any)
        .from("rh_pendencias_funcionario")
        .select("*")
        .eq("employee_id", id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      setPendencias((data || []) as RhPendencia[]);
    } catch {
      // tabela pode não existir antes da migration
      setPendencias([]);
    } finally {
      setCarregandoPendencias(false);
    }
  }

  function resetFormPendencia() {
    setTipoPendencia("classificar");
    setEquipeSugeridaPend("");
    setPrioridadePendencia("normal");
    setDataEfetivaPendencia("");
    setJustificativaPendencia("");
    setClassificacaoNova("");
    setNovoSalario("");
    setTipoDemissao("sem_justa_causa");
    setSubstitutoSugerido("");
    setOutroTipoSolicitacao("");
    setObservacaoExtra("");
    setAbrirNovaPendencia(false);
  }

  async function criarPendencia() {
    if (!func) return;
    if (!justificativaPendencia.trim()) {
      toast({ title: "Informe a justificativa", variant: "destructive" });
      return;
    }
    let nova;
    try {
      nova = montarNovaPendencia({
        destino: tipoPendencia, justificativa: justificativaPendencia, prioridade: prioridadePendencia, dataEfetiva: dataEfetivaPendencia,
        tipoDemissao, equipeSugerida: equipeSugeridaPend, substitutoSugerido, outroTexto: outroTipoSolicitacao,
        classificacaoNova, novoSalario, observacaoExtra, origem: "ficha", equipeAtual: func.equipe || "",
      });
    } catch (e: any) {
      toast({ title: e?.message || "Dados inválidos", variant: "destructive" });
      return;
    }

    setSalvandoPendencia(true);
    try {
      const { error } = await (supabase as any)
        .from("rh_pendencias_funcionario")
        .insert({
          company_id: func.company_id,
          employee_id: func.id,
          tipo: nova.tipo,
          status: "aberta",
          prioridade: nova.prioridade,
          justificativa: nova.justificativa,
          data_efetiva: nova.data_efetiva,
          payload: nova.payload,
          solicitado_por_user_id: profile?.user_id || null,
          solicitado_por_nome: profile?.nome_completo || profile?.email || null,
        });
      if (error) throw error;
      toast({ title: "✅ Pendência registrada" });
      resetFormPendencia();
      await carregarPendencias();
    } catch (err: any) {
      toast({ title: "Erro ao registrar pendência", description: err?.message || "Tente novamente", variant: "destructive" });
    } finally {
      setSalvandoPendencia(false);
    }
  }

  async function atualizarStatusPendencia(p: RhPendencia, novoStatus: RhPendencia["status"]) {
    const comentario = novoStatus === "reprovada"
      ? window.prompt("Motivo da reprovação:", p.motivo_reprovacao || "")
      : window.prompt("Observação da tramitação (opcional):", p.parecer_gp || "");

    if (novoStatus === "reprovada" && !comentario?.trim()) {
      toast({ title: "Motivo da reprovação é obrigatório", variant: "destructive" });
      return;
    }

    try {
      const updatePayload: Record<string, any> = {
        status: novoStatus,
        parecer_gp: comentario?.trim() || null,
      };
      if (novoStatus === "reprovada") updatePayload.motivo_reprovacao = comentario?.trim();
      if (novoStatus === "aprovada" || novoStatus === "reprovada" || novoStatus === "cancelada") {
        updatePayload.resolved_at = new Date().toISOString();
        updatePayload.resolved_by = profile?.user_id || null;
      }

      const { error } = await (supabase as any)
        .from("rh_pendencias_funcionario")
        .update(updatePayload)
        .eq("id", p.id);
      if (error) throw error;

      toast({ title: `Pendência marcada como ${PENDENCIA_STATUS_LABEL[novoStatus].toLowerCase()}` });
      await carregarPendencias();
    } catch (err: any) {
      toast({ title: "Erro ao atualizar pendência", description: err?.message || "Tente novamente", variant: "destructive" });
    }
  }

  async function uploadFoto(file: File) {
    setUploadandoFoto(true);
    try {
      const path = `funcionarios/fotos/${id}-${Date.now()}.jpg`;
      const { error: upErr } = await supabase.storage.from("sst-fotos").upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      const url = supabase.storage.from("sst-fotos").getPublicUrl(path).data.publicUrl;
      await supabase.from("employees").update({ foto_url: url }).eq("id", id!);
      setFunc(prev => prev ? { ...prev, foto_url: url } : prev);
      toast({ title: "Foto atualizada!" });
    } catch {
      toast({ title: "Erro ao fazer upload da foto", variant: "destructive" });
    }
    setUploadandoFoto(false);
  }

  async function salvarEdicao() {
    if (!func) return;
    const statusFinal = (form.status || func.status || "ativo") as string;
    const dataDemissaoFinal = form.data_demissao ?? func.data_demissao ?? null;

    if (statusFinal === "demitido" && !dataDemissaoFinal) {
      toast({ title: "Informe a data de demissão", variant: "destructive" });
      return;
    }

    if (statusFinal === "ferias") {
      toast({
        title: "Status 'Férias' é automático",
        description: "Use Programação de Férias para registrar período vigente. O sistema sincroniza o status automaticamente.",
        variant: "destructive",
      });
      return;
    }

    setSalvando(true);

    const roleDigitada = String((form as any).role ?? func.role ?? "").trim().toUpperCase();
    const roleAnterior = String(func.role ?? "").trim().toUpperCase();

    let funcaoIdFinal = ((form as any).funcao_id ?? (func as any).funcao_id ?? null) as string | null;
    let funcaoSelecionada = funcaoIdFinal ? funcoes.find((f) => f.id === funcaoIdFinal) : null;

    if (!funcaoSelecionada && roleDigitada) {
      const porNome = funcoes.find((f) => f.nome.trim().toUpperCase() === roleDigitada);
      if (porNome) {
        funcaoSelecionada = porNome;
        funcaoIdFinal = porNome.id;
      }
    }

    if (!funcaoSelecionada && roleDigitada && roleDigitada !== roleAnterior) {
      toast({
        title: "Função inválida",
        description: "Selecione uma função da lista oficial para salvar.",
        variant: "destructive",
      });
      setSalvando(false);
      return;
    }

    const roleFinal = (funcaoSelecionada?.nome || roleAnterior || roleDigitada || "").toUpperCase();

    const { error } = await supabase.from("employees").update({
      name: (form.name || func.name).toUpperCase(),
      role: roleFinal,
      funcao_id: funcaoIdFinal,
      matricula: form.matricula || func.matricula,
      equipe: form.equipe || null,
      responsavel: form.responsavel || null,
      responsavel_employee_id: form.responsavel_employee_id || null,
      centro_custo: (form.centro_custo_descricao || form.centro_custo || null) as any,
      centro_custo_descricao: (form.centro_custo_descricao || form.centro_custo || null) as any,
      centro_custo_codigo: (form.centro_custo_codigo || null) as any,
      data_admissao: form.data_admissao || null,
      data_demissao: statusFinal === "demitido" ? dataDemissaoFinal : null,
      data_nascimento: form.data_nascimento || null,
      salario: form.salario || null,
      cpf: form.cpf || null,
      rg: form.rg || null,
      status: statusFinal,
      telefone: form.telefone || null,
      email: form.email || null,
      obs_geral: form.obs_geral || null,
      obs_ponto: form.obs_ponto || null,
    } as any).eq("id", func.id);

    if (error) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "✅ Salvo com sucesso!" });
      setFunc(prev => prev ? { ...prev, ...form, role: roleFinal, funcao_id: funcaoIdFinal } : prev);
      onSalvo?.(func.id, { equipe: form.equipe || null, status: statusFinal });
      setEditando(false);
    }
    setSalvando(false);
  }

  async function salvarDocumento() {
    if (!docTipo || !func) return;
    setSalvandoDoc(true);
    try {
      let arquivo_url = null;
      if (docFile) {
        const path = `funcionarios/documentos/${id}/${Date.now()}-${docFile.name}`;
        const { error: upErr } = await supabase.storage.from("sst-fotos").upload(path, docFile, { upsert: true });
        if (!upErr) arquivo_url = supabase.storage.from("sst-fotos").getPublicUrl(path).data.publicUrl;
      }

      const { error } = await (supabase as any).from("employee_documentos").insert({
        employee_id: func.id,
        company_id: func.company_id,
        tipo: docTipo,
        descricao: docDescricao.trim() || null,
        arquivo_url,
        validade: docValidade || null,
        status: "ativo",
      });

      if (!error) {
        toast({ title: "Documento salvo!" });
        setModalDoc(false);
        setDocTipo("RG"); setDocDescricao(""); setDocValidade(""); setDocFile(null);
        carregarTudo();
      } else {
        toast({ title: "Erro ao salvar documento", variant: "destructive" });
      }
    } finally {
      setSalvandoDoc(false);
    }
  }

  async function removerDocumento(docId: string) {
    if (!confirm("Remover este documento?")) return;
    await (supabase as any).from("employee_documentos").delete().eq("id", docId);
    setDocumentos(prev => prev.filter(d => d.id !== docId));
    toast({ title: "Documento removido" });
  }

  async function adicionarEvento() {
    if (!novoEvento.descricao.trim() || !func) return;
    setSalvandoEvento(true);
    const { data: profile } = await supabase.from("profiles").select("company_id").eq("user_id", (await supabase.auth.getUser()).data.user?.id!).maybeSingle();
    const { error } = await supabase.from("employee_historico").insert({
      employee_id: func.id,
      company_id: (profile as any)?.company_id,
      tipo: novoEvento.tipo,
      descricao: novoEvento.descricao,
      data: novoEvento.data,
    });
    if (!error) {
      toast({ title: "✅ Evento registrado!" });
      setModalHistorico(false);
      setNovoEvento({ tipo: "outro", descricao: "", data: new Date().toISOString().split("T")[0] });
      carregarTudo();
    } else {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    }
    setSalvandoEvento(false);
  }

  async function removerEvento(eventoId: string) {
    if (!confirm("Remover este evento do histórico?")) return;
    await supabase.from("employee_historico").delete().eq("id", eventoId);
    setHistorico(prev => prev.filter(h => h.id !== eventoId));
    toast({ title: "Evento removido" });
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <p className="text-muted-foreground">Carregando ficha...</p>
    </div>
  );

  if (!func) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <p className="text-muted-foreground">Funcionário não encontrado.</p>
    </div>
  );

  const statusCfg = STATUS_CONFIG[func.status || "ativo"] || STATUS_CONFIG["ativo"];
  const tipoHistCor = (tipo: string) => TIPO_HISTORICO.find(t => t.value === tipo)?.cor || "bg-gray-500";
  const tipoHistLabel = (tipo: string) => TIPO_HISTORICO.find(t => t.value === tipo)?.label || tipo;
  const docsVencidos = documentos.filter(d => docVencido(d.validade)).length;
  const docsVenceBreve = documentos.filter(d => docVenceBreve(d.validade)).length;
  const pendenciasAbertas = pendencias.filter((p) => p.status === "aberta" || p.status === "em_analise").length;
  const podeTramitarPendencias = isAdmin || ["Administrador", "Gerente", "RH", "Gestão de Pessoas"].includes(String(profile?.perfil || ""));

  const ABAS = [
    { id: "cadastro",   label: "Cadastro",   icon: User },
    { id: "documentos", label: "Documentos", icon: FolderOpen, badge: docsVencidos > 0 ? docsVencidos : undefined },
    { id: "ponto",      label: "Ponto",      icon: Clock },
    { id: "vt",         label: "VT",         icon: Bus },
    { id: "custos",     label: "Custos",     icon: Briefcase },
    { id: "historico",  label: "Histórico",  icon: FileText },
    { id: "ferias",     label: "Férias",     icon: Calendar },
    { id: "pendencias", label: "Pendências", icon: ListChecks, badge: pendenciasAbertas > 0 ? pendenciasAbertas : undefined },
  ] as const;

  return (
    <div className={embedded ? "bg-background pb-8" : "min-h-screen bg-background pb-8"}>
      {/* Header */}
      <header className="sticky top-0 z-30 bg-header-gradient text-primary-foreground px-4 py-3 flex items-center gap-3 shadow-md">
        <button onClick={embedded ? onClose : goBack} className="p-1.5 rounded-lg hover:bg-white/10 transition" aria-label={embedded ? "Fechar ficha" : "Voltar"}>
          {embedded ? <X className="h-5 w-5" /> : <ArrowLeft className="h-5 w-5" />}
        </button>
        {!embedded && <LogoHomeButton className="h-7 object-contain" />}
        <div className="flex-1 min-w-0">
          <h1 className="font-display font-bold text-sm leading-tight truncate">{func.name}</h1>
          <p className="text-[10px] text-primary-foreground/70">Mat. {func.matricula} · {func.role}</p>
        </div>
        <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${statusCfg.cor}`}>
          {statusCfg.label}
        </span>
      </header>

      {/* Hero card */}
      <div className="bg-header-gradient/10 border-b border-border px-4 py-4">
        <div className="flex items-center gap-4">
          {/* Foto com upload */}
          <div className="relative shrink-0">
            <div className="w-16 h-16 rounded-2xl bg-primary/20 flex items-center justify-center overflow-hidden">
              {func.foto_url
                ? <StorageImage src={func.foto_url} alt={func.name} className="w-16 h-16 rounded-2xl object-cover" />
                : <User className="w-8 h-8 text-primary" />
              }
            </div>
            {isAdmin && (
              <button
                onClick={() => fotoRef.current?.click()}
                disabled={uploadandoFoto}
                className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md hover:opacity-90"
              >
                {uploadandoFoto ? <span className="text-[8px]">...</span> : <Camera className="w-3 h-3" />}
              </button>
            )}
            <input ref={fotoRef} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) uploadFoto(f); }} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-display font-bold text-base truncate">{func.name}</p>
            <p className="text-sm text-muted-foreground">{func.role}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {func.equipe || "—"} · {tempoEmpresa(func.data_admissao)}
            </p>
          </div>
        </div>

        {/* Métricas rápidas */}
        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="rounded-xl bg-background border border-border p-3 text-center">
            <p className="text-lg font-bold text-foreground">{func.matricula || "—"}</p>
            <p className="text-[10px] text-muted-foreground">Matrícula</p>
          </div>
          <div className="rounded-xl bg-background border border-border p-3 text-center">
            <p className="text-base font-bold text-foreground">{fmtDate(func.data_admissao).slice(3)}</p>
            <p className="text-[10px] text-muted-foreground">Admissão</p>
          </div>
          <div className="rounded-xl bg-background border border-border p-3 text-center">
            <p className="text-base font-bold text-operational-value">{fmtBRL(func.salario)}</p>
            <p className="text-[10px] text-muted-foreground">Salário</p>
          </div>
        </div>

        {/* Alertas de documentos */}
        {(docsVencidos > 0 || docsVenceBreve > 0) && (
          <div className="mt-3 flex gap-2 flex-wrap">
            {docsVencidos > 0 && (
              <button onClick={() => setAba("documentos")} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-red-500/15 text-red-400 border border-red-500/30">
                <AlertTriangle className="w-3 h-3" /> {docsVencidos} doc{docsVencidos > 1 ? "s" : ""} vencido{docsVencidos > 1 ? "s" : ""}
              </button>
            )}
            {docsVenceBreve > 0 && (
              <button onClick={() => setAba("documentos")} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-yellow-500/15 text-yellow-400 border border-yellow-500/30">
                <AlertTriangle className="w-3 h-3" /> {docsVenceBreve} vence em breve
              </button>
            )}
          </div>
        )}
      </div>

      {/* Abas */}
      <div className="flex border-b border-border bg-background sticky top-[60px] z-20 overflow-x-auto">
        {ABAS.map(a => {
          const Icon = a.icon;
          return (
            <button
              key={a.id}
              onClick={() => setAba(a.id)}
              className={`relative flex items-center gap-1.5 px-4 py-3 text-xs font-medium whitespace-nowrap transition-colors border-b-2 ${
                aba === a.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {a.label}
              {(a as any).badge && (
                <span className="absolute top-1.5 right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] flex items-center justify-center font-bold">
                  {(a as any).badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="px-4 py-4 max-w-2xl mx-auto space-y-4">

        {/* ── ABA CADASTRO ─────────────────────────────────────────────────── */}
        {aba === "cadastro" && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Dados Cadastrais</h2>
              {isAdmin && !editando && (
                <button onClick={() => setEditando(true)} className="flex items-center gap-1.5 text-xs text-primary hover:underline">
                  <Edit2 className="w-3.5 h-3.5" /> Editar
                </button>
              )}
              {editando && (
                <div className="flex gap-3">
                  <button onClick={() => { setEditando(false); setForm(func); }} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                    <X className="w-3.5 h-3.5" /> Cancelar
                  </button>
                  <button onClick={salvarEdicao} disabled={salvando} className="flex items-center gap-1 text-xs text-primary hover:underline font-semibold">
                    <Check className="w-3.5 h-3.5" /> {salvando ? "Salvando..." : "Salvar"}
                  </button>
                </div>
              )}
            </div>

            {/* Dados principais */}
            <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
              <div className="px-4 py-2 bg-muted/30">
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Dados Profissionais</p>
              </div>
              {[
                { label: "Nome Completo", field: "name" as const, icon: User },
                { label: "Matrícula", field: "matricula" as const, icon: Shield },
              ].map(row => (
                <div key={row.field} className="flex items-center gap-3 px-4 py-3">
                  <row.icon className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-muted-foreground">{row.label}</p>
                    {editando
                      ? <input value={(form[row.field] as string) || ""} onChange={e => setForm(p => ({ ...p, [row.field]: e.target.value }))}
                          className="w-full text-sm bg-transparent border-b border-primary/40 outline-none py-0.5 text-foreground" />
                      : <p className="text-sm font-medium text-foreground truncate">{(func as any)[row.field] || "—"}</p>
                    }
                  </div>
                </div>
              ))}

              <ResponsavelField
                editando={editando}
                value={form.responsavel || ""}
                selectedId={form.responsavel_employee_id || null}
                displayValue={(func as any).responsavel || ""}
                companyId={func.company_id || null}
                employeeId={func.id}
                onChange={(nome, id) => setForm((p) => ({ ...p, responsavel: nome, responsavel_employee_id: id }))}
              />

              <CentroCustoField
                editando={editando}
                codigo={String((form as any).centro_custo_codigo || "")}
                descricao={String((form as any).centro_custo_descricao || form.centro_custo || "")}
                displayCodigo={String((func as any).centro_custo_codigo || "")}
                displayDescricao={String((func as any).centro_custo_descricao || (func as any).centro_custo || "")}
                onChange={(codigo, descricao) => setForm((p) => ({
                  ...p,
                  centro_custo: descricao,
                  centro_custo_descricao: descricao,
                  centro_custo_codigo: codigo,
                }))}
              />

              {/* Função — select oficial do cadastro de funções */}
              <div className="flex items-center gap-3 px-4 py-3">
                <Briefcase className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-muted-foreground">Função</p>
                  <select
                    value={((form as any).funcao_id ?? (func as any).funcao_id ?? "") as string}
                    disabled={!editando}
                    onChange={(e) => {
                      if (!editando) return;
                      const funcaoId = e.target.value || null;
                      const funcaoNome = funcaoId ? (funcoes.find((f) => f.id === funcaoId)?.nome || "") : "";
                      setForm((p) => ({
                        ...p,
                        funcao_id: funcaoId,
                        role: funcaoNome || p.role || "",
                      }));
                    }}
                    className={`w-full text-sm border border-border rounded-lg px-2 py-1 mt-0.5 ${editando ? "bg-background" : "bg-muted/40 text-foreground"}`}
                  >
                    {!((form as any).funcao_id ?? (func as any).funcao_id) && (
                      <option value="">{func.role || "—"}</option>
                    )}
                    {funcoes.map((f) => (
                      <option key={f.id} value={f.id}>{f.nome}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Campo Equipe — select puxando de ci_equipes */}
              <EquipeField editando={editando} value={form.equipe || ""} displayValue={(func as any).equipe || "—"} onChange={v => setForm(p => ({ ...p, equipe: v }))} />
              {/* Datas */}
              {[
                { label: "Data de Admissão", field: "data_admissao" as const, display: fmtDate(func.data_admissao) },
                { label: "Data de Nascimento", field: "data_nascimento" as const, display: `${fmtDate(func.data_nascimento)}${func.data_nascimento ? ` (${calcIdade(func.data_nascimento)})` : ""}` },
                ...(((form.status || func.status) === "demitido" || func.data_demissao)
                  ? [{ label: "Data de Demissão", field: "data_demissao" as const, display: fmtDate(func.data_demissao) }]
                  : []),
              ].map(row => (
                <div key={row.field} className="flex items-center gap-3 px-4 py-3">
                  <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-muted-foreground">{row.label}</p>
                    {editando
                      ? <input type="date" value={(form[row.field] as string) || ""} onChange={e => setForm(p => ({ ...p, [row.field]: e.target.value }))}
                          className="w-full text-sm bg-background border border-border rounded-lg px-2 py-1 mt-0.5" />
                      : <p className="text-sm font-medium text-foreground">{row.display}</p>
                    }
                  </div>
                </div>
              ))}
              {/* Salário */}
              <div className="flex items-center gap-3 px-4 py-3">
                <Briefcase className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="flex-1">
                  <p className="text-[10px] text-muted-foreground">Salário</p>
                  {editando
                    ? <input type="number" step="0.01" value={form.salario ?? ""} onChange={e => setForm(p => ({ ...p, salario: parseFloat(e.target.value) || null }))}
                        className="w-full text-sm bg-transparent border-b border-primary/40 outline-none py-0.5 text-foreground" />
                    : <p className="text-sm font-medium text-operational-value">{fmtBRL(func.salario)}</p>
                  }
                </div>
              </div>
            </div>

            {/* Documentos & Contato */}
            <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
              <div className="px-4 py-2 bg-muted/30">
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Documentos & Contato</p>
              </div>
              {[
                { label: "CPF", field: "cpf" as const, icon: Shield, placeholder: "000.000.000-00" },
                { label: "RG", field: "rg" as const, icon: Shield, placeholder: "00.000.000-0" },
                { label: "Telefone", field: "telefone" as const, icon: Phone, placeholder: "(11) 99999-9999" },
                { label: "E-mail", field: "email" as const, icon: Mail, placeholder: "email@exemplo.com" },
              ].map(row => (
                <div key={row.field} className="flex items-center gap-3 px-4 py-3">
                  <row.icon className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-muted-foreground">{row.label}</p>
                    {editando
                      ? <input value={(form[row.field] as string) || ""} onChange={e => setForm(p => ({ ...p, [row.field]: e.target.value }))}
                          placeholder={row.placeholder} className="w-full text-sm bg-transparent border-b border-primary/40 outline-none py-0.5 text-foreground" />
                      : <p className="text-sm font-medium text-foreground">{(func as any)[row.field] || "—"}</p>
                    }
                  </div>
                </div>
              ))}
              {/* Status */}
              <div className="flex items-center gap-3 px-4 py-3">
                <Shield className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="flex-1">
                  <p className="text-[10px] text-muted-foreground">Status</p>
                  {editando
                    ? <>
   <select value={form.status || "ativo"} onChange={e => setForm(p => {
     const next = e.target.value;
     return {
       ...p,
       status: next,
       data_demissao: next === "demitido" ? p.data_demissao : null,
     };
   })}
     className="text-sm bg-background border border-border rounded-lg px-2 py-1 mt-0.5 w-full">
     {Object.entries(STATUS_CONFIG)
       .filter(([k]) => k !== "ferias")
       .map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
   </select>
   <p className="text-[10px] text-muted-foreground mt-1">
     Status "Férias" é automático via Programação de Férias.
   </p>
 </>
                    : <span className={`inline-flex text-xs px-2 py-0.5 rounded-full border font-medium ${statusCfg.cor}`}>{statusCfg.label}</span>
                  }
                </div>
              </div>
            </div>

            {/* Observações */}
            <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
              <div className="px-4 py-2 bg-muted/30">
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Observações</p>
              </div>
              <div className="px-4 py-3">
                <p className="text-[10px] text-muted-foreground mb-1">Obs. Geral</p>
                {editando
                  ? <textarea value={form.obs_geral || ""} onChange={e => setForm(p => ({ ...p, obs_geral: e.target.value }))} rows={3}
                      placeholder="Anotações gerais..." className="w-full text-sm bg-background border border-border rounded-xl px-3 py-2 outline-none resize-none" />
                  : <p className="text-sm text-foreground">{func.obs_geral || "—"}</p>
                }
              </div>
              <div className="px-4 py-3">
                <p className="text-[10px] text-muted-foreground mb-1">Obs. Ponto</p>
                {editando
                  ? <input value={form.obs_ponto || ""} onChange={e => setForm(p => ({ ...p, obs_ponto: e.target.value }))}
                      placeholder="Observações sobre ponto..." className="w-full text-sm bg-transparent border-b border-primary/40 outline-none py-0.5 text-foreground" />
                  : <p className="text-sm text-foreground">{func.obs_ponto || "—"}</p>
                }
              </div>
            </div>
          </>
        )}

        {/* ── ABA DOCUMENTOS ────────────────────────────────────────────────── */}
        {aba === "documentos" && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Documentos ({documentos.length})</h2>
              {isAdmin && (
                <button onClick={() => setModalDoc(true)}
                  className="flex items-center gap-1.5 text-xs bg-primary text-primary-foreground px-3 py-1.5 rounded-lg hover:opacity-90">
                  <Plus className="w-3.5 h-3.5" /> Adicionar
                </button>
              )}
            </div>

            {documentos.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-6 text-center">
                <FolderOpen className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">Nenhum documento cadastrado.</p>
                <p className="text-xs text-muted-foreground mt-1">Adicione CNH, ASO, CTPS, certificados e outros documentos.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {documentos.map(doc => {
                  const vencido = docVencido(doc.validade);
                  const venceBreve = docVenceBreve(doc.validade);
                  return (
                    <div key={doc.id} className={`rounded-xl border bg-card p-3 flex items-center gap-3 ${vencido ? "border-red-500/40" : venceBreve ? "border-yellow-500/40" : "border-border"}`}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-foreground">{doc.tipo}</p>
                          {vencido && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 font-medium flex items-center gap-1"><AlertTriangle className="w-2.5 h-2.5" />Vencido</span>}
                          {venceBreve && !vencido && <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-400 font-medium">Vence em breve</span>}
                          {!vencido && !venceBreve && doc.validade && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-400 font-medium flex items-center gap-1"><CheckCircle2 className="w-2.5 h-2.5" />Válido</span>}
                        </div>
                        {doc.descricao && <p className="text-xs text-muted-foreground mt-0.5">{doc.descricao}</p>}
                        {doc.validade && <p className="text-xs text-muted-foreground mt-0.5">Validade: {fmtDate(doc.validade)}</p>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {doc.arquivo_url && (
                          <StorageLink href={doc.arquivo_url} target="_blank" rel="noopener noreferrer"
                            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-primary">
                            <Eye className="w-4 h-4" />
                          </StorageLink>
                        )}
                        {isAdmin && (
                          <button onClick={() => removerDocumento(doc.id)} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-destructive">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ── ABA PONTO ────────────────────────────────────────────────────── */}
        {aba === "ponto" && (
          <>
            <h2 className="text-sm font-semibold">Ponto & Frequência</h2>
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "Dias Trabalhados", value: pontoResumo?.dias_trabalhados ?? "—", cor: "text-green-400" },
                { label: "Registros",        value: pontoResumo?.total_registros  ?? "—", cor: "text-blue-400" },
                { label: "Faltas",           value: pontoResumo?.faltas           ?? "—", cor: "text-red-400" },
              ].map(m => (
                <div key={m.label} className="rounded-xl border border-border bg-card p-3 text-center">
                  <p className={`text-2xl font-bold ${m.cor}`}>{m.value}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{m.label}</p>
                </div>
              ))}
            </div>
            {pontoResumo?.total_registros === 0 && (
              <div className="rounded-xl border border-border bg-card p-6 text-center">
                <Clock className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">Nenhum registro de ponto encontrado.</p>
              </div>
            )}
            {func.obs_ponto && (
              <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 p-3">
                <p className="text-xs font-semibold text-yellow-400 mb-1">⚠️ Obs. de Ponto</p>
                <p className="text-sm text-foreground">{func.obs_ponto}</p>
              </div>
            )}
            <button onClick={() => navigate(withContext("/rh/espelho-ponto"))}
              className="w-full text-xs text-primary border border-primary/30 rounded-xl py-2.5 hover:bg-primary/5 transition">
              Ver Espelho de Ponto →
            </button>
          </>
        )}

        {/* ── ABA VT (somente vale-transporte) ─────────────────────────────── */}
        {aba === "vt" && (
          <>
            <h2 className="text-sm font-semibold">Vale Transporte (VT)</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-card p-4 text-center col-span-2">
                <p className="text-3xl font-bold text-operational">{vtTotal != null ? fmtBRL(vtTotal) : "—"}</p>
                <p className="text-xs text-muted-foreground mt-1">Custo mensal estimado com VT</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3 text-center">
                <p className="text-xl font-bold text-operational-value">{fmtBRL(func.salario)}</p>
                <p className="text-[10px] text-muted-foreground">Salário Base</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3 text-center">
                <p className="text-xl font-bold text-operational-value">
                  {func.salario && vtTotal != null ? fmtBRL(func.salario + vtTotal) : "—"}
                </p>
                <p className="text-[10px] text-muted-foreground">Custo Total Est. (Salário + VT)</p>
              </div>
            </div>
            <button onClick={() => navigate(withContext("/vale-transporte"))}
              className="w-full text-xs text-primary border border-primary/30 rounded-xl py-2.5 hover:bg-primary/5 transition">
              Configurar conduções de VT →
            </button>
          </>
        )}

        {/* ── ABA CUSTOS (somente custo empresa) ─────────────────────────────── */}
        {aba === "custos" && (
          <>
            <h2 className="text-sm font-semibold">Custos do Funcionário</h2>
            <p className="text-[10px] text-emerald-700 font-semibold">VERSÃO CUSTOS FUNÇÃO/FICHA: bb89caa</p>
            <div className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Custo real mensal do funcionário</p>
                <span className="text-[10px] px-2 py-0.5 rounded-full border border-border text-muted-foreground">
                  Competência {custoMdo?.competencia || "—"}
                </span>
              </div>

              {!custoMdo ? (
                <p className="text-xs text-muted-foreground">Sem custo consolidado disponível para este funcionário.</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div className="rounded-lg border border-border p-2 text-center">
                      <p className="text-xs text-muted-foreground">Salário</p>
                      <p className="text-sm font-bold">{fmtBRL(custoMdo.salario)}</p>
                    </div>
                    <div className="rounded-lg border border-border p-2 text-center">
                      <p className="text-xs text-muted-foreground">Encargos</p>
                      <p className="text-sm font-bold">{fmtBRL(custoMdo.total_encargos)}</p>
                    </div>
                    <div className="rounded-lg border border-border p-2 text-center">
                      <p className="text-xs text-muted-foreground">Benefícios</p>
                      <p className="text-sm font-bold">
                        {fmtBRL((Number(custoMdo.assistencia_medica || 0) + Number(custoMdo.seguro_vida || 0) + Number(custoMdo.vale_refeicao || 0) + Number(custoMdo.totalpass || 0)) || null)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border p-2 text-center bg-muted/30">
                      <p className="text-xs text-muted-foreground">Custo total mensal</p>
                      <p className="text-sm font-bold text-operational">{fmtBRL(custoMdo.custo_total_mensal)}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] text-muted-foreground">
                    <div>Assist. médica: <strong className="text-operational-value">{fmtBRL(custoMdo.assistencia_medica)}</strong></div>
                    <div>Seguro vida: <strong className="text-operational-value">{fmtBRL(custoMdo.seguro_vida)}</strong></div>
                    <div>Vale refeição: <strong className="text-operational-value">{fmtBRL(custoMdo.vale_refeicao)}</strong></div>
                    <div>TotalPass: <strong className="text-operational-value">{fmtBRL(custoMdo.totalpass)}</strong></div>
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {/* ── ABA HISTÓRICO ─────────────────────────────────────────────────── */}
        {aba === "historico" && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Histórico / Prontuário</h2>
              {isAdmin && (
                <button onClick={() => setModalHistorico(true)}
                  className="flex items-center gap-1.5 text-xs bg-primary text-primary-foreground px-3 py-1.5 rounded-lg hover:opacity-90">
                  <Plus className="w-3.5 h-3.5" /> Novo evento
                </button>
              )}
            </div>
            {historico.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-6 text-center">
                <FileText className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">Nenhum evento registrado ainda.</p>
              </div>
            ) : (
              <div className="relative">
                <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-border" />
                <div className="space-y-4 pl-10">
                  {historico.map(h => (
                    <div key={h.id} className="relative">
                      <div className={`absolute -left-[26px] w-3 h-3 rounded-full ${tipoHistCor(h.tipo)} ring-2 ring-background`} />
                      <div className="rounded-xl border border-border bg-card p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[10px] px-2 py-0.5 rounded-full text-white font-medium ${tipoHistCor(h.tipo)}`}>{tipoHistLabel(h.tipo)}</span>
                              <span className="text-[10px] text-muted-foreground">{fmtDate(h.data)}</span>
                            </div>
                            <p className="text-sm text-foreground mt-1.5">{h.descricao}</p>
                          </div>
                          {isAdmin && (
                            <button onClick={() => removerEvento(h.id)} className="text-muted-foreground hover:text-destructive transition-colors shrink-0">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {aba === "ferias" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Ficha individual de férias</h2>
              <button type="button" onClick={() => navigate(withContext(`/gestao-pessoas/ferias?funcionario_id=${encodeURIComponent(func.id)}`))}
                className="text-xs rounded-lg bg-primary text-primary-foreground px-3 py-2">
                Abrir programação e registrar histórico
              </button>
            </div>
            <EmployeeVacationTimeline key={func.id} employeeId={func.id} companyId={func.company_id || null}
              viewerCompanyId={profile?.company_id || null} admission={func.data_admissao} />
          </>
        )}

        {/* ── ABA PENDÊNCIAS ─────────────────────────────────────────────────── */}
        {aba === "pendencias" && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Pendências de Gestão de Pessoas</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={carregarPendencias}
                  className="text-xs border border-border rounded-lg px-2.5 py-1.5 hover:bg-muted"
                >
                  Atualizar
                </button>
                <button
                  onClick={() => setAbrirNovaPendencia((v) => !v)}
                  className="text-xs bg-primary text-primary-foreground rounded-lg px-3 py-1.5 hover:opacity-90"
                >
                  {abrirNovaPendencia ? "Fechar" : "Nova pendência"}
                </button>
              </div>
            </div>

            {abrirNovaPendencia && (
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h3 className="text-sm font-semibold">Registrar pendência</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">Tipo *</label>
                    <select value={tipoPendencia} onChange={(e) => setTipoPendencia(e.target.value as DestinoRapido)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm">
                      {DESTINOS_RAPIDOS.map((d) => <option key={d.id} value={d.id}>{d.rotulo}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">Prioridade</label>
                    <select value={prioridadePendencia} onChange={(e) => setPrioridadePendencia(e.target.value as RhPendencia["prioridade"])} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm">
                      <option value="baixa">Baixa</option>
                      <option value="normal">Normal</option>
                      <option value="alta">Alta</option>
                      <option value="urgente">Urgente</option>
                    </select>
                  </div>
                </div>

                {tipoPendencia === "classificar" && (
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">Nova classificação *</label>
                    <input value={classificacaoNova} onChange={(e) => setClassificacaoNova(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm" placeholder="Ex: OPERADOR DE ROLO SR" />
                  </div>
                )}

                {tipoPendencia === "aumento" && (
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">Novo salário (R$) *</label>
                    <input type="number" step="0.01" value={novoSalario} onChange={(e) => setNovoSalario(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm" placeholder="Ex: 4200.00" />
                  </div>
                )}

                {tipoPendencia === "demitir" && (
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">Tipo de demissão</label>
                    <select value={tipoDemissao} onChange={(e) => setTipoDemissao(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm">
                      <option value="sem_justa_causa">Sem justa causa</option>
                      <option value="com_justa_causa">Com justa causa</option>
                      <option value="termino_contrato">Término de contrato</option>
                    </select>
                  </div>
                )}

                {tipoPendencia === "substituir" && (
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">Substituto sugerido</label>
                    <input value={substitutoSugerido} onChange={(e) => setSubstitutoSugerido(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm" placeholder="Nome do substituto" />
                  </div>
                )}

                {(tipoPendencia === "alocar" || tipoPendencia === "realocar") && (
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">{tipoPendencia === "realocar" ? "Nova equipe *" : "Equipe sugerida *"}</label>
                    <select value={equipeSugeridaPend} onChange={(e) => setEquipeSugeridaPend(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm">
                      <option value="">Selecione…</option>
                      {equipesPend.map((eq) => <option key={eq} value={eq}>{eq}</option>)}
                    </select>
                  </div>
                )}

                {tipoPendencia === "outro" && (
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase">Especifique o tipo *</label>
                    <input
                      value={outroTipoSolicitacao}
                      onChange={(e) => setOutroTipoSolicitacao(e.target.value)}
                      className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm"
                      placeholder="Ex: Transferência de obra"
                    />
                  </div>
                )}

                <div>
                  <label className="text-[10px] text-muted-foreground uppercase">Data efetiva desejada</label>
                  <input type="date" value={dataEfetivaPendencia} onChange={(e) => setDataEfetivaPendencia(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm" />
                </div>

                <div>
                  <label className="text-[10px] text-muted-foreground uppercase">Justificativa *</label>
                  <textarea value={justificativaPendencia} onChange={(e) => setJustificativaPendencia(e.target.value)} rows={3} className="w-full mt-1 rounded-lg border border-border bg-background px-2 py-2 text-sm" placeholder="Descreva o motivo" />
                </div>

                <div>
                  <label className="text-[10px] text-muted-foreground uppercase">Observações adicionais</label>
                  <input value={observacaoExtra} onChange={(e) => setObservacaoExtra(e.target.value)} className="w-full mt-1 h-9 rounded-lg border border-border bg-background px-2 text-sm" placeholder="Opcional" />
                </div>

                <div className="flex justify-end gap-2">
                  <button onClick={resetFormPendencia} className="h-9 px-3 rounded-lg border border-border text-xs hover:bg-muted">Cancelar</button>
                  <button onClick={criarPendencia} disabled={salvandoPendencia} className="h-9 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-60">
                    {salvandoPendencia ? "Salvando..." : "Registrar pendência"}
                  </button>
                </div>
              </div>
            )}

            {carregandoPendencias ? (
              <p className="text-sm text-muted-foreground">Carregando pendências...</p>
            ) : pendencias.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-6 text-center">
                <ListChecks className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">Nenhuma pendência registrada para este funcionário.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendencias.map((p) => (
                  <div key={p.id} className="rounded-xl border border-border bg-card p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">{rotuloPendencia(p)}</p>
                        <p className="text-[11px] text-muted-foreground">
                          Registrada em {new Date(p.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} por {p.solicitado_por_nome || "—"}
                        </p>
                      </div>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${PENDENCIA_STATUS_BADGE[p.status]}`}>
                        {PENDENCIA_STATUS_LABEL[p.status]}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground">Prioridade: <strong>{p.prioridade.toUpperCase()}</strong>{p.data_efetiva ? ` · Data efetiva: ${fmtDate(p.data_efetiva)}` : ""}</p>
                    <p className="text-sm">{p.justificativa}</p>

                    {p.tipo === "classificacao" && p.payload?.classificacao_nova && (
                      <p className="text-xs">Nova classificação: <strong>{String(p.payload.classificacao_nova)}</strong></p>
                    )}
                    {p.tipo === "aumento_salarial" && p.payload?.novo_salario != null && (
                      <p className="text-xs">Novo salário: <strong>{fmtBRL(Number(p.payload.novo_salario))}</strong></p>
                    )}
                    {p.tipo === "demissao" && p.payload?.tipo_demissao && (
                      <p className="text-xs">Tipo demissão: <strong>{String(p.payload.tipo_demissao)}</strong></p>
                    )}
                    {p.tipo === "substituicao" && p.payload?.substituto_sugerido && (
                      <p className="text-xs">Substituto sugerido: <strong>{String(p.payload.substituto_sugerido)}</strong></p>
                    )}
                    {p.tipo === "outros" && p.payload?.outro_tipo_solicitacao && (
                      <p className="text-xs">Tipo informado: <strong>{String(p.payload.outro_tipo_solicitacao)}</strong>{p.payload?.equipe_sugerida ? ` → ${String(p.payload.equipe_sugerida)}` : ""}</p>
                    )}

                    {p.parecer_gp && <p className="text-xs text-muted-foreground">Parecer GP: {p.parecer_gp}</p>}
                    {p.motivo_reprovacao && <p className="text-xs text-red-600">Motivo reprovação: {p.motivo_reprovacao}</p>}

                    {podeTramitarPendencias && (p.status === "aberta" || p.status === "em_analise") && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {p.status === "aberta" && (
                          <button onClick={() => atualizarStatusPendencia(p, "em_analise")} className="text-[11px] px-2.5 py-1 rounded border border-blue-300 text-blue-700 bg-blue-50 hover:bg-blue-100">
                            Marcar em análise
                          </button>
                        )}
                        {isPendenciaFerias(p as any) ? (
                          <button onClick={() => setAprovarFeriasPend(p)} className="text-[11px] px-2.5 py-1 rounded border border-green-300 text-green-700 bg-green-50 hover:bg-green-100">
                            📅 Programar férias
                          </button>
                        ) : (
                          <button onClick={() => atualizarStatusPendencia(p, "aprovada")} className="text-[11px] px-2.5 py-1 rounded border border-green-300 text-green-700 bg-green-50 hover:bg-green-100">
                            Aprovar
                          </button>
                        )}
                        <button onClick={() => atualizarStatusPendencia(p, "reprovada")} className="text-[11px] px-2.5 py-1 rounded border border-red-300 text-red-700 bg-red-50 hover:bg-red-100">
                          Reprovar
                        </button>
                        <button onClick={() => atualizarStatusPendencia(p, "cancelada")} className="text-[11px] px-2.5 py-1 rounded border border-zinc-300 text-zinc-700 bg-zinc-50 hover:bg-zinc-100">
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {aprovarFeriasPend && (
        <ProgramarFeriasPorFuncionario
          employeeId={func?.id || id || ""}
          onClose={() => setAprovarFeriasPend(null)}
          onSaved={async () => { setAprovarFeriasPend(null); toast({ title: "Férias programadas" }); await carregarPendencias(); }}
        />
      )}

      {/* Modal Novo Documento */}
      {modalDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-background border border-border p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Adicionar Documento</h3>
              <button onClick={() => setModalDoc(false)}><X className="w-5 h-5 text-muted-foreground" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground">Tipo de documento *</label>
                <select value={docTipo} onChange={e => setDocTipo(e.target.value)}
                  className="w-full mt-1 text-sm bg-background border border-border rounded-xl px-3 py-2">
                  {TIPOS_DOCUMENTO.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Descrição (opcional)</label>
                <input value={docDescricao} onChange={e => setDocDescricao(e.target.value)}
                  placeholder="Ex: CNH categoria B, vence 2026..." className="w-full mt-1 text-sm bg-background border border-border rounded-xl px-3 py-2" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Validade (opcional)</label>
                <input type="date" value={docValidade} onChange={e => setDocValidade(e.target.value)}
                  className="w-full mt-1 text-sm bg-background border border-border rounded-xl px-3 py-2" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Arquivo (opcional)</label>
                <div className="flex gap-2 mt-1">
                  <button type="button" onClick={() => docFileRef.current?.click()}
                    className="flex-1 h-10 rounded-xl border border-border bg-secondary flex items-center justify-center gap-2 text-sm text-muted-foreground hover:bg-muted">
                    <Upload className="w-4 h-4" /> Selecionar arquivo
                  </button>
                </div>
                {docFile && <p className="text-xs text-green-600 mt-1">📎 {docFile.name}</p>}
                <input ref={docFileRef} type="file" accept="image/*,application/pdf" className="hidden"
                  onChange={e => setDocFile(e.target.files?.[0] || null)} />
              </div>
            </div>
            <button onClick={salvarDocumento} disabled={salvandoDoc || !docTipo}
              className="w-full h-11 rounded-xl bg-primary text-primary-foreground font-bold text-sm disabled:opacity-50">
              {salvandoDoc ? "Salvando..." : "Salvar Documento"}
            </button>
          </div>
        </div>
      )}

      {/* Modal Novo Evento Histórico */}
      {modalHistorico && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-background border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Novo Evento</h3>
              <button onClick={() => setModalHistorico(false)}><X className="w-5 h-5 text-muted-foreground" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground">Tipo de evento</label>
                <select value={novoEvento.tipo} onChange={e => setNovoEvento(p => ({ ...p, tipo: e.target.value }))}
                  className="w-full mt-1 text-sm bg-background border border-border rounded-xl px-3 py-2">
                  {TIPO_HISTORICO.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Data</label>
                <input type="date" value={novoEvento.data} onChange={e => setNovoEvento(p => ({ ...p, data: e.target.value }))}
                  className="w-full mt-1 text-sm bg-background border border-border rounded-xl px-3 py-2" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Descrição *</label>
                <textarea value={novoEvento.descricao} onChange={e => setNovoEvento(p => ({ ...p, descricao: e.target.value }))}
                  rows={3} placeholder="Descreva o evento..."
                  className="w-full mt-1 text-sm bg-background border border-border rounded-xl px-3 py-2 resize-none outline-none" />
              </div>
            </div>
            <button onClick={adicionarEvento} disabled={salvandoEvento || !novoEvento.descricao.trim()}
              className="w-full h-11 rounded-xl bg-primary text-primary-foreground font-bold text-sm disabled:opacity-50">
              {salvandoEvento ? "Salvando..." : "Registrar evento"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
