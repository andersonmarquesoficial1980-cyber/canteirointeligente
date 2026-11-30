// RDO de Ensaios de CP — modelos e cálculos (espelham a planilha do laboratório).

export interface ExtracaoCp {
  data_extracao: string;
  data_execucao: string;
  numero_cp: string;
  rodovia: string;
  segmento_pano: string;
  km_extracao: string;
  pista_faixa: string;
  eixo_bordo: string; // BD | BE | Ex
  espessura_projeto: string; // m
  tipo_massa: string;
  usina: string;
}

export interface EnsaioManchaPendulo {
  km: string;
  posicao: string; // BD | Ex | BE
  diam: [string, string, string, string]; // cm
  pend: [string, string, string, string, string]; // BPN
  correcao: string;
  data_ensaio: string;
  data_aplicacao: string;
  temp_ar: string;
  temp_agua: string;
  temp_pav: string;
}

export const POSICOES = ["BD", "Ex", "BE"] as const;
export const SENTIDOS = ["Leste", "Oeste", "Norte", "Sul", "Crescente", "Decrescente"];

export const novaExtracao = (base?: Partial<ExtracaoCp>): ExtracaoCp => ({
  data_extracao: "", data_execucao: "", numero_cp: "", rodovia: "", segmento_pano: "",
  km_extracao: "", pista_faixa: "", eixo_bordo: "", espessura_projeto: "", tipo_massa: "", usina: "",
  ...base,
});

export const novoEnsaio = (base?: Partial<EnsaioManchaPendulo>): EnsaioManchaPendulo => ({
  km: "", posicao: "", diam: ["", "", "", ""], pend: ["", "", "", "", ""], correcao: "",
  data_ensaio: "", data_aplicacao: "", temp_ar: "", temp_agua: "", temp_pav: "",
  ...base,
});

export const num = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

const nums = (arr: string[]) => arr.map(num).filter((n): n is number => n !== null);

/** Média dos diâmetros, arredondada ao inteiro (como no laudo: 21,4 → 21). Exige os 4 diâmetros. */
export function mediaDiametro(diam: string[]): number | null {
  const v = nums(diam);
  if (v.length < 4) return null;
  return Math.round(v.reduce((a, b) => a + b, 0) / v.length);
}

/** Área (cm²) = π · D² — exatamente como a planilha do laboratório (D=18 → 1017,9). */
export function areaCm2(media: number | null): number | null {
  return media ? Math.round(Math.PI * media * media * 10) / 10 : null;
}

/** HS (mm) = 4·V / (π·D²) × 10, com V em cm³ (padrão 25). D=18 → 0,98. */
export function hsMm(media: number | null, volume = 25): number | null {
  if (!media || !volume) return null;
  return Math.round(((4 * volume) / (Math.PI * media * media)) * 10 * 100) / 100;
}

/** Classificação DNIT 031 da macrotextura (altura de areia). */
export function classificaHS(hs: number | null): string {
  if (hs === null) return "";
  if (hs < 0.2) return "Muito fina";
  if (hs <= 0.4) return "Muito fina";
  if (hs <= 0.8) return "Fina";
  if (hs <= 1.2) return "Média";
  if (hs <= 1.6) return "Grossa";
  return "Muito grossa";
}

/** Média das 5 leituras do pêndulo, arredondada ao inteiro (56,56,57,58,59 → 57). */
export function mediaPendulo(pend: string[]): number | null {
  const v = nums(pend);
  if (v.length < 5) return null;
  return Math.round(v.reduce((a, b) => a + b, 0) / v.length);
}

/** VRD = média + correção de temperatura (correção vazia = 0). */
export function vrd(media: number | null, correcao: string): number | null {
  if (media === null) return null;
  return media + (num(correcao) ?? 0);
}

/** Classificação do VRD (pêndulo britânico, microtextura). */
export function classificaVRD(v: number | null): string {
  if (v === null) return "";
  if (v < 25) return "Perigosa";
  if (v <= 31) return "Muito lisa";
  if (v <= 39) return "Lisa";
  if (v <= 47) return "Insuf. rugosa";
  if (v <= 55) return "Medianamente rugosa";
  if (v <= 75) return "Rugosa";
  return "Muito rugosa";
}

export function calcEnsaio(e: EnsaioManchaPendulo, volume = 25) {
  const media = mediaDiametro(e.diam);
  const area = areaCm2(media);
  const hs = hsMm(media, volume);
  const mp = mediaPendulo(e.pend);
  const v = vrd(mp, e.correcao);
  return { media, area, hs, classHS: classificaHS(hs), mediaPend: mp, vrd: v, classVRD: classificaVRD(v) };
}

/** Erro de envio (rascunho nunca bloqueia). */
export function getEnsaiosCpError(f: {
  ogs_id: string; data: string; rodovia: string; sentido: string; faixa: string;
  extracoes_finalizadas: boolean; ensaios_finalizados: boolean; resultado: string;
  extracoes: ExtracaoCp[]; ensaios: EnsaioManchaPendulo[];
}, status: "rascunho" | "enviado"): string | null {
  if (!f.ogs_id) return "Selecione uma OGS";
  if (!f.data) return "Informe a data";
  if (status === "rascunho") return null;
  if (!f.rodovia.trim()) return "Informe a rodovia";
  if (!f.faixa.trim()) return "Informe a faixa";
  if (!f.sentido) return "Informe o sentido";
  if (f.extracoes.length === 0 && f.ensaios.length === 0) return "Lance ao menos uma extração de CP ou um ensaio";
  for (const [i, x] of f.extracoes.entries()) {
    if (!x.numero_cp.trim()) return `Extração ${i + 1}: informe o número do CP`;
    if (!x.km_extracao.trim()) return `CP ${x.numero_cp}: informe o km de extração`;
  }
  for (const [i, e] of f.ensaios.entries()) {
    if (!e.posicao) return `Ensaio ${i + 1}: informe a posição (BD/Ex/BE)`;
    if (e.diam.some(d => num(d) === null)) return `Ensaio ${i + 1}: preencha os 4 diâmetros da mancha de areia`;
    if (e.pend.some(p => num(p) === null)) return `Ensaio ${i + 1}: preencha as 5 leituras do pêndulo`;
  }
  if (f.ensaios.length > 0 && f.ensaios_finalizados && f.resultado === "pendente") return "Informe o resultado (Aprovado ou Reprovado)";
  return null;
}
