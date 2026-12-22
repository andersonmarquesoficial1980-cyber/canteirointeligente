import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const html = readFileSync("index.html", "utf8");
const script = html.match(/<script id="wf-recuperar">([\s\S]*?)<\/script>/)![1];

let reload: ReturnType<typeof vi.fn>;
let janela: any;
/** Abre a página do zero, como após um recarregamento. */
function abrir(onLine = true) {
  document.body.innerHTML = "";
  const ouvintes: Record<string, (e?: any) => void> = {};
  janela = { addEventListener: (t: string, f: any) => { ouvintes[t] = f; } };
  new Function("window", "location", "navigator", script)(janela, { reload }, { onLine });
  return ouvintes;
}
const falha = (tag = "script", url = "https://app/assets/index-1.js") => {
  const el = document.createElement(tag) as any;
  if (tag === "script") el.src = url; else el.href = url;
  return { target: el };
};
const texto = () => document.body.textContent || "";

beforeEach(() => { vi.useFakeTimers(); sessionStorage.clear(); reload = vi.fn(); });
afterEach(() => vi.useRealTimers());

it("vem antes dos arquivos do sistema na página", () => {
  expect(html.indexOf('id="wf-recuperar"')).toBeLessThan(html.indexOf("/src/main.tsx"));
  expect(html.indexOf('id="wf-recuperar"')).toBeLessThan(html.indexOf("</head>"));
});

it("tenta 3 vezes sozinho, depois para e oferece o botão", () => {
  for (const espera of [2000, 5000, 10000]) {
    reload.mockClear();
    const o = abrir();
    o.error(falha()); o.error(falha("link", "https://app/assets/a.css"));
    expect(texto()).toContain("Atualizando o Workflux");
    vi.advanceTimersByTime(espera - 1); expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(reload).toHaveBeenCalledTimes(1);
  }
  reload.mockClear();
  abrir().error(falha());
  vi.advanceTimersByTime(60_000);
  expect(reload).not.toHaveBeenCalled();
  document.querySelector("button")!.click();
  expect(reload).toHaveBeenCalledTimes(1);
});

it("sem internet, espera a conexão voltar", () => {
  const o = abrir(false);
  o.error(falha());
  vi.advanceTimersByTime(60_000);
  expect(texto()).toContain("Sem internet");
  expect(reload).not.toHaveBeenCalled();
  o.online();
  expect(reload).toHaveBeenCalledTimes(1);
});

it("não interfere depois que o sistema abriu nem com imagens e erros comuns", () => {
  const o = abrir();
  o.error(falha("script", "https://outro/script.js")); o.error({ target: window }); o.error({ target: Object.assign(document.createElement("img"), { src: "https://app/assets/x.png" }) });
  janela.__wfIniciou = true;
  o.error(falha());
  vi.advanceTimersByTime(60_000);
  expect(reload).not.toHaveBeenCalled();
  expect(texto()).toBe("");
});

it("arquivo que falta no servidor não vira página inicial; telas do sistema continuam abrindo", () => {
  const regra = JSON.parse(readFileSync("vercel.json", "utf8")).rewrites.find((r: any) => r.destination === "/index.html").source;
  const re = new RegExp(`^${regra}$`);
  expect(re.test("/assets/index-antigo.js")).toBe(false);
  for (const rota of ["/", "/rdo", "/rdo/novo?x=1", "/gestao/assets"]) expect(re.test(rota)).toBe(true);
});
