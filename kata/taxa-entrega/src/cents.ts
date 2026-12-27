export type Cents = number & { readonly __brand: "Cents" };

export function cents(valor: number): Cents {
  return Math.round(valor) as Cents;
}
