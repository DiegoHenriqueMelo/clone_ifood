import { cents, Cents } from "./cents.js";

export interface Entrega {
  distanciaKm: number;
  clima: "sol" | "chuva";
  horarioDePico: boolean;
  desconto: Cents;
}

export function calcularTaxa({
  distanciaKm,
  clima,
  horarioDePico,
  desconto,
}: Entrega): Cents {
  let taxa = 400 + distanciaKm * 150;
  if (clima === "chuva") taxa *= 1.2;
  if (horarioDePico) taxa *= 1.3;
  taxa = Math.max(taxa - desconto, 0);

  return cents(taxa);
}
