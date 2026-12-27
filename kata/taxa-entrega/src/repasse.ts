/** Parte da taxa que vai para o entregador. */
export function calcularRepasse(taxa: number): number {
  return Math.round(taxa * 0.8 * 100) / 100;
}
