import { describe, expect, it } from "vitest";
import { agruparMaquinasPorRdo, classificarEquipamentoRdo, frotasDoServico, maquinaDoServico, maquinaNaoInformada } from "./maquinaProducao";

describe("maquinaDoServico", () => {
  it("FRESAGEM é fresadora; BGS e Rachão sem máquina; o resto é vibroacabadora", () => {
    expect(maquinaDoServico("FRESAGEM")).toBe("FRESADORA");
    expect(maquinaDoServico(" fresagem ")).toBe("FRESADORA");
    expect(maquinaDoServico("APLICAÇÃO DE EGL")).toBe("VIBROACABADORA");
    expect(maquinaDoServico("APLICAÇÃO DE FX II - BINDER")).toBe("VIBROACABADORA");
    expect(maquinaDoServico("APLICAÇÃO DE BGS")).toBeNull();
    expect(maquinaDoServico("APLICAÇÃO DE RACHÃO")).toBeNull();
    expect(maquinaDoServico("aplicacao de rachao")).toBeNull();
    expect(maquinaDoServico("APLICAÇÃO DE BGTC")).toBe("VIBROACABADORA");
    expect(maquinaDoServico(null)).toBe("VIBROACABADORA");
  });
});

describe("classificarEquipamentoRdo", () => {
  it("usa a categoria do RDO e, sem ela, o tipo", () => {
    expect(classificarEquipamentoRdo({ categoria: "FRESADORA", tipo: "FRESADORA" })).toBe("FRESADORA");
    expect(classificarEquipamentoRdo({ categoria: "VIBROACABADORA", tipo: "VIBRO ACABADORA" })).toBe("VIBROACABADORA");
    expect(classificarEquipamentoRdo({ categoria: null, tipo: "Vibro Acabadora" })).toBe("VIBROACABADORA");
    expect(classificarEquipamentoRdo({ categoria: "ROLO COMPACTADOR", tipo: "ROLO" })).toBeNull();
    expect(classificarEquipamentoRdo({ categoria: "BOBCAT", tipo: "BOBCAT" })).toBeNull();
  });
});

describe("agruparMaquinasPorRdo / frotasDoServico", () => {
  const mapa = agruparMaquinasPorRdo([
    { rdo_id: "r1", frota: "FA20", categoria: "FRESADORA", tipo: "FRESADORA" },
    { rdo_id: "r1", frota: "fa12 ", categoria: "FRESADORA", tipo: "FRESADORA" },
    { rdo_id: "r1", frota: "FA20", categoria: "FRESADORA", tipo: "FRESADORA" },
    { rdo_id: "r1", frota: "VA10", categoria: "VIBROACABADORA", tipo: "VIBRO ACABADORA" },
    { rdo_id: "r1", frota: "VA3", categoria: "VIBROACABADORA", tipo: "VIBRO ACABADORA" },
    { rdo_id: "r1", frota: "RC05", categoria: "ROLO COMPACTADOR", tipo: "ROLO" },
    { rdo_id: "r1", frota: "", categoria: "VIBROACABADORA", tipo: "VIBRO ACABADORA" },
    { rdo_id: "r2", frota: "FA25", categoria: "FRESADORA", tipo: "FRESADORA" },
  ]);

  it("tira repetidas, ignora outras máquinas e frota vazia, ordena pelo número", () => {
    expect(mapa.get("r1")).toEqual({ FRESADORA: ["FA12", "FA20"], VIBROACABADORA: ["VA3", "VA10"] });
  });

  it("linha de fresagem mostra a fresadora; aplicação mostra a vibro", () => {
    expect(frotasDoServico("FRESAGEM", mapa.get("r1"))).toEqual(["FA12", "FA20"]);
    expect(frotasDoServico("APLICAÇÃO DE EGL", mapa.get("r1"))).toEqual(["VA3", "VA10"]);
  });

  it("sem a máquina no RDO → lista vazia (Não informada)", () => {
    expect(frotasDoServico("APLICAÇÃO DE EGL", mapa.get("r2"))).toEqual([]);
    expect(frotasDoServico("FRESAGEM", undefined)).toEqual([]);
    expect(maquinaNaoInformada("APLICAÇÃO DE EGL", [])).toBe(true);
    expect(maquinaNaoInformada("APLICAÇÃO DE EGL", ["VA3"])).toBe(false);
  });

  it("BGS e Rachão não mostram máquina nem contam como Não informada, mesmo com vibro no RDO", () => {
    expect(frotasDoServico("APLICAÇÃO DE BGS", mapa.get("r1"))).toEqual([]);
    expect(frotasDoServico("APLICAÇÃO DE RACHÃO", mapa.get("r1"))).toEqual([]);
    expect(maquinaNaoInformada("APLICAÇÃO DE BGS", [])).toBe(false);
    expect(maquinaNaoInformada("APLICAÇÃO DE RACHÃO", [])).toBe(false);
  });
});
