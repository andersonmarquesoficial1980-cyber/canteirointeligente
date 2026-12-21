import { useNavState } from "@/hooks/useNavState";
import { StorageLink } from "@/components/StorageMedia";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, IdCard, Plus, Save, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useSmartBack } from "@/hooks/useSmartBack";

type MultaRow = {
  id: string;
  company_id: string;
  data_infracao: string;
  hora_infracao: string | null;
  placa: string;
  equipment_fleet: string | null;
  equipamento_id: string | null;
  auto_infracao: string | null;
  local_infracao: string | null;
  descricao: string | null;
  valor: number | null;
  status: string;
  condutor_nome: string | null;
  condutor_employee_id: string | null;
  observacoes: string | null;
  pontos: number | null;
  tipo_registro: string | null;
  codigo_orgao: string | null;
  codigo_infracao: string | null;
  orgao_autuador: string | null;
  gravidade: string | null;
  data_vencimento: string | null;
  municipio: string | null;
  uf: string | null;
  veiculo_modelo: string | null;
  cobranca_condutor: string | null;
  cnh_condutor: string | null;
  created_at: string;
};

type EquipRow = {
  id: string;
  placa: string | null;
  frota: string | null;
  centro_custo: string | null;
  tipo: string | null;
};

type EmployeeRow = {
  id: string;
  name: string;
  role: string | null;
  status: string | null;
};

type CnhDoc = {
  id: string;
  employee_id: string;
  arquivo_url: string | null;
  validade: string | null;
  status: string | null;
  tipo: string | null;
};

const STATUS_OPTIONS = [
  { value: "pendente", label: "Pendente" },
  { value: "contestada", label: "Contestada" },
  { value: "paga", label: "Paga" },
  { value: "cancelada", label: "Cancelada" },
];

function fmtDate(data: string | null | undefined) {
  if (!data) return "—";
  const [y, m, d] = data.split("-");
  if (!y || !m || !d) return data;
  return `${d}/${m}/${y}`;
}

