import { useNavState } from "@/hooks/useNavState";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Loader2, Fuel, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useSmartBack } from "@/hooks/useSmartBack";
import { fmtNum } from "@/lib/fmt";
import { erroBomba, TOLERANCIA_AFERICAO_PCT } from "@/lib/afericaoBomba";
import { loadIsFuelGestor } from "@/lib/fuelGestor";
import { loadFuelEquipment, loadFuelOperatorNames } from "@/lib/abastecimentoCatalog";
import {
  buildOgsOptions, buildSaidaTanqueRow, buildSaidaTerceirosRow, isVehicleFleet, parseLitros, totalNota,
} from "@/lib/tanqueAbastecimento";

type Aba = "saida" | "terceiros" | "entrada" | "afericao";
const ABAS: { id: Aba; label: string }[] = [
  { id: "saida", label: "⛽ Saída Tanque" },
  { id: "entrada", label: "🛢️ Entrada" },
  { id: "afericao", label: "📏 Aferição" },
];

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const horaSP = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const fmtData = (d: string) => d.split("-").reverse().join("/");
const brl = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

interface Saldo { tanque_id: string; nome: string; saldo_inicial: number; total_entradas: number; total_saidas_tanque: number; total_terceiros: number; total_cargas_comboio: number; saldo_atual: number }

function Campo({ label, children, dica }: { label: string; children: React.ReactNode; dica?: string }) {
  return (
    <div className="space-y-1.5">
      <span className="rdo-label">{label}</span>
      {children}
      {dica && <p className="text-[11px] text-muted-foreground">{dica}</p>}
    </div>
  );
}

