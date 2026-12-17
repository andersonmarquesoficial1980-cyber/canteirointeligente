import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ConferenciaPontoDashboard, carregarContextoPerfil, useContextoPerfil, type ClienteDashboardPonto } from "./ConferenciaPontoDashboard";
import { HistoricoPontoExcelProcessamento, useHistoricoPontoExcel } from "@/components/gestaoPessoas/HistoricoPontoExcel";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

// Dados fictícios.
const d = (mat: string, data: string, o: Record<string, unknown> = {}) => ({
  id: `${mat}-${data}`, matricula_key: mat, matricula: mat, data, nome: `PESSOA ${mat}`, cargo: "AJUDANTE",
  batidas: ["07:00", "11:00", "12:00", "17:00", null, null, null, null],
  he70_min: 0, he100_min: 0, noturno_min: 0, normais_min: 480, debito_min: 0, vigente: true, ...o,
});
const DIAS = [
  d("1", "2026-12-07", { he70_min: 120 }),
  d("2", "2026-12-07", { he70_min: 60 }),
  d("3", "2026-12-08", { he70_min: 180 }),
  d("3", "2026-12-09"),
  d("4", "2026-12-08", { he100_min: 60 }),
  d("5", "2026-12-10", { batidas: ["22:00", "02:00", "03:00", "06:00", null, null, null, null], noturno_min: 360 }),
  d("6", "2026-12-11", { batidas: ["07:00", "12:00", "13:00", null, null, null, null, null], he70_min: 30 }),
];
const BASE: Record<string, unknown[]> = {
  ponto_dia_versoes: DIAS,
  ponto_dia_conflitos: [],
  employees: [],
  rdo_diarios: [
    { id: "r1", data: "2026-12-07", equipe: "Equipe Norte" }, { id: "r2", data: "2026-12-07", equipe: "Equipe Sul" },
    { id: "r3", data: "2026-12-09", equipe: "Equipe Sul" }, { id: "r4", data: "2026-12-08", equipe: "Equipe Norte" },
    { id: "r5", data: "2026-12-08", equipe: "Equipe Sul" }, { id: "r6", data: "2026-12-10", equipe: "Equipe Norte" },
    { id: "r7", data: "2026-12-11", equipe: "Equipe Sul" },
  ],
  rdo_efetivo: [
    { rdo_id: "r1", employee_id: null, matricula: "1" }, { rdo_id: "r2", employee_id: null, matricula: "2" },
    { rdo_id: "r3", employee_id: null, matricula: "3" }, { rdo_id: "r4", employee_id: null, matricula: "4" },
    { rdo_id: "r5", employee_id: null, matricula: "4" }, { rdo_id: "r6", employee_id: null, matricula: "5" },
    { rdo_id: "r7", employee_id: null, matricula: "6" },
  ],
  ponto_excel_importacoes: [{ created_at: "2026-12-15T10:30:00", arquivo_nome: "semana-ficticia.xlsx", data_min: "2026-12-07", data_max: "2026-12-11" }],
  ponto_he_import_jobs: [],
};

/** Linhas como a função fn_ponto_dashboard_dias devolveria (sem ids, com o indicador de conflito). */
const LINHAS_RPC = DIAS.map(({ id: _id, vigente: _v, ...r }) => ({ ...r, conflito_pendente: false }));
type RespostaRpc = { data: unknown[] | null; error: { message?: string; code?: string } | null };

function fakeSb(tabelas: Record<string, unknown[]> = BASE, erroEm?: string, rpcResp?: (fn: string) => RespostaRpc) {
  const consultadas: string[] = [];
  const rpc = vi.fn((fn: string, _args: Record<string, unknown>) => {
    if (!rpcResp || !fn.startsWith("fn_ponto_dashboard_")) throw new Error("escrita proibida no dashboard");
    return { range: async (de: number) => (de === 0 ? rpcResp(fn) : { data: [], error: null }) };
  });
  const sb = {
    rpc,
    from(t: string) {
      consultadas.push(t);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "lte", "order", "in"]) q[m] = () => q;
      for (const m of ["insert", "update", "upsert", "delete"]) q[m] = () => { throw new Error("escrita proibida no dashboard"); };
      q.range = async () => (t === erroEm ? { data: null, error: { message: "falha simulada" } } : { data: tabelas[t] ?? [], error: null });
      return q;
    },
  };
  return { sb: sb as unknown as ClienteDashboardPonto, consultadas, rpc };
}

