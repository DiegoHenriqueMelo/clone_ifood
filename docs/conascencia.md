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

## 2. O clima da taxa de entrega · 26/12/2026

- **Onde:** `kata/taxa-entrega/src/taxa.ts`, entre a função e quem a chama.
- **Tipo:** significado.
- **Antes:** `if (clima === 1) taxa *= 1.2`. Quem chama precisa saber o que cada número representava.
- **O que podia quebrar:** num dia de chuva, alguém manda `clima: 2`. A entrega de 2,4 km sai por R$ 7,60 em vez de R$ 9,12, e nenhum erro aparece.
- **Depois:** `clima: 'sol' | 'chuva'`. Virou conascência de nome: os dois lados só combinam a palavra, e mandar `2` não compila.
- **Quem protege:** os testes de caracterização e o `pnpm typecheck`.

## 3. O arredondamento da taxa de entrega · 26/12/2026

- **Onde:** `taxa.ts` e `repasse.ts`, em `kata/taxa-entrega/src/`.
- **Tipo:** algoritmo.
- **Antes:** `return Math.round(taxa * 100) / 100` e `return Math.round(taxa * 0.8 * 100) / 100`. A mesma regra em dois arquivos: quem muda uma precisa lembrar da outra.
- **O que podia quebrar:** a regra passa a ser arredondar sempre para baixo, e alguém muda só o `taxa.ts`. Numa entrega com chuva, a conta do repasse dá R$ 7,296: o entregador recebe R$ 7,30 em vez de R$ 7,29, nenhum erro aparece, e o mês não fecha.
- **Depois:** a regra mora só na função `cents`, em `cents.ts`, e os dois arquivos a chamam. Virou conascência de nome: eles só precisam saber como a função se chama.
- **Quem protege:** os dois testes de arredondamento do `cents.test.ts`.