export default function TanqueAbastecimento() {
  const goBack = useSmartBack("/abastecimento");
  const { profile } = useUserProfile();
  const companyId = (profile as any)?.company_id || null;

  const [userId, setUserId] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const abaInicial = searchParams.get("aba");
  const abaFixa = ABAS.some((a) => a.id === abaInicial);
  const [aba, setAba] = useNavState<Aba>("TanqueAbastecimento.aba", ABAS.some((a) => a.id === abaInicial) ? (abaInicial as Aba) : "saida");
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [reload, setReload] = useState(0);

  const [saldo, setSaldo] = useState<Saldo | null>(null);
  const [temTanque, setTemTanque] = useState(true);
  const [equipamentos, setEquipamentos] = useState<any[]>([]);
  const [ogsOptions, setOgsOptions] = useState<{ value: string; label: string }[]>([]);
  const [lubrificadores, setLubrificadores] = useState<string[]>([]);
  const [encarregados, setEncarregados] = useState<string[]>([]);
  const [fornecedores, setFornecedores] = useState<string[]>([]);
  const [recentes, setRecentes] = useState<any[]>([]);

  // formulário de criação do tanque
  const [novoNome, setNovoNome] = useState("Tanque principal");
  const [novoSaldoInicial, setNovoSaldoInicial] = useState("0");

  // campos dos formulários
  const [data, setData] = useState(hojeSP());
  const [hora, setHora] = useState(horaSP());
  const [equipFrota, setEquipFrota] = useState("");
  const [placa, setPlaca] = useState("");
  const [modelo, setModelo] = useState("");
  const [empresaTerc, setEmpresaTerc] = useState("");
  const [medidor, setMedidor] = useState("");
  const [ogs, setOgs] = useState("");
  const [litros, setLitros] = useState("");
  const [lubrificador, setLubrificador] = useState("");
  const [encarregado, setEncarregado] = useState("");
  const [obs, setObs] = useState("");
  const [valorUnit, setValorUnit] = useState("");
  const [fornecedor, setFornecedor] = useState("");
  const [nfe, setNfe] = useState("");
  const [medido, setMedido] = useState("");
  const [leitura, setLeitura] = useState("");

  const [gestor, setGestor] = useState<boolean | null>(null);
  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: d }) => {
      setUserId(d.user?.id || null);
      setGestor(d.user ? await loadIsFuelGestor(supabase, d.user.id, profile as any) : false);
    });
  }, [profile]);

  const carregar = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try {
      const sb = supabase as any;
      const [tq, ogsRes, cfg, opLub, enc] = await Promise.all([
        sb.from("abastecimento_tanque_saldos").select("*").eq("company_id", companyId).order("nome").limit(1),
        sb.from("ogs_reference").select("ogs_number, client_name, location_address"),
        sb.from("abastecimento_config").select("fornecedores_diesel").eq("company_id", companyId).maybeSingle(),
        sb.from("equipment_type_operators").select("funcionario_id").eq("equipment_type", "Lubrificador").eq("company_id", companyId),
        sb.from("employees").select("name").eq("company_id", companyId).eq("is_encarregado", true).order("name"),
      ]);
      if (tq.error) throw tq.error;
      const s = (tq.data?.[0] as Saldo) || null;
      setSaldo(s ? { ...s, saldo_atual: Number(s.saldo_atual), total_entradas: Number(s.total_entradas), total_saidas_tanque: Number(s.total_saidas_tanque), total_terceiros: Number(s.total_terceiros), total_cargas_comboio: Number(s.total_cargas_comboio) } : null);
      setTemTanque(!!s);
      setOgsOptions(buildOgsOptions(ogsRes.data || []));
      setFornecedores(cfg.data?.fornecedores_diesel?.length ? cfg.data.fornecedores_diesel : ["Posto Fremix", "Shell", "Rimacris", "Petrobrás"]);
      setEncarregados((enc.data || []).map((e: any) => e.name).filter(Boolean));
      const idsLub = (opLub.data || []).map((r: any) => r.funcionario_id).filter(Boolean);
      setLubrificadores(idsLub.length ? await loadFuelOperatorNames(supabase, companyId, idsLub) : []);
      setEquipamentos(await loadFuelEquipment(supabase, companyId));
    } catch (e: any) {
      console.error("[Tanque]", e);
      toast.error(`Erro ao carregar: ${e?.message || "tente novamente"}`);
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void carregar(); }, [carregar, reload]);

  // Últimos lançamentos da aba atual
  useEffect(() => {
    if (!companyId || !saldo) { setRecentes([]); return; }
    const sb = supabase as any;
    const q = aba === "entrada"
      ? sb.from("abastecimento_tanque_entradas").select("*").eq("tanque_id", saldo.tanque_id).order("data", { ascending: false }).order("created_at", { ascending: false }).limit(15)
      : aba === "afericao"
        ? sb.from("abastecimento_tanque_afericoes").select("*").eq("tanque_id", saldo.tanque_id).order("data", { ascending: false }).order("created_at", { ascending: false }).limit(15)
        : sb.from("abastecimentos").select("*").eq("company_id", companyId).eq("fonte", aba === "saida" ? "tanque" : "terceiros").order("data", { ascending: false }).order("created_at", { ascending: false }).limit(15);
    q.then(({ data: rows }: any) => setRecentes(rows || []));
  }, [aba, saldo, companyId, reload]);

  const equipSel = useMemo(() => equipamentos.find((e) => e.frota === equipFrota), [equipamentos, equipFrota]);
  const medidorLabel = aba === "terceiros" ? "Odômetro (km)" : equipFrota ? (isVehicleFleet(equipFrota) ? "Odômetro (km)" : "Horímetro (h)") : "Horímetro / Odômetro";
  const total = totalNota(parseLitros(litros), parseLitros(valorUnit));

  const limpar = () => { setEquipFrota(""); setPlaca(""); setModelo(""); setEmpresaTerc(""); setMedidor(""); setOgs(""); setLitros(""); setLubrificador(""); setEncarregado(""); setObs(""); setValorUnit(""); setFornecedor(""); setNfe(""); setMedido(""); setLeitura(""); setData(hojeSP()); setHora(horaSP()); };

  async function criarTanque() {
    if (!companyId || !userId) return;
    const si = parseLitros(novoSaldoInicial);
    if (!novoNome.trim() || si == null || Number.isNaN(si)) { toast.error("Informe o nome e o saldo inicial (use 0 se estiver vazio)."); return; }
    setSalvando(true);
    const { error } = await (supabase as any).from("abastecimento_tanques").insert({ company_id: companyId, nome: novoNome.trim(), saldo_inicial: si, data_saldo_inicial: hojeSP(), created_by: userId });
    setSalvando(false);
    if (error) { toast.error(`Não foi possível criar o tanque: ${error.message}`); return; }
    toast.success("Tanque criado.");
    setReload((n) => n + 1);
  }

  const bloqueadoEntrada = aba === "entrada" && gestor !== true;

  async function salvar() {
    if (aba === "entrada" && gestor !== true) { toast.error("Somente gestor ou administrador registra entrada de combustível."); return; }
    if (!companyId || !userId || !saldo) return;
    const l = parseLitros(litros);
    if (!data) { toast.error("Informe a data."); return; }
    if (aba !== "afericao" && (l == null || Number.isNaN(l) || l <= 0)) { toast.error("Informe a quantidade em litros (use vírgula para decimais)."); return; }
    setSalvando(true);
    try {
      const sb = supabase as any;
      const base = { companyId, userId, tanqueId: saldo.tanque_id, data, hora, litros: l || 0, medidor: parseLitros(medidor), ogs, lubrificador, encarregado, observacao: obs };
      if (aba === "saida") {
        if (!equipSel || !ogs || !encarregado) { toast.error("Preencha Equipamento, OGS e Encarregado."); return; }
        if (l! > saldo.saldo_atual && !window.confirm(`A saída (${fmtNum(l!)} L) é maior que o saldo do tanque (${fmtNum(saldo.saldo_atual)} L). Lançar mesmo assim?`)) return;
        const { error } = await sb.from("abastecimentos").insert(buildSaidaTanqueRow(base, equipSel));
        if (error) throw error;
      } else if (aba === "terceiros") {
        if (!placa.trim() || !empresaTerc.trim() || !ogs || !encarregado) { toast.error("Preencha Empresa, Placa, OGS e Encarregado."); return; }
        if (l! > saldo.saldo_atual && !window.confirm(`A saída (${fmtNum(l!)} L) é maior que o saldo do tanque (${fmtNum(saldo.saldo_atual)} L). Lançar mesmo assim?`)) return;
        const { error } = await sb.from("abastecimentos").insert(buildSaidaTerceirosRow(base, { placa, modelo, empresa: empresaTerc }));
        if (error) throw error;
      } else if (aba === "entrada") {
        const vu = parseLitros(valorUnit);
        if (vu != null && Number.isNaN(vu)) { toast.error("Valor unitário inválido."); return; }
        const { error } = await sb.from("abastecimento_tanque_entradas").insert({
          company_id: companyId, tanque_id: saldo.tanque_id, data, hora: hora || null, litros: l, valor_unitario: vu,
          fornecedor: fornecedor || null, nfe: nfe.trim() || null, observacao: obs || null, created_by: userId,
        });
        if (error) throw error;
      } else {
        const m = parseLitros(medido);
        const lb = parseLitros(leitura);
        if (lb == null || Number.isNaN(lb) || lb <= 0) { toast.error("Informe quanto a bomba marcou (litros)."); return; }
        if (m == null || Number.isNaN(m) || m <= 0) { toast.error("Informe a quantidade real medida no balde (litros)."); return; }
        const { error } = await sb.from("abastecimento_tanque_afericoes").insert({
          company_id: companyId, tanque_id: saldo.tanque_id, data, hora: hora || null, litros_medido: m, leitura_bomba: lb, litros_balde: m, observacao: obs || null, created_by: userId,
        });
        if (error) throw error;
      }
      toast.success("Lançamento registrado.");
      limpar();
      setReload((n) => n + 1);
    } catch (e: any) {
      console.error("[Tanque] salvar", e);
      toast.error(`Não foi possível salvar: ${e?.message || "verifique os campos"}`);
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(row: any) {
    if (!window.confirm("Excluir este lançamento? O saldo do tanque será recalculado.")) return;
    const tabela = aba === "entrada" ? "abastecimento_tanque_entradas" : aba === "afericao" ? "abastecimento_tanque_afericoes" : "abastecimentos";
    const { error } = await (supabase as any).from(tabela).delete().eq("id", row.id);
    if (error) { toast.error(`Não foi possível excluir: ${error.message}`); return; }
    toast.success("Lançamento excluído.");
    setReload((n) => n + 1);
  }

  const negativo = !!saldo && saldo.saldo_atual < 0;

  return (
    <div className="min-h-screen bg-page">
      <header className="flex items-center gap-3 px-4 py-3 bg-header-gradient shadow-lg">
        <button onClick={goBack} aria-label="Voltar" className="text-primary-foreground hover:bg-white/15 p-2 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <p className="font-display font-extrabold text-sm text-primary-foreground">WF Abastecimento — Tanque</p>
          <p className="text-[11px] text-primary-foreground/80">Saídas, entradas com NF e aferição</p>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        {loading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>}

        {!loading && !temTanque && (
          <div className="bg-card border rounded-2xl p-4 space-y-3">
            <p className="text-sm font-bold">Criar o tanque</p>
            <p className="text-xs text-muted-foreground">Ainda não há tanque cadastrado. Informe o nome e o saldo atual em litros (use 0 se estiver vazio). Esse saldo é o ponto de partida; depois ele é calculado pelas entradas e saídas.</p>
            <div className="grid grid-cols-2 gap-2">
              <Campo label="Nome do tanque"><Input value={novoNome} onChange={(e) => setNovoNome(e.target.value)} className="h-11 rounded-xl" /></Campo>
              <Campo label="Saldo inicial (L)"><Input inputMode="decimal" value={novoSaldoInicial} onChange={(e) => setNovoSaldoInicial(e.target.value)} className="h-11 rounded-xl" /></Campo>
            </div>
            <Button onClick={criarTanque} disabled={salvando} className="w-full h-11">{salvando ? "Criando…" : "Criar tanque"}</Button>
          </div>
        )}

        {saldo && (
          <>
            <div className="bg-card border rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <Fuel className="w-4 h-4 text-primary" />
                <span className="text-sm font-display font-extrabold uppercase tracking-wide">{saldo.nome}</span>
                <span className={`ml-auto text-lg font-bold ${negativo ? "text-red-600" : "text-green-700"}`}>{fmtNum(saldo.saldo_atual, 2)} L</span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Inicial {fmtNum(saldo.saldo_inicial)} + entradas {fmtNum(saldo.total_entradas)} − saídas tanque {fmtNum(saldo.total_saidas_tanque)} − terceiros {fmtNum(saldo.total_terceiros)} − cargas do comboio {fmtNum(saldo.total_cargas_comboio)} (litros)
              </p>
              {negativo && <p className="text-xs text-red-600 font-semibold mt-1">Saldo negativo: falta lançar entrada ou há saída em excesso. Confira as entradas e faça uma aferição.</p>}
            </div>

            {abaFixa ? (
              <p className="text-sm font-display font-extrabold uppercase tracking-wide px-1">{ABAS.find((x) => x.id === aba)?.label}</p>
            ) : (
            <div className="grid grid-cols-4 gap-2">
              {ABAS.map((a) => (
                <button key={a.id} onClick={() => { setAba(a.id); limpar(); }}
                  className={`min-h-11 rounded-xl border px-1 text-[11px] font-display font-bold ${aba === a.id ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>{a.label}</button>
              ))}
            </div>
            )}

            {bloqueadoEntrada && (
              <div className="bg-card border rounded-2xl p-4 text-sm text-muted-foreground">
                A entrada de combustível do fornecedor só pode ser registrada pelo gestor ou administrador do Abastecimento.
              </div>
            )}

            <div className={`bg-card border rounded-2xl p-4 space-y-3 ${bloqueadoEntrada ? "hidden" : ""}`}>
              <div className="grid grid-cols-2 gap-2">
                <Campo label="Data *"><Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="h-11 rounded-xl" /></Campo>
                <Campo label="Hora"><Input type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-11 rounded-xl" /></Campo>
              </div>

              {aba === "saida" && (
                <Campo label="Equipamento *" dica="O abastecimento aparece automaticamente no Diário deste equipamento, no mesmo dia.">
                  <Select value={equipFrota} onValueChange={setEquipFrota}>
                    <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione…" /></SelectTrigger>
                    <SelectContent>{equipamentos.map((e) => <SelectItem key={e.id} value={e.frota}>{e.frota}{e.nome ? ` — ${e.nome}` : ""}</SelectItem>)}</SelectContent>
                  </Select>
                </Campo>
              )}

              {aba === "terceiros" && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2"><Campo label="Empresa do equipamento *"><Input value={empresaTerc} onChange={(e) => setEmpresaTerc(e.target.value)} placeholder="Ex.: Locadora XYZ" className="h-11 rounded-xl" /></Campo></div>
                  <Campo label="Placa *"><Input value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} className="h-11 rounded-xl" /></Campo>
                  <Campo label="Modelo do equipamento"><Input value={modelo} onChange={(e) => setModelo(e.target.value)} className="h-11 rounded-xl" /></Campo>
                </div>
              )}

              {(aba === "saida" || aba === "terceiros") && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <Campo label={medidorLabel}><Input inputMode="decimal" value={medidor} onChange={(e) => setMedidor(e.target.value)} className="h-11 rounded-xl" /></Campo>
                    <Campo label="Quantidade (L) *" dica="Use vírgula para decimais."><Input inputMode="decimal" value={litros} onChange={(e) => setLitros(e.target.value)} placeholder="Ex.: 150,5" className="h-11 rounded-xl" /></Campo>
                  </div>
                  <Campo label="OGS *">
                    <Select value={ogs} onValueChange={setOgs}>
                      <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione…" /></SelectTrigger>
                      <SelectContent>{ogsOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                    </Select>
                  </Campo>
                  <div className="grid grid-cols-2 gap-2">
                    <Campo label="Lubrificador">
                      <Select value={lubrificador || "nenhum"} onValueChange={(v) => setLubrificador(v === "nenhum" ? "" : v)}>
                        <SelectTrigger className="h-11 rounded-xl"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="nenhum">Sem lubrificação</SelectItem>{lubrificadores.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
                      </Select>
                    </Campo>
                    <Campo label="Encarregado *">
                      <Select value={encarregado} onValueChange={setEncarregado}>
                        <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione…" /></SelectTrigger>
                        <SelectContent>{encarregados.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
                      </Select>
                    </Campo>
                  </div>
                </>
              )}

              {aba === "entrada" && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <Campo label="Quantidade (L) *" dica="Use vírgula para decimais."><Input inputMode="decimal" value={litros} onChange={(e) => setLitros(e.target.value)} placeholder="Ex.: 1500,5" className="h-11 rounded-xl" /></Campo>
                    <Campo label="Valor unitário (R$/L)" dica="Pode ficar vazio; a entrada vai para Valores pendentes."><Input inputMode="decimal" value={valorUnit} onChange={(e) => setValorUnit(e.target.value)} placeholder="Ex.: 5,89" className="h-11 rounded-xl" /></Campo>
                  </div>
                  <Campo label="Total da nota (R$)"><Input readOnly value={total == null ? "" : brl(total)} className="h-11 rounded-xl bg-muted" /></Campo>
                  <div className="grid grid-cols-2 gap-2">
                    <Campo label="Fornecedor / empresa">
                      <Select value={fornecedor} onValueChange={setFornecedor}>
                        <SelectTrigger className="h-11 rounded-xl"><SelectValue placeholder="Selecione…" /></SelectTrigger>
                        <SelectContent>{fornecedores.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent>
                      </Select>
                    </Campo>
                    <Campo label="NFe (letras e/ou números)"><Input value={nfe} onChange={(e) => setNfe(e.target.value)} className="h-11 rounded-xl" /></Campo>
                  </div>
                </>
              )}

              {aba === "afericao" && (
                <>
                  <p className="text-[11px] rounded-lg bg-blue-50 text-blue-800 px-3 py-2">O diesel do balde volta ao tanque: a aferição só confere a bomba e <b>não altera o saldo</b>.</p>
                  <Campo label="Bomba marcou (L) *"><Input inputMode="decimal" value={leitura} onChange={(e) => setLeitura(e.target.value)} placeholder="Ex.: 20,5" className="h-11 rounded-xl" /></Campo>
                  <Campo label="Balde medidor — quantidade real (L) *" dica="Use vírgula para decimais.">
                    <Input inputMode="decimal" value={medido} onChange={(e) => setMedido(e.target.value)} placeholder="Ex.: 20,2" className="h-11 rounded-xl" />
                  </Campo>
                  <Campo label="Diferença (bomba − balde)">
                    {(() => { const e = erroBomba(parseLitros(leitura), parseLitros(medido)); return <Input readOnly className={`h-11 rounded-xl ${e ? (e.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700 font-semibold") : "bg-muted"}`} value={e ? `${fmtNum(e.dif, 2)} L (${fmtNum(e.pct, 2)}%) — ${e.ok ? "dentro da tolerância" : `FORA da tolerância de ${TOLERANCIA_AFERICAO_PCT}%`}` : ""} />; })()}
                  </Campo>
                </>
              )}

              <Campo label="Observação"><Input value={obs} onChange={(e) => setObs(e.target.value)} className="h-11 rounded-xl" /></Campo>
              <Button onClick={salvar} disabled={salvando} className="w-full h-11">{salvando ? "Salvando…" : aba === "entrada" ? "Registrar entrada" : aba === "afericao" ? "Registrar aferição" : "Registrar saída"}</Button>
            </div>

            <div className="bg-card border rounded-2xl p-4 space-y-2">
              <p className="text-xs font-bold uppercase text-muted-foreground">Últimos lançamentos</p>
              {recentes.length === 0 && <p className="text-xs text-muted-foreground">Nenhum lançamento ainda.</p>}
              {recentes.map((r) => (
                <div key={r.id} className="flex items-center gap-2 border rounded-xl px-3 py-2 text-xs">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold">{fmtData(r.data)}{r.hora ? ` · ${r.hora}` : ""} — {aba === "afericao" ? (r.leitura_bomba != null ? `bomba ${fmtNum(Number(r.leitura_bomba), 2)} L · balde ${fmtNum(Number(r.litros_balde), 2)} L (dif. ${fmtNum(Number(r.diferenca), 2)} L)` : "formato antigo — não vale como aferição") : `${fmtNum(Number(r.litros), 2)} L`}</p>
                    <p className="text-muted-foreground truncate">
                      {aba === "saida" && `${r.equipment_fleet} · OGS ${String(r.ogs || "—").split("|")[0].trim()} · ${r.autorizado_por || "—"}`}
                      {aba === "terceiros" && `${r.terceiro_empresa ? r.terceiro_empresa + " · " : ""}${r.terceiro_placa || r.equipment_fleet} · ${r.terceiro_modelo || "—"} · OGS ${String(r.ogs || "—").split("|")[0].trim()}`}
                      {aba === "entrada" && `${r.fornecedor || "—"} · NFe ${r.nfe || "—"} · ${r.valor_unitario == null ? "sem valor unitário" : `${brl(Number(r.valor_unitario))}/L · total ${brl(Number(r.valor_total))}`}`}
                      {aba === "afericao" && (r.leitura_bomba != null ? (erroBomba(r.leitura_bomba, r.litros_balde)?.ok ? "dentro da tolerância" : "FORA da tolerância") : "comparava com o saldo; ignorar")}
                    </p>
                  </div>
                  {r.created_by === userId && (
                    <button onClick={() => excluir(r)} aria-label="Excluir lançamento" className="p-2 rounded-lg hover:bg-red-50 text-red-500"><Trash2 className="w-4 h-4" /></button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
