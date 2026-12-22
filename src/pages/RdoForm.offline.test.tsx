import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chaveRascunho, gravarRascunho, lerRascunho } from "@/lib/rdoRascunhoLocal";

const m = vi.hoisted(() => ({ salvar: vi.fn(), getUser: vi.fn() }));
vi.mock("@/hooks/useOnlineStatus", () => ({ useOnlineStatus: () => false }));
vi.mock("@/hooks/useUserProfile", () => {
  const profile = { user_id: "u1", nome_completo: "Teste", perfil: "Apontador", email: "", company_id: "c1" };
  return { useUserProfile: () => ({ profile, loading: false }) };
});
vi.mock("@/hooks/useOfflineSync", () => ({ saveRdoOffline: m.salvar }));
vi.mock("@/hooks/useDiaryUnlock", () => ({ useDiaryUnlock: () => ({ isBlocked: false, isLoading: false, prazoLabel: "" }) }));
vi.mock("@/components/DiaryDeadlineAlerts", () => ({ DiaryDeadlineDialog: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = new Proxy(() => undefined, {
    get: (_a, k) => (k === "then" ? (ok: any) => Promise.resolve({ data: [], error: null }).then(ok) : () => q),
  });
  return { supabase: { from: () => q, auth: { getUser: m.getUser } } };
});
import RdoForm from "./RdoForm";

const chave = chaveRascunho("u1");
const copia = (extra = {}) => ({
  header: { data: "2026-01-10", obra_nome: "100", ogs_id: "", equipe: "", cliente: "", local: "", status_obra: "Trabalhou", turno: "diurno", responsavel: "", encarregado: "Enc", engenheiro_responsavel: "Eng", preenchido_por: "Teste" },
  tipoRdo: "AEROPAV", semNota: false, semProducao: false, semEquipamentos: false, semEquipeCampo: false, semEfetivoTerceirizado: true, naoUtilizados: [],
  empreiteiro: "", tipoServico: "", infraProducao: [], nfConcreto: [], nfMassa: [], producaoCauq: { trechos: [], tonelagem_aplicada: "" },
  sinalizacoesHorizontais: [], informacoesDmt: { dmt_usina_km: "", dmt_canteiro_km: "" }, nfInsumos: [], teveUsinagem: false, totalUsinado: "",
  atividadesCanteiro: "", observacoesGerais: "", pvData: {}, aeroPavData: {}, terceirizados: [],
  equipamentos: [{ id: "e", categoria: "PEQUENO PORTE", subTipo: "", frota: "COMP025", tipo: "COMPRESSOR", nome: "", patrimonio: "", empresa_dona: "", is_menor: false, fresadora_conica: "" }],
  equipamentosPatio: [], efetivo: [{ id: "p", matricula: "", nome: "Um", funcao: "OPERADOR", entrada: "", saida: "" }],
  globalEntrada: "06:15", globalSaida: "17:00", motivoCancelamento: "", ...extra,
});
const abrir = (dados: object, url = "/rdo") => {
  gravarRascunho(url.includes("edit=") ? chaveRascunho("u1", "r9") : chave, JSON.stringify(dados));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[url]}><RdoForm /></MemoryRouter></QueryClientProvider>);
};
const enviar = async () => {
  fireEvent.click(await screen.findByText("Continuar preenchimento"));
  fireEvent.click(await screen.findByRole("button", { name: /Enviar RDO/ }));
};

beforeEach(() => { localStorage.clear(); m.salvar.mockReset().mockResolvedValue(undefined); m.getUser.mockReset().mockResolvedValue({ data: { user: null } }); window.scrollTo = vi.fn() as any; Element.prototype.scrollIntoView = vi.fn(); });
afterEach(cleanup);

it("sem internet, Enviar guarda o RDO completo e com autor, sem consultar o servidor", async () => {
  abrir(copia()); await enviar();
  await waitFor(() => expect(m.salvar).toHaveBeenCalledTimes(1));
  const p = m.salvar.mock.calls[0][0];
  expect(p.rdoPayload).toMatchObject({ user_id: "u1", company_id: "c1", obra_nome: "100", status_validacao: "enviado" });
  expect(p.equipamentos[0].frota).toBe("COMP025");
  expect(p.globalEntrada).toBe("06:15");
  expect(p.rdoId).toBeNull();
  expect(m.getUser).not.toHaveBeenCalled();
  await waitFor(() => expect(lerRascunho(chave)).toBeNull());
});

it("edição sem internet aponta para o RDO original e não troca o autor", async () => {
  abrir(copia(), "/rdo?edit=r9"); await enviar();
  await waitFor(() => expect(m.salvar).toHaveBeenCalledTimes(1));
  const p = m.salvar.mock.calls[0][0];
  expect(p.rdoId).toBe("r9");
  expect(p.rdoPayload.user_id).toBeUndefined();
  expect(p.rdoPayload.editado_por).toBe("u1");
});

it("se o aparelho recusar guardar, a cópia do preenchimento continua", async () => {
  m.salvar.mockRejectedValue(new Error("sem espaço"));
  abrir(copia()); await enviar();
  await waitFor(() => expect(m.salvar).toHaveBeenCalled());
  expect(lerRascunho(chave)).not.toBeNull();
});
