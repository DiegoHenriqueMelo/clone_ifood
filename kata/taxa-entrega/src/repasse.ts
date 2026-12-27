import {cents, Cents} from "./cents.js"

/** Parte da taxa que vai para o entregador. */
export function calcularRepasse(taxa: Cents): Cents {
  return cents(taxa * 0.8);
}
