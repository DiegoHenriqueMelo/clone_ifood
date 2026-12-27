export interface Entrega {
  distanciaKm: number;
  clima: "sol" | "chuva";
  horarioDePico: boolean;
  desconto: number;
}

export function calcularTaxa({
  distanciaKm,
  clima,
  horarioDePico,
  desconto,
}: Entrega): number {
  let taxa = 4 + distanciaKm * 1.5;
  if (clima === "chuva") taxa *= 1.2;
  if (horarioDePico) taxa *= 1.3;
  taxa = Math.max(taxa - desconto, 0);

  return Math.round(taxa * 100) / 100;
}
