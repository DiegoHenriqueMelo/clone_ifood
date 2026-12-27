# Diário de conascência

Conascência: duas partes do código que precisam mudar juntas. Cada entrada diz onde estava, de que tipo era, o que podia quebrar e para qual forma mais fraca foi.

Da mais fraca para a mais forte: nome, tipo, significado, posição, algoritmo.

## 1. Os parâmetros da taxa de entrega · 25/12/2026

- **Onde:** `kata/taxa-entrega/src/taxa.ts`, entre a função e quem a chama.
- **Tipo:** posição.
- **Antes:** `calcularTaxa(2.5, 1, true, 3)`. Quem chama precisa saber a ordem dos quatro valores.
- **O que podia quebrar:** trocar a distância pelo desconto compila, porque os dois são `number`. `calcularTaxa(3, 1, true, 2.5)` cobra R$ 10,76 em vez de R$ 9,09, sem erro nenhum.
- **Depois:** um objeto com nomes, `calcularTaxa({ distanciaKm: 2.5, ... })`. Virou conascência de nome: a ordem deixou de importar, e um campo faltando ou com nome errado não compila.
- **Quem protege:** os testes de caracterização e o `pnpm typecheck`.
