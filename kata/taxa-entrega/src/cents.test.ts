import { expect, test } from "vitest";
import { calcularRepasse } from "./repasse.js";
import { cents } from "./cents.js";

test("o entregador fica com 80% da taxa", () => {
  expect(calcularRepasse(cents(1000))).toBe(800);
});

test("Arredondar a taxa de entrega para cima", () => {
  expect(cents(729.6)).toBe(730);
});
test("Arredondar a taxa de entrega para baixo", () => {
  expect(cents(729.4)).toBe(729);
});

test("O repasse não aceita dinheiro sem etiqueta", ()=>{
  // @ts-expect-error tipo 'number' inválido
  calcularRepasse(7.3)
})