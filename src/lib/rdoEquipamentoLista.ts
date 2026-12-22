export type EquipamentoCadastro = {
  id: string;
  frota?: string | null;
  centro_custo?: string | null;
  tipo?: string | null;
  marca?: string | null;
  modelo_completo?: string | null;
  nome?: string | null;
  placa?: string | null;
};

type ItemRdo = {
  categoria?: string | null; frota?: string | null; tipo?: string | null; nome?: string | null;
  patrimonio?: string | null; empresa_dona?: string | null; is_menor?: boolean;
};

const txt = (v: unknown) => String(v ?? "").trim();
const norm = (v: unknown) => txt(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const compacto = (v: unknown) => norm(v).replace(/[^A-Z0-9]/g, "");

/** "COMP025 — COMPRESSOR": o tipo sempre aparece; modelo só quando acrescenta informação. */
export function rotuloEquipamento(m: EquipamentoCadastro): { codigo: string; descricao: string } {
  const codigo = txt(m.centro_custo) || txt(m.frota) || "-";
  const tipo = txt(m.tipo);
  const conhecido = [codigo, m.frota, tipo].map(compacto).filter(Boolean);
  const detalhe = [txt(m.marca), txt(m.modelo_completo) || txt(m.nome)]
    .filter((parte) => parte && !conhecido.some((c) => c.includes(compacto(parte))))
    .join(" ");
  return { codigo, descricao: [tipo, detalhe].filter(Boolean).join(" · ") };
}

/** Todos os termos digitados precisam aparecer (código, frota, placa, tipo, marca ou modelo). */
export function equipamentoCombina(m: EquipamentoCadastro, busca: string): boolean {
  const campos = [m.centro_custo, m.frota, m.placa, m.tipo, m.marca, m.modelo_completo, m.nome];
  const alvo = campos.map(norm).join(" ");
  const alvoCompacto = campos.map(compacto).join(" ");
  return norm(busca).split(/\s+/).filter(Boolean)
    .every((termo) => alvo.includes(termo) || (!!compacto(termo) && alvoCompacto.includes(compacto(termo))));
}

/** Linha que tem o suficiente para ser gravada no RDO. */
export function equipamentoGravavel(e: ItemRdo): boolean {
  return !!(txt(e.frota) || txt(e.nome) || txt(e.tipo) || txt(e.patrimonio) || (e.is_menor && txt(e.empresa_dona)));
}

/** Linha começada que seria descartada ao salvar (ex.: categoria escolhida sem a frota). */
export function equipamentoIncompleto(e: ItemRdo): boolean {
  return !!txt(e.categoria) && !equipamentoGravavel(e);
}

/** No banco não há coluna "menor": a linha é reconhecida por ter patrimônio/empresa sem frota. */
export function ehEquipamentoMenor(e: ItemRdo): boolean {
  return !txt(e.frota) && !txt(e.nome) && !txt(e.tipo) && !!(txt(e.patrimonio) || txt(e.empresa_dona));
}
