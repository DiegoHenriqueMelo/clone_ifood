import { describe, expect, test } from "vitest";
import { calcularRepasse } from "./repasse.js";
import { calcularTaxa } from "./taxa.js";
import { cents } from "./cents.js";

// Testes de caracterização: fotografam o que o código faz hoje.
// A tabela não muda durante a refatoração. Valores em reais.
const casos = [
  {
    nome: "sol, fora do pico",
    km: 2.4,
    chuva: false,
    pico: false,
    desconto: 0,
    taxa: 7.6,
    repasse: 6.08,
  },
  {
    nome: "chuva",
    km: 2.4,
    chuva: true,
    pico: false,
    desconto: 0,
    taxa: 9.12,
    repasse: 7.3,
  },
  {
    nome: "pico",
    km: 2.4,
    chuva: false,
    pico: true,
    desconto: 0,
    taxa: 9.88,
    repasse: 7.9,
  },
  {
    nome: "chuva no pico",
    km: 2.4,
    chuva: true,
    pico: true,
    desconto: 0,
    taxa: 11.86,
    repasse: 9.49,
  },
  {
    nome: "chuva no pico com desconto",
    km: 2.5,
    chuva: true,
    pico: true,
    desconto: 3,
    taxa: 9.09,
    repasse: 7.27,
  },
  {
    nome: "desconto maior que a taxa",
    km: 1,
    chuva: false,
    pico: false,
    desconto: 10,
    taxa: 0,
    repasse: 0,
  },
];

type Caso = (typeof casos)[number];

// Só estas duas funções mudam quando a assinatura mudar.
function taxaDo(caso: Caso): number {
  return (
    calcularTaxa({
      distanciaKm: caso.km,
      clima: caso.chuva ? "chuva" : "sol",
      horarioDePico: caso.pico,
      desconto: cents(caso.desconto * 100),
    }) / 100
  );
}

function repasseDo(caso: Caso): number {
  const taxaEmReais = taxaDo(caso);
  const taxaEmCentavos = cents(taxaEmReais * 100);
  return calcularRepasse(taxaEmCentavos) / 100;
}

describe.each(casos)("$nome", (caso) => {
  test("taxa", () => {
    expect(taxaDo(caso)).toBe(caso.taxa);
  });

  test("repasse", () => {
    expect(repasseDo(caso)).toBe(caso.repasse);
  });
});