function fmtBRL(v: number | null | undefined) {
  if (v == null) return "—";
  return Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function normPlate(v: string | null | undefined) {
  return String(v || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function normText(v: string | null | undefined) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

export default function GestaoFrotasMultas() {
  const navigate = useNavigate();
  const goBack = useSmartBack("/gestao-frotas");
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [companyId, setCompanyId] = useState<string>("");
  const [multas, setMultas] = useState<MultaRow[]>([]);
  const [equipamentos, setEquipamentos] = useState<EquipRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [cnhByEmployee, setCnhByEmployee] = useState<Record<string, CnhDoc | null>>({});
  const [filtroDataInicio, setFiltroDataInicio] = useNavState("GestaoFrotasMultas.filtroDataInicio", "");
  const [filtroDataFim, setFiltroDataFim] = useNavState("GestaoFrotasMultas.filtroDataFim", "");
  const [filtroStatus, setFiltroStatus] = useNavState("GestaoFrotasMultas.filtroStatus", "__todos_status");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detalhesAbertos, setDetalhesAbertos] = useState<Record<string, boolean>>({});
  const [mostrarFormularioNovo, setMostrarFormularioNovo] = useState(false);
  const [editForm, setEditForm] = useState({
    condutor_nome: "",
    condutor_employee_id: "",
    auto_infracao: "",
    valor: "",
    pontos: "",
    local_infracao: "",
    descricao: "",
    data_vencimento: "",
    observacoes: "",
  });

  const [form, setForm] = useState({
    data_infracao: new Date().toISOString().slice(0, 10),
    hora_infracao: "",
    placa: "",
    equipment_fleet: "",
    equipamento_id: "",
    auto_infracao: "",
    local_infracao: "",
    descricao: "",
    valor: "",
    pontos: "",
    gravidade: "",
    codigo_infracao: "",
    orgao_autuador: "",
    data_vencimento: "",
    municipio: "",
    uf: "",
    veiculo_modelo: "",
    cobranca_condutor: "",
    status: "pendente",
    condutor_nome: "",
    condutor_employee_id: "",
    observacoes: "",
  });

  const employeeById = useMemo(() => {
    const map = new Map<string, EmployeeRow>();
    for (const e of employees) map.set(e.id, e);
    return map;
  }, [employees]);

  const equipamentosByPlaca = useMemo(() => {
    const map = new Map<string, EquipRow>();
    for (const eq of equipamentos) {
      const n = normPlate(eq.placa);
      if (n) map.set(n, eq);
    }
    return map;
  }, [equipamentos]);

  const multasFiltradas = useMemo(() => {
    return multas.filter((m) => {
      if (filtroDataInicio && m.data_infracao < filtroDataInicio) return false;
      if (filtroDataFim && m.data_infracao > filtroDataFim) return false;
      if (filtroStatus !== "__todos_status" && m.status !== filtroStatus) return false;
      return true;
    });
  }, [multas, filtroDataInicio, filtroDataFim, filtroStatus]);

  const resumoMultasFiltradas = useMemo(() => {
    const total = multasFiltradas.length;
    const totalValor = multasFiltradas.reduce((acc, m) => acc + Number(m.valor || 0), 0);
    return { total, totalValor };
  }, [multasFiltradas]);

  useEffect(() => {
    carregarTudo();
  }, []);

  async function carregarTudo() {
    setLoading(true);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData?.user?.id;
      if (!userId) {
        toast({ title: "Sessão inválida", variant: "destructive" });
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("company_id")
        .eq("user_id", userId)
        .maybeSingle();

      const cid = (profile as any)?.company_id as string | undefined;
      if (!cid) {
        toast({ title: "Empresa não encontrada para o usuário", variant: "destructive" });
        return;
      }
      setCompanyId(cid);

      const [{ data: multasRows, error: multasErr }, { data: equips }, { data: emps }] = await Promise.all([
        (supabase as any)
          .from("gestao_frotas_multas")
          .select("*")
          .eq("company_id", cid)
          .order("data_infracao", { ascending: false })
          .order("hora_infracao", { ascending: false })
          .order("created_at", { ascending: false }),
        (supabase as any)
          .from("equipamentos")
          .select("id,placa,frota,centro_custo,tipo")
          .eq("company_id", cid)
          .order("frota"),
        (supabase as any)
          .from("employees")
          .select("id,name,role,status")
          .eq("company_id", cid)
          .order("name"),
      ]);

      if (multasErr) throw multasErr;

      const multasSafe = (multasRows || []) as MultaRow[];
      setMultas(multasSafe);
      setEquipamentos((equips || []) as EquipRow[]);
      setEmployees((emps || []) as EmployeeRow[]);

      await carregarCnhPorEmployee(multasSafe);
    } catch (e: any) {
      toast({ title: "Erro ao carregar multas", description: e?.message || "", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  async function carregarCnhPorEmployee(rows: MultaRow[]) {
    const employeeIds = Array.from(new Set(rows.map((m) => m.condutor_employee_id).filter(Boolean))) as string[];
    if (employeeIds.length === 0) {
      setCnhByEmployee({});
      return;
    }

    const { data: docs } = await (supabase as any)
      .from("employee_documentos")
      .select("id,employee_id,arquivo_url,validade,status,tipo,created_at")
      .in("employee_id", employeeIds)
      .ilike("tipo", "%CNH%")
      .order("created_at", { ascending: false });

    const map: Record<string, CnhDoc | null> = {};
    for (const id of employeeIds) map[id] = null;

    for (const d of (docs || []) as CnhDoc[]) {
      if (!map[d.employee_id]) map[d.employee_id] = d;
    }

    setCnhByEmployee(map);
  }

  async function sugerirCondutorPorEquipData(eq: EquipRow, dataRef: string): Promise<{ employeeId: string | null; nome: string | null }> {
    const chaves = [eq.frota, eq.placa, eq.centro_custo].map((v) => String(v || "").trim()).filter(Boolean);
    if (!companyId || !dataRef || chaves.length === 0) return { employeeId: null, nome: null };

    let diariosQuery = (supabase as any)
      .from("equipment_diaries")
      .select("operator_name,operator_solo,operator_id,operator_solo_id,date,created_at,status")
      .eq("company_id", companyId)
      .eq("date", dataRef)
      .order("created_at", { ascending: false })
      .limit(20);

    diariosQuery = chaves.length === 1
      ? diariosQuery.eq("equipment_fleet", chaves[0])
      : diariosQuery.in("equipment_fleet", chaves);

    const { data: diarios } = await diariosQuery;
    const manual = (diarios || []).find((d: any) => String(d.status || "").toLowerCase() !== "auto");
    if (!manual) return { employeeId: null, nome: null };

    const employeeId = manual.operator_id || manual.operator_solo_id || null;
    const nome = String(manual.operator_name || manual.operator_solo || "").trim() || null;
    return { employeeId, nome };
  }

  async function sugerirPorPlacaEData(placaInput: string, dataRef: string) {
    const placaNorm = normPlate(placaInput);
    const eq = equipamentosByPlaca.get(placaNorm);

    if (eq) {
      setForm((prev) => ({
        ...prev,
        equipment_fleet: eq.frota || eq.centro_custo || "",
        equipamento_id: eq.id,
      }));
    } else {
      setForm((prev) => ({ ...prev, equipment_fleet: "", equipamento_id: "" }));
      return;
    }

    const sugestao = await sugerirCondutorPorEquipData(eq, dataRef);
    if (!sugestao.employeeId && !sugestao.nome) return;

    if (sugestao.employeeId) {
      const emp = employeeById.get(sugestao.employeeId);
      setForm((prev) => ({
        ...prev,
        condutor_employee_id: sugestao.employeeId || "",
        condutor_nome: emp?.name || sugestao.nome || "",
      }));
      return;
    }

    if (sugestao.nome) {
      const nomeNorm = normText(sugestao.nome);
      const candidato = employees.find((e) => normText(e.name) === nomeNorm);

      setForm((prev) => ({
        ...prev,
        condutor_nome: sugestao.nome || "",
        condutor_employee_id: candidato?.id || "",
      }));
    }
  }

  async function salvarMulta() {
    if (!companyId) return;
    if (!form.data_infracao || !form.placa.trim()) {
      toast({ title: "Data e placa são obrigatórios", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const autoNormalizado = form.auto_infracao.trim().toUpperCase() || null;
      const placaNormalizada = form.placa.trim().toUpperCase();

      if (autoNormalizado) {
        const { data: jaExiste } = await (supabase as any)
          .from("gestao_frotas_multas")
          .select("id")
          .eq("company_id", companyId)
          .eq("data_infracao", form.data_infracao)
          .eq("placa", placaNormalizada)
          .eq("auto_infracao", autoNormalizado)
          .limit(1)
          .maybeSingle();

        if (jaExiste?.id) {
          toast({ title: "Multa já cadastrada", description: "Mesmo Auto+Placa+Data já existe no banco.", variant: "destructive" });
          return;
        }
      }

      const payload = {
        company_id: companyId,
        data_infracao: form.data_infracao,
        hora_infracao: form.hora_infracao || null,
        placa: placaNormalizada,
        equipment_fleet: form.equipment_fleet || null,
        equipamento_id: form.equipamento_id || null,
        auto_infracao: autoNormalizado,
        local_infracao: form.local_infracao.trim() || null,
        descricao: form.descricao.trim() || null,
        valor: form.valor ? Number(form.valor.replace(",", ".")) : 0,
        pontos: form.pontos ? Number(form.pontos) : null,
        gravidade: form.gravidade.trim() || null,
        codigo_infracao: form.codigo_infracao.trim() || null,
        orgao_autuador: form.orgao_autuador.trim() || null,
        data_vencimento: form.data_vencimento || null,
        municipio: form.municipio.trim() || null,
        uf: form.uf.trim().toUpperCase() || null,
        veiculo_modelo: form.veiculo_modelo.trim() || null,
        cobranca_condutor: form.cobranca_condutor.trim() || null,
        status: form.status || "pendente",
        condutor_nome: form.condutor_nome.trim() || null,
        condutor_employee_id: form.condutor_employee_id || null,
        observacoes: form.observacoes.trim() || null,
      };

      const { error } = await (supabase as any).from("gestao_frotas_multas").insert(payload);
      if (error) throw error;

      toast({ title: "Multa cadastrada" });

      setForm({
        data_infracao: new Date().toISOString().slice(0, 10),
        hora_infracao: "",
        placa: "",
        equipment_fleet: "",
        equipamento_id: "",
        auto_infracao: "",
        local_infracao: "",
        descricao: "",
        valor: "",
        pontos: "",
        gravidade: "",
        codigo_infracao: "",
        orgao_autuador: "",
        data_vencimento: "",
        municipio: "",
        uf: "",
        veiculo_modelo: "",
        cobranca_condutor: "",
        status: "pendente",
        condutor_nome: "",
        condutor_employee_id: "",
        observacoes: "",
      });

      setMostrarFormularioNovo(false);

      await carregarTudo();
    } catch (e: any) {
      toast({ title: "Erro ao salvar multa", description: e?.message || "", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function atualizarStatus(multaId: string, status: string) {
    const old = multas;
    setMultas((prev) => prev.map((m) => (m.id === multaId ? { ...m, status } : m)));

    const { error } = await (supabase as any)
      .from("gestao_frotas_multas")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", multaId);

    if (error) {
      setMultas(old);
      toast({ title: "Falha ao atualizar status", description: error.message, variant: "destructive" });
    }
  }

  function iniciarEdicao(m: MultaRow) {
    setEditingId(m.id);
    setEditForm({
      condutor_nome: m.condutor_nome || "",
      condutor_employee_id: m.condutor_employee_id || "",
      auto_infracao: m.auto_infracao || "",
      valor: m.valor == null ? "" : String(m.valor),
      pontos: m.pontos == null ? "" : String(m.pontos),
      local_infracao: m.local_infracao || "",
      descricao: m.descricao || "",
      data_vencimento: m.data_vencimento || "",
      observacoes: m.observacoes || "",
    });
  }

  async function salvarEdicaoMulta(multaId: string) {
    try {
      const payload = {
        condutor_nome: editForm.condutor_nome.trim() || null,
        condutor_employee_id: editForm.condutor_employee_id || null,
        auto_infracao: editForm.auto_infracao.trim().toUpperCase() || null,
        valor: editForm.valor ? Number(editForm.valor.replace(",", ".")) : 0,
        pontos: editForm.pontos ? Number(editForm.pontos) : null,
        local_infracao: editForm.local_infracao.trim() || null,
        descricao: editForm.descricao.trim() || null,
        data_vencimento: editForm.data_vencimento || null,
        observacoes: editForm.observacoes.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const { error } = await (supabase as any)
        .from("gestao_frotas_multas")
        .update(payload)
        .eq("id", multaId);

      if (error) throw error;
      toast({ title: "Multa atualizada" });
      setEditingId(null);
      await carregarTudo();
    } catch (e: any) {
      toast({ title: "Erro ao atualizar multa", description: e?.message || "", variant: "destructive" });
    }
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center">Carregando multas...</div>;
  }

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">Gerenciamento de Multas</p>
          <p className="text-[11px] text-primary-foreground/80">Frotas • Condutor • CNH</p>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        <div className="rdo-card space-y-3 border border-primary/10">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="font-semibold text-sm">Nova multa operacional</p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-operational-neutral">{multas.length} registrada(s)</span>
              <Button
                type="button"
                variant={mostrarFormularioNovo ? "outline" : "default"}
                size="sm"
                className="gap-2"
                onClick={() => setMostrarFormularioNovo((prev) => !prev)}
              >
                <Plus className="w-4 h-4" />
                {mostrarFormularioNovo ? "Ocultar formulário" : "+ Cadastrar nova multa"}
              </Button>
            </div>
          </div>

          {mostrarFormularioNovo ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input type="date" value={form.data_infracao} onChange={(e) => {
                  const data = e.target.value;
                  setForm((p) => ({ ...p, data_infracao: data }));
                  if (form.placa) sugerirPorPlacaEData(form.placa, data);
                }} />
                <Input type="time" value={form.hora_infracao} onChange={(e) => setForm((p) => ({ ...p, hora_infracao: e.target.value }))} />

                <Input
                  placeholder="Placa (ex.: FNP7D91)"
                  value={form.placa}
                  onChange={(e) => setForm((p) => ({ ...p, placa: e.target.value.toUpperCase() }))}
                  onBlur={() => sugerirPorPlacaEData(form.placa, form.data_infracao)}
                />
                <Input placeholder="Frota (automático)" value={form.equipment_fleet} onChange={(e) => setForm((p) => ({ ...p, equipment_fleet: e.target.value }))} />

                <Input placeholder="Auto de infração" value={form.auto_infracao} onChange={(e) => setForm((p) => ({ ...p, auto_infracao: e.target.value }))} />
                <Input placeholder="Valor (R$)" value={form.valor} onChange={(e) => setForm((p) => ({ ...p, valor: e.target.value }))} />

                <Input placeholder="Pontos" value={form.pontos} onChange={(e) => setForm((p) => ({ ...p, pontos: e.target.value }))} />
                <Input placeholder="Gravidade" value={form.gravidade} onChange={(e) => setForm((p) => ({ ...p, gravidade: e.target.value }))} />

                <Input className="sm:col-span-2" placeholder="Local da infração" value={form.local_infracao} onChange={(e) => setForm((p) => ({ ...p, local_infracao: e.target.value }))} />
                <Input className="sm:col-span-2" placeholder="Descrição" value={form.descricao} onChange={(e) => setForm((p) => ({ ...p, descricao: e.target.value }))} />

                <Input placeholder="Código da infração" value={form.codigo_infracao} onChange={(e) => setForm((p) => ({ ...p, codigo_infracao: e.target.value }))} />
                <Input placeholder="Órgão autuador" value={form.orgao_autuador} onChange={(e) => setForm((p) => ({ ...p, orgao_autuador: e.target.value }))} />

                <Input type="date" placeholder="Vencimento" value={form.data_vencimento} onChange={(e) => setForm((p) => ({ ...p, data_vencimento: e.target.value }))} />
                <Input placeholder="Cobrança ao condutor (Sim/Não)" value={form.cobranca_condutor} onChange={(e) => setForm((p) => ({ ...p, cobranca_condutor: e.target.value }))} />

                <Input placeholder="Município" value={form.municipio} onChange={(e) => setForm((p) => ({ ...p, municipio: e.target.value }))} />
                <Input placeholder="UF" value={form.uf} onChange={(e) => setForm((p) => ({ ...p, uf: e.target.value.toUpperCase() }))} />

                <Input className="sm:col-span-2" placeholder="Veículo / Modelo" value={form.veiculo_modelo} onChange={(e) => setForm((p) => ({ ...p, veiculo_modelo: e.target.value }))} />

                <Select
                  value={form.condutor_employee_id || "__manual"}
                  onValueChange={(value) => {
                    if (value === "__manual") {
                      setForm((p) => ({ ...p, condutor_employee_id: "" }));
                      return;
                    }
                    const emp = employeeById.get(value);
                    setForm((p) => ({ ...p, condutor_employee_id: value, condutor_nome: emp?.name || p.condutor_nome }));
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Condutor (opcional)" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__manual">Selecionar manualmente (sem vínculo)</SelectItem>
                    {employees.map((e) => (
                      <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Input placeholder="Nome do condutor" value={form.condutor_nome} onChange={(e) => setForm((p) => ({ ...p, condutor_nome: e.target.value }))} />

                <Select value={form.status} onValueChange={(v) => setForm((p) => ({ ...p, status: v }))}>
                  <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Input placeholder="Observações" value={form.observacoes} onChange={(e) => setForm((p) => ({ ...p, observacoes: e.target.value }))} />
              </div>

              <div className="flex gap-2">
                <Button onClick={salvarMulta} disabled={saving} className="flex-1 gap-2">
                  {saving ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {saving ? "Salvando..." : "Cadastrar multa"}
                </Button>
                <Button type="button" variant="outline" onClick={() => setMostrarFormularioNovo(false)}>
                  Cancelar
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Formulário oculto. Clique em <strong>+ Cadastrar nova multa</strong> para cadastrar.</p>
          )}
        </div>

        <div className="rdo-card space-y-3 border border-primary/10">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="font-semibold text-sm">Filtros da lista de multas</p>
            <span className="text-xs text-muted-foreground">
              {resumoMultasFiltradas.total} registro(s) • {fmtBRL(resumoMultasFiltradas.totalValor)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Input type="date" value={filtroDataInicio} onChange={(e) => setFiltroDataInicio(e.target.value)} />
            <Input type="date" value={filtroDataFim} onChange={(e) => setFiltroDataFim(e.target.value)} />
            <Select value={filtroStatus} onValueChange={setFiltroStatus}>
              <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__todos_status">Todos os status</SelectItem>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setFiltroDataInicio("");
                setFiltroDataFim("");
                setFiltroStatus("__todos_status");
              }}
            >
              Limpar filtros
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          {multasFiltradas.length === 0 ? (
            <div className="rdo-card text-sm text-muted-foreground">Nenhuma multa no filtro selecionado.</div>
          ) : multasFiltradas.map((m) => {
            const cnh = m.condutor_employee_id ? cnhByEmployee[m.condutor_employee_id] : null;
            const emp = m.condutor_employee_id ? employeeById.get(m.condutor_employee_id) : null;

            return (
              <div key={m.id} className="rdo-card space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="font-semibold text-sm">{m.equipment_fleet || m.placa} • {fmtDate(m.data_infracao)} {m.hora_infracao || ""}</p>
                  <Select value={m.status} onValueChange={(v) => atualizarStatus(m.id, v)}>
                    <SelectTrigger className="h-8 w-[150px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {STATUS_OPTIONS.map((s) => (
                        <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="text-xs text-muted-foreground grid grid-cols-1 sm:grid-cols-2 gap-1">
                  <p><strong>Placa:</strong> {m.placa}</p>
                  <p><strong>Auto:</strong> {m.auto_infracao || "—"}</p>
                  <p><strong>Local:</strong> {m.local_infracao || "—"}</p>
                  <p><strong>Valor:</strong> {fmtBRL(m.valor)}</p>
                  <p className="sm:col-span-2"><strong>Descrição da multa:</strong> {m.descricao || "—"}</p>
                </div>

                {detalhesAbertos[m.id] && (
                  <div className="text-xs text-muted-foreground grid grid-cols-1 sm:grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-2">
                    <p><strong>Pontos:</strong> {m.pontos ?? "—"}</p>
                    <p><strong>Gravidade:</strong> {m.gravidade || "—"}</p>
                    <p><strong>Cód. Infração:</strong> {m.codigo_infracao || "—"}</p>
                    <p><strong>Vencimento:</strong> {fmtDate(m.data_vencimento)}</p>
                    <p className="sm:col-span-2"><strong>Órgão autuador:</strong> {m.orgao_autuador || "—"}</p>
                    <p><strong>Município/UF:</strong> {m.municipio || "—"}{m.uf ? ` • ${m.uf}` : ""}</p>
                    <p><strong>Cobrança condutor:</strong> {m.cobranca_condutor || "—"}</p>
                    <p className="sm:col-span-2"><strong>Veículo/Modelo:</strong> {m.veiculo_modelo || "—"}</p>
                  </div>
                )}

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1">
                  <p className="text-xs flex items-center gap-1"><User className="w-3.5 h-3.5" /> <strong>Condutor:</strong> {m.condutor_nome || "Não informado"}</p>

                  {m.condutor_employee_id ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-muted-foreground">{emp?.role || "Função não informada"}</span>
                      <button className="underline text-primary" onClick={() => navigate(`/gestao-pessoas/${m.condutor_employee_id}`)}>
                        Abrir ficha
                      </button>
                    </div>
                  ) : null}

                  <p className="text-xs flex items-center gap-1"><IdCard className="w-3.5 h-3.5" /> <strong>CNH:</strong></p>
                  {cnh?.arquivo_url ? (
                    <div className="text-xs flex flex-wrap items-center gap-2">
                      <StorageLink className="underline text-primary" href={cnh.arquivo_url} target="_blank" rel="noreferrer">Ver anexo CNH</StorageLink>
                      <span className="text-muted-foreground">Validade: {fmtDate(cnh.validade)}</span>
                    </div>
                  ) : (
                    <p className="text-xs text-orange-700">Sem CNH anexada para este condutor.</p>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDetalhesAbertos((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                  >
                    {detalhesAbertos[m.id] ? "Ocultar detalhes" : "Ver detalhes"}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => (editingId === m.id ? setEditingId(null) : iniciarEdicao(m))}>
                    {editingId === m.id ? "Fechar edição" : "Editar multa"}
                  </Button>
                </div>

                {editingId === m.id && (
                  <div className="rounded-lg border border-primary/20 bg-white p-3 space-y-2">
                    <p className="text-xs font-semibold text-slate-700">Edição manual (ajuste de condutor e dados da multa)</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Input placeholder="Nome do condutor" value={editForm.condutor_nome} onChange={(e) => setEditForm((p) => ({ ...p, condutor_nome: e.target.value }))} />
                      <Select value={editForm.condutor_employee_id || "__manual"} onValueChange={(value) => {
                        if (value === "__manual") {
                          setEditForm((p) => ({ ...p, condutor_employee_id: "" }));
                          return;
                        }
                        const empSel = employeeById.get(value);
                        setEditForm((p) => ({ ...p, condutor_employee_id: value, condutor_nome: empSel?.name || p.condutor_nome }));
                      }}>
                        <SelectTrigger><SelectValue placeholder="Vincular funcionário" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__manual">Sem vínculo (manual)</SelectItem>
                          {employees.map((e) => (
                            <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Input placeholder="Auto de infração" value={editForm.auto_infracao} onChange={(e) => setEditForm((p) => ({ ...p, auto_infracao: e.target.value }))} />
                      <Input placeholder="Valor (R$)" value={editForm.valor} onChange={(e) => setEditForm((p) => ({ ...p, valor: e.target.value }))} />
                      <Input placeholder="Pontos" value={editForm.pontos} onChange={(e) => setEditForm((p) => ({ ...p, pontos: e.target.value }))} />
                      <Input type="date" value={editForm.data_vencimento} onChange={(e) => setEditForm((p) => ({ ...p, data_vencimento: e.target.value }))} />
                      <Input className="sm:col-span-2" placeholder="Local da infração" value={editForm.local_infracao} onChange={(e) => setEditForm((p) => ({ ...p, local_infracao: e.target.value }))} />
                      <Input className="sm:col-span-2" placeholder="Descrição" value={editForm.descricao} onChange={(e) => setEditForm((p) => ({ ...p, descricao: e.target.value }))} />
                      <Input className="sm:col-span-2" placeholder="Observações" value={editForm.observacoes} onChange={(e) => setEditForm((p) => ({ ...p, observacoes: e.target.value }))} />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditingId(null)}>Cancelar</Button>
                      <Button type="button" size="sm" onClick={() => salvarEdicaoMulta(m.id)}>Salvar edição</Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