const HOJE = new Date(2026, 11, 17);
const RH = { role: null, perfil: "RH" };

function montar(props: Partial<Parameters<typeof ConferenciaPontoDashboard>[0]> & { sb: ClienteDashboardPonto }, url = "/dashboards/conferencia-ponto?inicio=2026-12-07&fim=2026-12-13") {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={[url]}>
      <ConferenciaPontoDashboard companyId="empresa-ficticia" acesso={RH} hoje={HOJE} historicoHabilitado fonte="tabelas" pdfRpcHabilitado={false} pdfVisivel {...props} />
    </MemoryRouter>,
  );
}

describe("Dashboard Conferência de Ponto", () => {
  it("destaca período, escopo, atualização, totais, liderança em aberto e separa pendências de avisos", async () => {
    const { sb, rpc } = fakeSb();
    montar({ sb });
    expect(screen.getByTestId("periodo-efetivo")).toHaveTextContent("07/12/2026 a 13/12/2026 (7 dias · semana anterior)");
    expect(screen.getByText(/A equipe de cada pessoa-dia vem do RDO daquele dia/)).toBeInTheDocument();

    expect(await screen.findByTestId("lideranca")).toHaveTextContent(/Liderança em aberto: Equipe Norte/);
    expect(screen.getByTestId("lideranca")).toHaveTextContent(/4:00 de HE fora do ranking.*0:30 sobre Equipe Sul/);
    expect(screen.getByTestId("kpi-he-total")).toHaveTextContent("7:30");
    expect(screen.getByTestId("kpi-he-ranking")).toHaveTextContent("3:30");
    expect(screen.getByTestId("kpi-he-pendente")).toHaveTextContent("4:00");

    expect(screen.getByTestId("cobertura")).toHaveTextContent("5 de 7");
    expect(screen.getByText(/Sem dados \(não é zero\): 12\/12, 13\/12/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Datas do arquivo: 07\/12\/2026 a 11\/12\/2026/)).toBeInTheDocument());
    expect(screen.getByText("Nenhum job de PDF nesta competência")).toBeInTheDocument();

    const pend = screen.getByTestId("pendencias");
    expect(within(pend).getByText("Sem RDO com esta matrícula na data")).toBeInTheDocument();
    expect(within(pend).getByText("RDOs de equipes diferentes na mesma data")).toBeInTheDocument();
    expect(within(pend).queryByText(/ímpar/)).not.toBeInTheDocument();
    const avisos = screen.getByTestId("avisos");
    expect(within(avisos).getByText(/Número ímpar de batidas/)).toBeInTheDocument();
    expect(within(avisos).getByText(/Jornada atravessa a meia-noite/)).toBeInTheDocument();
    expect(within(avisos).getByText(/usa a data da linha do ponto/)).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("detalhes por pessoa e dia: evidência sem escolher equipe nem usar outro dia", async () => {
    const { sb } = fakeSb();
    montar({ sb });
    await screen.findByTestId("lideranca");
    fireEvent.change(screen.getByLabelText("Mostrar"), { target: { value: "pendentes" } });
    expect(screen.getByText("2 de 7 pessoa-dia")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ver detalhes de PESSOA 4 em 08/12/2026" }));
    expect(screen.getByText(/Equipes nos RDOs da data: Equipe Norte, Equipe Sul\. Nenhuma foi escolhida\./)).toBeInTheDocument();

    const botao3 = screen.getByRole("button", { name: "Ver detalhes de PESSOA 3 em 08/12/2026" });
    fireEvent.click(botao3);
    const linha3 = document.getElementById(botao3.getAttribute("aria-controls")!)!;
    expect(within(linha3).getByText(/não se usa a equipe de outro dia/)).toBeInTheDocument();
    expect(within(linha3).getByText("Nenhuma informada")).toBeInTheDocument();
    expect(screen.getAllByText("Não definida").length).toBe(2);

    fireEvent.change(screen.getByLabelText("Mostrar"), { target: { value: "todas" } });
    fireEvent.change(screen.getByPlaceholderText("Nome, matrícula, equipe ou data"), { target: { value: "pessoa 5" } });
    expect(screen.getByLabelText("atravessa a meia-noite")).toBeInTheDocument();
  });

  it("sem acesso de RH: não consulta o ponto e não mostra zeros", () => {
    const { sb, consultadas } = fakeSb();
    montar({ sb, acesso: { role: "user", perfil: "Apontador" } });
    expect(screen.getByText("Sem acesso aos dados de ponto")).toBeInTheDocument();
    expect(screen.getByText(/concessão individual deste dashboard ainda não está ativa/)).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-he-total")).not.toBeInTheDocument();
    expect(consultadas).toEqual([]);
  });

  it("período sem importação: ausência de dados, não HE zero", async () => {
    const { sb } = fakeSb({ ...BASE, ponto_dia_versoes: [], ponto_excel_importacoes: [] });
    montar({ sb });
    expect(await screen.findByText("Nenhum dia de ponto importado neste período")).toBeInTheDocument();
    expect(screen.getByTestId("cobertura")).toHaveTextContent("0 de 7");
    expect(screen.queryByTestId("kpi-he-total")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Nenhuma importação cobre estas datas")).toBeInTheDocument());
  });

  it("falha de leitura: mensagem de erro sem números", async () => {
    const { sb } = fakeSb(BASE, "ponto_dia_versoes");
    montar({ sb });
    expect(await screen.findByText("Não foi possível carregar os dados")).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-he-total")).not.toBeInTheDocument();
  });

  it("informação de job indisponível é diferente de 'nenhum job'", async () => {
    const { sb } = fakeSb(BASE, "ponto_he_import_jobs");
    montar({ sb });
    await screen.findByTestId("lideranca");
    await waitFor(() => expect(screen.getByText("Informação não disponível")).toBeInTheDocument());
  });

  it("período rápido muda o período efetivo exibido", async () => {
    const { sb } = fakeSb();
    montar({ sb });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Mês atual" })); });
    expect(screen.getByTestId("periodo-efetivo")).toHaveTextContent("01/12/2026 a 31/12/2026 (31 dias · mês atual)");
    expect(screen.getByRole("button", { name: "Mês atual" })).toHaveAttribute("aria-pressed", "true");
  });

  it("período padrão sem parâmetros na URL: semana anterior completa", async () => {
    const { sb } = fakeSb();
    montar({ sb }, "/dashboards/conferencia-ponto");
    await screen.findByTestId("lideranca");
    expect(screen.getByTestId("periodo-efetivo")).toHaveTextContent("07/12/2026 a 13/12/2026");
  });
});

describe("Conferência de Ponto: área de processamento do histórico", () => {
  function Tela({ sb }: { sb: ClienteDashboardPonto }) {
    const c = sb as unknown as Parameters<typeof useHistoricoPontoExcel>[0]["sb"];
    const h = useHistoricoPontoExcel({ sb: c, companyId: "c", inicio: "2026-12-07", fim: "2026-12-13", habilitado: true });
    return <HistoricoPontoExcelProcessamento estado={h.estado} conflitos={h.conflitos} inicio="2026-12-07" fim="2026-12-13" podeGravar sb={c} onAlterado={h.recarregar} />;
  }

  it("mostra contagem, decisões de conflito e link para a análise, sem ranking", async () => {
    const nova = { ...DIAS[1], id: "v9", vigente: false, he70_min: 180 };
    const tabelas = { ...BASE, ponto_dia_conflitos: [{ id: "c1", matricula_key: "2", data: "2026-12-07", versao_nova_id: "v9", status: "pendente" }] };
    const base = fakeSb(tabelas).sb as unknown as { from(t: string): Record<string, unknown> };
    const sb = {
      rpc: vi.fn(),
      from(t: string) {
        const q = base.from(t);
        if (t === "ponto_dia_versoes") {
          let ids: string[] | null = null;
          q.in = (_c: string, v: string[]) => { ids = v; return q; };
          q.range = async () => ({ data: ids ? [nova] : DIAS, error: null });
        }
        return q;
      },
    } as unknown as ClienteDashboardPonto;
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Tela sb={sb} /></MemoryRouter>);
    expect(await screen.findByText(/7 pessoa-dia importada\(s\) entre 07\/12\/2026 e 13\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver análise no dashboard/ })).toHaveAttribute("href", "/dashboards/conferencia-ponto?inicio=2026-12-07&fim=2026-12-13");
    expect(screen.getByTestId("conflitos-ponto")).toHaveTextContent("Dias reenviados com valores diferentes (1)");
    expect(screen.getByRole("button", { name: "Usar nova" })).toBeInTheDocument();
    expect(screen.queryByText(/Maior total no período|lidera com/)).not.toBeInTheDocument();
  });
});

describe("Dashboard Conferência de Ponto: empate", () => {
  it("empate sem HE pendente não aponta líder", async () => {
    const dias = [d("1", "2026-12-07", { he70_min: 60 }), d("2", "2026-12-07", { he70_min: 60 })];
    const { sb } = fakeSb({ ...BASE, ponto_dia_versoes: dias });
    montar({ sb });
    expect(await screen.findByTestId("lideranca")).toHaveTextContent("Sem liderança definida: empate ou HE zero no 1º lugar");
    expect(screen.getByTestId("lideranca")).toHaveTextContent("Equipe Norte e Equipe Sul têm o mesmo total (1:00)");
    expect(screen.getByTestId("lideranca")).not.toHaveTextContent("está na frente");
  });
});

describe("Dashboard Conferência de Ponto: leitura pelo servidor (concessão individual)", () => {
  const TABELAS_PONTO = ["ponto_dia_versoes", "ponto_dia_conflitos", "ponto_excel_importacoes"];
  const APONTADOR = { role: "user", perfil: "Apontador" };

  it("permitido pelo servidor: perfil sem RH vê todos os números, sem ler as tabelas de ponto diretamente", async () => {
    const { sb, consultadas, rpc } = fakeSb(BASE, undefined, (fn) => fn === "fn_ponto_dashboard_dias"
      ? { data: LINHAS_RPC, error: null }
      : { data: [{ created_at: "2026-12-15T10:30:00", arquivo_nome: "semana-ficticia.xlsx", data_min: "2026-12-07", data_max: "2026-12-11" }], error: null });
    montar({ sb, acesso: APONTADOR, fonte: "rpc" });
    expect(await screen.findByTestId("lideranca")).toHaveTextContent(/Liderança em aberto: Equipe Norte/);
    expect(screen.getByTestId("kpi-he-total")).toHaveTextContent("7:30");
    expect(screen.getByTestId("kpi-he-pendente")).toHaveTextContent("4:00");
    await waitFor(() => expect(screen.getByText(/Datas do arquivo: 07\/12\/2026 a 11\/12\/2026/)).toBeInTheDocument());
    expect(consultadas.filter((t) => TABELAS_PONTO.includes(t))).toEqual([]);
    expect(rpc.mock.calls.map((c) => c[0]).sort()).toEqual(["fn_ponto_dashboard_dias", "fn_ponto_dashboard_importacao"]);
    expect(rpc).toHaveBeenCalledWith("fn_ponto_dashboard_dias", { p_company_id: "empresa-ficticia", p_inicio: "2026-12-07", p_fim: "2026-12-13" });
    // PDF: sem a função do servidor (proposta), a concessão individual não lê as tabelas do PDF.
    expect(screen.getByTestId("pdf-competencia")).toHaveTextContent(/só para os perfis que já leem o ponto/);
    expect(consultadas.filter((t) => ["ponto_he_resumo_mensal", "ponto_he_import_colaboradores", "ponto_he_import_batidas"].includes(t))).toEqual([]);
  });

  it("concessão sem RH lê Excel e PDF pelas RPCs sem abrir ajuste nem consultar tabelas de ponto", async () => {
    const { sb, rpc, consultadas } = fakeSb(BASE, undefined, (fn) => {
      if (fn === "fn_ponto_dashboard_dias") return { data: LINHAS_RPC, error: null };
      if (fn === "fn_ponto_dashboard_pdf_resumos") return { data: [{
        id: "res-teste", colaborador_nome: "TESTE", matricula_cadastro: "1",
        total_horas_extras_horas: 3, he_70_horas: 3,
      }], error: null };
      if (fn === "fn_ponto_dashboard_pdf_dias") return { data: [{
        resumo_id: "res-teste", data: "2026-12-07", matricula_pdf: "1", he_70_horas: 3, batidas: [],
      }], error: null };
      return { data: [], error: null };
    });
    montar({ sb, acesso: APONTADOR, fonte: "rpc", pdfRpcHabilitado: true });
    expect(await screen.findByTestId("pdf-he-total")).toHaveTextContent("3:00");
    expect(screen.getByTestId("kpi-he-total")).toHaveTextContent("7:30");
    for (const nome of ["fn_ponto_dashboard_pdf_resumos", "fn_ponto_dashboard_pdf_dias"]) {
      expect(rpc).toHaveBeenCalledWith(nome, { p_company_id: "empresa-ficticia", p_competencia: "2026-12-01" });
    }
    expect(consultadas.filter((t) => t.startsWith("ponto_"))).toEqual([]);
    expect(screen.queryByRole("link", { name: /Abrir ajuste|Abrir Conferência/ })).toBeNull();
  });

  it.each(["42501", "PGRST202"])("PDF recusado ou indisponível (%s) nunca usa tabelas de ponto como alternativa", async (code) => {
    const { sb, consultadas } = fakeSb(BASE, undefined, (fn) => fn.startsWith("fn_ponto_dashboard_pdf_")
      ? { data: null, error: { code, message: "erro simulado" } }
      : { data: fn === "fn_ponto_dashboard_dias" ? LINHAS_RPC : [], error: null });
    montar({ sb, acesso: RH, fonte: "rpc", pdfRpcHabilitado: true });
    await screen.findByText(code === "42501" ? "O servidor não liberou o PDF para este usuário" : "Não foi possível carregar o PDF");
    expect(screen.queryByTestId("pdf-he-total")).toBeNull();
    expect(consultadas.filter((t) => t.startsWith("ponto_"))).toEqual([]);
  });

  it("conflito pendente informado pelo servidor fica fora do ranking", async () => {
    const linhas = LINHAS_RPC.map((l) => (l.matricula_key === "1" ? { ...l, conflito_pendente: true } : l));
    const { sb } = fakeSb(BASE, undefined, (fn) => ({ data: fn === "fn_ponto_dashboard_dias" ? linhas : [], error: null }));
    montar({ sb, acesso: APONTADOR, fonte: "rpc" });
    await screen.findByTestId("kpi-he-total");
    expect(screen.getByTestId("kpi-he-ranking")).toHaveTextContent("1:30");
    expect(within(screen.getByTestId("pendencias")).getByText("Dia reenviado com valores diferentes (conflito pendente)")).toBeInTheDocument();
  });

  it("negado pelo servidor (42501): nenhuma linha, nenhum número, mesmo com perfil de RH no front", async () => {
    const { sb } = fakeSb(BASE, undefined, () => ({ data: null, error: { code: "42501", message: "sem acesso" } }));
    const carregarPdf = vi.fn();
    montar({ sb, acesso: RH, fonte: "rpc", carregarPdf, acessoRh: true });
    expect(await screen.findByText("Sem acesso aos dados de ponto")).toBeInTheDocument();
    expect(carregarPdf).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: /Abrir Conferência/ })).toBeNull();
    expect(screen.getByText(/O servidor não liberou os dados de ponto/)).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-he-total")).not.toBeInTheDocument();
    expect(screen.queryByTestId("lideranca")).not.toBeInTheDocument();
  });

  it("outra falha do servidor vira erro, não acesso negado nem zero", async () => {
    const { sb } = fakeSb(BASE, undefined, () => ({ data: null, error: { code: "22023", message: "período inválido (máximo 366 dias)" } }));
    montar({ sb, acesso: APONTADOR, fonte: "rpc" });
    expect(await screen.findByText("Não foi possível carregar os dados")).toBeInTheDocument();
    expect(screen.getByText(/período inválido \(máximo 366 dias\)/)).toBeInTheDocument();
  });
});

