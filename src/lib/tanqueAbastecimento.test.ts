import { describe, expect, it } from "vitest";
import { buildOgsOptions, buildSaidaTanqueRow, buildSaidaTerceirosRow, buildSaidaTerceirosComboioRow, isVehicleFleet, parseLitros, totalNota } from "./tanqueAbastecimento";

const base = { companyId: "c1", userId: "u1", tanqueId: "t1", data: "2026-12-01", hora: "08:00", litros: 150.5, medidor: 1234, ogs: "2513", lubrificador: "", encarregado: "AELSON" };

describe("parseLitros", () => {
  it("aceita vírgula, ponto de milhar e ponto decimal", () => {
    expect(parseLitros("150,5")).toBe(150.5);
    expect(parseLitros("1.500,5")).toBe(1500.5);
    expect(parseLitros("1500.5")).toBe(1500.5);
  });
  it("vazio = null e lixo = NaN", () => {
    expect(parseLitros("")).toBeNull();
    expect(parseLitros(null)).toBeNull();
    expect(Number.isNaN(parseLitros("abc"))).toBe(true);
  });
});

describe("saída do Tanque", () => {
  it("máquina grava horímetro; veículo grava odômetro", () => {
    const maq = buildSaidaTanqueRow(base, { frota: "CH33", tipo: "Retro" });
    expect(maq.horimetro).toBe(1234);
    expect(maq.km_odometro).toBeNull();
    expect(isVehicleFleet("CM01")).toBe(true);
    const veic = buildSaidaTanqueRow(base, { frota: "CM01", tipo: "Caminhão" });
    expect(veic.km_odometro).toBe(1234);
    expect(veic.horimetro).toBeNull();
  });
  it("usa fonte 'tanque' e a frota real, para sincronizar com o Diário por frota+data", () => {
    const row = buildSaidaTanqueRow(base, { frota: "CH33" });
    expect(row.fonte).toBe("tanque");
    expect(row.equipment_fleet).toBe("CH33");
    expect(row.tanque_id).toBe("t1");
    expect(row.autorizado_por).toBe("AELSON");
  });
});

describe("saída para terceiros", () => {
  it("prefixa a frota para não misturar com a frota própria e guarda placa/modelo", () => {
    const row = buildSaidaTerceirosRow(base, { placa: " abc1d23 ", modelo: "Scania", empresa: " Loc XYZ " });
    expect(row.fonte).toBe("terceiros");
    expect(row.equipment_fleet).toBe("TERC ABC1D23");
    expect(row.terceiro_placa).toBe("ABC1D23");
    expect(row.terceiro_modelo).toBe("Scania");
    expect(row.terceiro_empresa).toBe("Loc XYZ");
  });
});

describe("totalNota", () => {
  it("litros × valor unitário, arredondado; sem valor = null", () => {
    expect(totalNota(1500.5, 5.89)).toBe(8837.95);
    expect(totalNota(1000, null)).toBeNull();
  });
});

describe("buildOgsOptions", () => {
  it("gera uma opção por endereço, no formato 'num | endereço'", () => {
    const o = buildOgsOptions([{ ogs_number: "2513", client_name: "X", location_address: "Rua A; Rua B" }, { ogs_number: "2529", client_name: "Y", location_address: null }]);
    expect(o.map((x) => x.value)).toEqual(["2529", "2513 | Rua A", "2513 | Rua B"]);
  });
});

describe("terceiros abastecido pelo comboio", () => {
  it("sai do comboio e não tem tanque_id", () => {
    const row: any = buildSaidaTerceirosComboioRow(
      { companyId: "c", userId: "u", data: "2026-12-09", hora: "10:00", litros: 50, medidor: null, ogs: "1", lubrificador: "", encarregado: "E" },
      { placa: "abc1d23", modelo: "Scania", empresa: "Loc", comboioFleet: "CO02", motorista: "Zé" },
    );
    expect(row.fonte).toBe("terceiros");
    expect(row.comboio_fleet).toBe("CO02");
    expect("tanque_id" in row).toBe(false);
    expect(row.terceiro_placa).toBe("ABC1D23");
  });
});