describe("Perfil do usuário: falha de sessão ou leitura não vira 'sem empresa'", () => {
  type Resp<T> = { data: T; error: { message?: string } | null };
  function cliAuth(user: Resp<{ user: { id: string } | null }>, perfil: Resp<{ role: string | null; perfil: string | null; company_id: string | null } | null>) {
    let ouvinte: ((e: string) => void) | null = null;
    const cli = {
      user, perfil,
      auth: {
        getUser: async () => cli.user,
        onAuthStateChange: (cb: (e: string) => void) => { ouvinte = cb; return { data: { subscription: { unsubscribe: () => { ouvinte = null; } } } }; },
      },
      from: (_t: "profiles") => ({ select: (_c: string) => ({ eq: (_k: string, _v: string) => ({ maybeSingle: async () => cli.perfil }) }) }),
      emitir: (e: string) => ouvinte?.(e),
    };
    return cli;
  }
  const OK_USER = { data: { user: { id: "u-ficticio" } }, error: null };

  it("classifica cada caso sem inventar empresa", async () => {
    expect(await carregarContextoPerfil(cliAuth({ data: { user: null }, error: { message: "Auth session missing" } }, { data: null, error: null })))
      .toMatchObject({ fase: "problema", problema: { tipo: "sem_sessao" } });
    expect(await carregarContextoPerfil(cliAuth({ data: { user: null }, error: null }, { data: null, error: null })))
      .toMatchObject({ fase: "problema", problema: { tipo: "sem_sessao" } });
    expect(await carregarContextoPerfil(cliAuth(OK_USER, { data: null, error: { message: "falha de rede" } })))
      .toMatchObject({ fase: "problema", problema: { tipo: "erro_perfil", mensagem: "falha de rede" } });
    expect(await carregarContextoPerfil(cliAuth(OK_USER, { data: null, error: null })))
      .toMatchObject({ fase: "problema", problema: { tipo: "sem_perfil" } });
    expect(await carregarContextoPerfil(cliAuth(OK_USER, { data: { role: "superadmin", perfil: null, company_id: null }, error: null })))
      .toMatchObject({ fase: "problema", problema: { tipo: "superadmin_sem_empresa" }, acesso: { role: "superadmin" } });
    expect(await carregarContextoPerfil(cliAuth(OK_USER, { data: { role: "user", perfil: "RH", company_id: null }, error: null })))
      .toMatchObject({ fase: "problema", problema: { tipo: "sem_empresa" } });
    expect(await carregarContextoPerfil(cliAuth(OK_USER, { data: { role: "user", perfil: "RH", company_id: "empresa-ficticia" }, error: null })))
      .toEqual({ fase: "pronto", companyId: "empresa-ficticia", acesso: { role: "user", perfil: "RH" } });
  });

  it("recarrega quando a sessão muda (ex.: token renovado após sessão expirada)", async () => {
    const cli = cliAuth({ data: { user: null }, error: { message: "expirada" } }, { data: { role: "user", perfil: "RH", company_id: "empresa-ficticia" }, error: null });
    function Sonda() { const c = useContextoPerfil(cli); return <span data-testid="ctx">{c.fase === "problema" ? c.problema.tipo : c.fase}</span>; }
    render(<Sonda />);
    await waitFor(() => expect(screen.getByTestId("ctx")).toHaveTextContent("sem_sessao"));
    cli.user = OK_USER;
    act(() => cli.emitir("TOKEN_REFRESHED"));
    await waitFor(() => expect(screen.getByTestId("ctx")).toHaveTextContent("pronto"));
  });

  it("oculta a empresa anterior imediatamente e ignora leitura atrasada após saída", async () => {
    const cli = cliAuth(OK_USER, { data: { role: "user", perfil: "RH", company_id: "empresa-A" }, error: null });
    function Sonda() {
      const c = useContextoPerfil(cli);
      return <span>{c.fase === "pronto" ? c.companyId : c.fase}</span>;
    }
    render(<Sonda />);
    await screen.findByText("empresa-A");
    let concluir!: (v: typeof OK_USER) => void;
    cli.auth.getUser = () => new Promise((ok) => { concluir = ok; });
    act(() => cli.emitir("SIGNED_IN"));
    expect(screen.queryByText("empresa-A")).toBeNull();
    await waitFor(() => expect(concluir).toBeDefined());
    act(() => cli.emitir("SIGNED_OUT"));
    await act(async () => concluir(OK_USER));
    expect(screen.getByText("problema")).toBeInTheDocument();
  });

  it.each([
    [{ tipo: "sem_sessao" } as const, "Sessão não confirmada neste navegador"],
    [{ tipo: "erro_perfil", mensagem: "falha de rede" } as const, "Não foi possível ler o perfil do usuário"],
    [{ tipo: "sem_perfil" } as const, "Usuário sem perfil cadastrado"],
    [{ tipo: "superadmin_sem_empresa" } as const, "Superadmin sem empresa no perfil"],
    [{ tipo: "sem_empresa" } as const, "Usuário sem empresa vinculada"],
  ])("estado %o: mensagem própria, nenhuma consulta de ponto e nenhum número", (problema, titulo) => {
    const { sb, consultadas, rpc } = fakeSb(BASE, undefined, () => ({ data: LINHAS_RPC, error: null }));
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/dashboards/conferencia-ponto"]}>
        <ConferenciaPontoDashboard sb={sb} companyId={null} acesso={{ role: "superadmin", perfil: null }} hoje={HOJE} historicoHabilitado fonte="rpc" problemaPerfil={problema} />
      </MemoryRouter>,
    );
    expect(screen.getByText(titulo)).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-he-total")).not.toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
    expect(consultadas).toEqual([]);
  });
});

describe("Dashboard Conferência de Ponto: PDF da competência × RDO", () => {
  // Fictício: 1 pessoa, 6 h de HE no mês em 3 dias; RDO define Norte em 07/12 e Sul em 08/12; 09/12 sem RDO.
  const resumo = {
    id: "res-1", employee_id: "emp-1", colaborador_nome: "PESSOA FICTICIA", equipe_cadastro: "Equipe Cadastro", funcao_cadastro: "AJUDANTE",
    matricula_cadastro: "1", he_70_horas: 6, he_100_horas: 0, total_horas_extras_horas: 6, credito_horas: 6, debito_horas: 0,
    horas_normais: 24, adicional_noturno_horas: 0, inicial: null, ajustes_dia: [{ data: "2026-12-08", he_dia_antes: 2, he_dia_depois: 1 }],
  };
  const dia = (data: string, he: number) => ({ resumo_id: "res-1", matricula_pdf: "0001", data, batidas: ["07:00", "11:00", "12:00", "19:00", null, null], credito_horas: he, debito_horas: 0, horas_normais: 8, he_70_horas: he, he_100_horas: 0, adicional_noturno_horas: 0 });
  const DADOS = { resumos: [resumo], dias: [dia("2026-12-07", 3), dia("2026-12-08", 2), dia("2026-12-09", 1)] };

  it("distribui por dia na equipe do RDO, mostra o que ficou fora e ajustes, sem gravar nada", async () => {
    const { sb, rpc } = fakeSb({ ...BASE, rdo_efetivo: [...BASE.rdo_efetivo, { rdo_id: "r5", employee_id: null, matricula: "1" }] });
    const carregarPdf = vi.fn(async () => DADOS);
    montar({ sb, carregarPdf });
    const bloco = await screen.findByTestId("pdf-ranking");
    expect(carregarPdf).toHaveBeenCalledWith(sb, "empresa-ficticia", "2026-12-01", false);
    expect(within(bloco).getByText("Equipe Norte").closest("tr")).toHaveTextContent("3:00");
    expect(within(bloco).getByText("Equipe Sul").closest("tr")).toHaveTextContent("2:00");
    expect(screen.getByTestId("pdf-he-total")).toHaveTextContent("6:00");
    expect(screen.getByTestId("pdf-he-pendente-dias")).toHaveTextContent("1:00");
    expect(screen.getByTestId("pdf-lideranca")).toHaveTextContent(/em aberto/);
    expect(screen.getByTestId("pdf-pendencias")).toHaveTextContent(/1:00/);
    expect(screen.getByTestId("pdf-ajustes")).toHaveTextContent(/Equipe Sul/);
    expect(screen.getByTestId("pdf-ajustes")).toHaveTextContent(/−1:00 · 1 dia/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("competência vem da URL; alerta da regra atual leva ao ajuste da linha do resumo", async () => {
    const { sb } = fakeSb();
    const resumos = ["a", "b", "c"].map((k, i) => ({ ...resumo, id: `res-${k}`, colaborador_nome: `PESSOA ${k}`, he_70_horas: [2, 2, 20][i], total_horas_extras_horas: [2, 2, 20][i], ajustes_dia: [] }));
    const carregarPdf = vi.fn(async () => ({ resumos, dias: [] }));
    montar({ sb, carregarPdf, acessoRh: true }, "/dashboards/conferencia-ponto?inicio=2026-12-07&fim=2026-12-13&competencia=2026-11");
    await screen.findByTestId("pdf-alertas");
    expect(carregarPdf).toHaveBeenCalledWith(sb, "empresa-ficticia", "2026-11-01", false);
    expect(screen.getByTestId("pdf-pendencias")).toHaveTextContent(/Sem dias do PDF guardados/);
    fireEvent.click(screen.getByRole("button", { name: "Regra atual (equipe do cadastro)" }));
    const link = within(screen.getByTestId("pdf-alertas")).getByRole("link", { name: /Abrir ajuste/ });
    expect(link.getAttribute("href")).toBe("/rh/conferencia-ponto-pdf?competencia=2026-11&ajuste=res-c&returnTo=%2Fdashboards%2Fconferencia-ponto");
  });

  it("Atualizar busca de novo o PDF e substitui os números anteriores", async () => {
    const { sb } = fakeSb();
    const carregarPdf = vi.fn().mockResolvedValueOnce(DADOS).mockResolvedValue({ resumos: [], dias: [] });
    montar({ sb, carregarPdf });
    await screen.findByTestId("pdf-he-total");
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await screen.findByText("Nenhum PDF aplicado nesta competência");
    expect(carregarPdf).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("pdf-he-total")).toBeNull();
  });

  it("sem módulo RH não oferece atalhos de ajuste nem de processamento", async () => {
    const { sb } = fakeSb();
    const resumos = [2, 2, 20].map((he, i) => ({ ...resumo, id: String(i), total_horas_extras_horas: he }));
    montar({ sb, acessoRh: false, carregarPdf: async () => ({ resumos, dias: [] }) });
    await screen.findByTestId("pdf-alertas");
    fireEvent.click(screen.getByRole("button", { name: "Regra atual (equipe do cadastro)" }));
    expect(screen.queryByRole("link", { name: /Abrir ajuste|Abrir Conferência/ })).toBeNull();
  });

  it("sem PDF aplicado: ausência de importação, não zero; falha vira erro sem números", async () => {
    const { sb } = fakeSb();
    montar({ sb, carregarPdf: async () => ({ resumos: [], dias: [] }) });
    expect(await screen.findByText("Nenhum PDF aplicado nesta competência")).toBeInTheDocument();
  });

  it("falha na leitura do PDF: mensagem de erro, sem números", async () => {
    const { sb } = fakeSb();
    montar({ sb, carregarPdf: async () => { throw new Error("falha simulada do PDF"); } });
    expect(await screen.findByText("Não foi possível carregar o PDF")).toBeInTheDocument();
    expect(screen.queryByTestId("pdf-he-total")).toBeNull();
  });
});

describe("Publicação só Excel (bloco do PDF desligado)", () => {
  const TABELAS_PDF = ["ponto_he_resumo_mensal", "ponto_he_import_colaboradores", "ponto_he_import_batidas"];

  it("a constante de publicação deixa o PDF fora do dashboard", async () => {
    const { PONTO_DASHBOARD_PDF_VISIVEL } = await import("@/lib/pontoPdfFonte");
    expect(PONTO_DASHBOARD_PDF_VISIVEL).toBe(false);
  });

  it("RH com marcação vê o Excel completo; o bloco do PDF não é montado e nada do PDF é lido", async () => {
    const { sb, consultadas, rpc } = fakeSb();
    const carregarPdf = vi.fn(async () => ({ resumos: [], dias: [] }));
    montar({ sb, carregarPdf, pdfVisivel: false, acessoRh: true });
    expect(await screen.findByTestId("lideranca")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-he-total")).toHaveTextContent("7:30");
    expect(screen.queryByTestId("pdf-competencia")).toBeNull();
    expect(carregarPdf).not.toHaveBeenCalled();
    expect(consultadas.filter((t) => TABELAS_PDF.includes(t))).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("concessão pelo servidor (sem RH): Excel pelas RPCs, nenhuma RPC ou tabela do PDF", async () => {
    const { sb, consultadas, rpc } = fakeSb(BASE, undefined, (fn) => fn === "fn_ponto_dashboard_dias"
      ? { data: LINHAS_RPC, error: null }
      : { data: [], error: null });
    montar({ sb, acesso: { role: "user", perfil: "Apontador" }, fonte: "rpc", pdfVisivel: false });
    expect(await screen.findByTestId("kpi-he-total")).toHaveTextContent("7:30");
    expect(screen.queryByTestId("pdf-competencia")).toBeNull();
    expect(rpc.mock.calls.map((c) => c[0]).filter((n) => n.includes("_pdf_"))).toEqual([]);
    expect(consultadas.filter((t) => TABELAS_PDF.includes(t))).toEqual([]);
    expect(screen.getByText("Fora deste painel: consulte a tela de RH")).toBeInTheDocument();
  });
});
