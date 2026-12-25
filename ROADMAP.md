# Roteiro · clone do iFood por dentro

**Progresso:** 1 de 17 etapas · 6 h de ~150 h · atualizado em 25/12/2026

---

## 1. O que é

O motor de um iFood: pedido em tempo real, pagamento, despacho do entregador mais próximo e rastreio ao vivo no mapa da cidade, com pico das 19h às 21h. Quem gera o movimento são bots (clientes, restaurantes e entregadores). Uma central de operações em React mostra tudo acontecendo.

O sistema é o meio. O objetivo é aprender a decidir e a construir sozinho, sem IA:

- **Arquitetura:** acoplamento, conascência e coesão, com as fronteiras verificadas no CI.
- **APIs externas:** Google (login), Mercado Pago e Stripe (pagamento), ViaCEP, BrasilAPI, Nominatim e OSRM (localização), sempre atrás de porta e adaptador.
- **Infraestrutura:** RabbitMQ, BullMQ, Redis, Postgres, Mongo, observabilidade completa, CI/CD e Swarm numa VPS.
- **Segurança:** OWASP API Top 10, modelagem de ameaças (STRIDE) e LGPD, cada ameaça virando teste.

**Tempo:** 33 dias úteis × 3–4 h ≈ 115 h nas férias. O escopo dá ~150 h, então nas férias o roteiro chega ao fim da E11 (deploy completo). E12 a E16 continuam depois, no mesmo ritmo. A ordem já põe por último o que pode escorregar.

**Como cada etapa funciona** (detalhe no `CLAUDE.md`): conceito curto → exemplo resolvido pelo Claude → a sua tarefa, que é o próximo caso na mesma forma, com testes em ordem → revisão → "Pronto quando" bate → um PR.

---

## 2. Decisões

| Tema | Decisão | Registro |
|---|---|---|
| Estilo | Monólito modular; na fase 2, extrair `dispatch-svc` e `tracking-svc` | ADR 0001 (E1) |
| Organização | Módulos por domínio, hexagonal dentro de cada um, fronteiras no CI (dependency-cruiser) | E0 |
| Dados | Um Postgres, um schema e um usuário por módulo; JOIN entre módulos impossível | ADR 0002 (E1) |
| Acesso a dados | Kysely, mapper explícito (linha ↔ entidade), migrações por módulo | E3 |
| Eventos | RabbitMQ (exchange topic) + outbox; consumidor idempotente; DLQ | ADR 0003 (E4) |
| Contratos | Eventos com versão no nome (`.v1`), Zod → JSON Schema, AsyncAPI, leitor tolerante, Pact | E4, E15 |
| Timeouts e jobs | BullMQ (atraso, retry, limitador) | E4 |
| Despacho | Oferta em cascata: GEOSEARCH, lock, 30 s para aceitar, raio crescente | ADR 0004 (E7) |
| Posição dos entregadores | Decidido na E8 (evento, chamada ou Redis compartilhado) | ADR 0005 (E8) |
| Login | Google via OIDC (PKCE) → JWT próprio RS256 + refresh rotativo + JWKS | E2 |
| Pagamento | Porta `PaymentGateway`: fake, Mercado Pago e Stripe (sandbox) | E6, E14 |
| Localização | ViaCEP com BrasilAPI de reserva, Nominatim (1 req/s, cache), OSRM em container | E5 |
| Front | Central de operações (React, Tailwind, Leaflet) + telas mínimas; o resto são bots | E9 |
| Observabilidade | OpenTelemetry → Alloy → Prometheus, Loki, Tempo → Grafana; alertas no Telegram ou Discord | E10 |
| Orquestração | Compose em dev; Swarm de 1 nó na VPS de 8 GB; Traefik na frente | E11 |
| CI/CD | PR: lint, tipos, testes de unidade e integração, fronteiras. Main: imagem no GHCR, migração, deploy, smoke, rollback | E0, E11 |
| Sem domínio | Google em localhost no dev; ngrok (domínio gratuito fixo) para webhooks e produção; painéis por VPN | E6, E11 |
| Segurança | Trilhas OWASP API e STRIDE + LGPD; servidor e rede só no checklist mínimo (seção 7) | seção 6 |
| Repositório | TypeScript strict, monorepo pnpm, branches `etapa/NN` → `develop` → `main` | E0 |

---

## 3. Arquitetura

Diagrama editável: [Whiteboard "Clone do iFood · arquitetura"](https://claude.ai/artifact/YSgn5RWsnFVF443YNxj6h7).

### Estrutura do repositório

```
apps/
  api/             monólito modular (Fastify)
    src/modules/
      identity/    domain/ application/ adapters/ index.ts
      catalog/
      orders/
      payments/
      geo/
      dispatch/    → vira apps/dispatch-svc na E12
      tracking/    → vira apps/tracking-svc na E16
  workers/         processos BullMQ (timeouts, estornos, reconciliação)
  web/             central de operações (React + Tailwind + Leaflet)
  simulator/       bots
packages/
  contracts/       esquemas dos eventos (sem regra de negócio)
  observability/   OpenTelemetry, pino, métricas
infra/             compose, stack do Swarm, Traefik, Alloy, Grafana, OSRM
docs/
  adr/             decisões (modelo em 0000-modelo.md)
  ameacas/         tabelas STRIDE por módulo
  conascencia.md   diário
```

**Regras de fronteira** (dependency-cruiser, rodam no CI):

1. `domain/` não importa nada de infraestrutura (Fastify, Kysely, ioredis, amqplib, bullmq, mongodb, fetch de provedor).
2. Um módulo só importa o `index.ts` de outro, nunca o interior.
3. `packages/` não importa `apps/`.

**Scripts na raiz:** `pnpm test`, `pnpm test:int` (precisa do `docker compose up -d`), `pnpm typecheck`, `pnpm lint`, `pnpm arch`, `pnpm sim`.

### Eventos

| Evento | Quem publica | Quem consome | Etapa |
|---|---|---|---|
| `order.placed.v1` | orders | payments | E4 |
| `payment.approved.v1` / `payment.failed.v1` | payments | orders | E6 |
| `order.accepted.v1` | orders | dispatch | E4, E7 |
| `order.rejected.v1` / `order.canceled.v1` | orders | payments (estorno) | E4, E6 |
| `courier.assigned.v1` | dispatch | orders, tracking | E7 |
| `dispatch.failed.v1` | dispatch | orders, central | E7 |
| `courier.location_updated.v1` | tracking | dispatch | E8 |
| `order.picked_up.v1` / `order.delivered.v1` | orders | dispatch (libera o entregador), tracking | E9 |
| `restaurant.location_changed.v1` | catalog | dispatch (cópia local) | E12 |
| `catalog.menu_changed.v1` | catalog | cache do cardápio | E13 |

### Portas para fora

| Porta | Adaptadores | Etapa |
|---|---|---|
| `IdentityProvider` | Google (openid-client), fake | E2 |
| `PaymentGateway` | fake, Mercado Pago, Stripe | E6, E14 |
| `CepLookup` | ViaCEP, BrasilAPI, com reserva automática | E5 |
| `Geocoder` | Nominatim (cache + 1 req/s) | E5 |
| `RouteProvider` | OSRM | E5 |

### Ciclo de vida do pedido

`PLACED` → `PAID` → `ACCEPTED` → `READY` → `PICKED_UP` → `DELIVERED`
Saídas: `REJECTED` (restaurante recusou, a partir de `PAID`) e `CANCELED` (timeout ou cliente, nunca depois de `DELIVERED`). As duas disparam estorno.

---

## 4. Etapas

Cada etapa traz o par **exemplo resolvido (Claude) → sua tarefa (mesma forma)**, os testes ou verificações em ordem, dicas concretas e o "Pronto quando".

### E0 · Fundação do monorepo · 6 h · semana 1

**Conceito:** monorepo com pnpm workspaces (vários `package.json` ligados localmente, como um `npm link` automático). *Fitness function*: um teste que protege a arquitetura, igual a um teste unitário, mas sobre imports.

**Exemplo resolvido (Claude):** a regra 1 de fronteira (`domain/` sem infraestrutura) no `.dependency-cruiser.cjs`, com um arquivo de sabotagem que prova que a regra pega.

**Sua tarefa:** a regra 2 (só pela porta da frente: `index.ts`) na mesma forma, com sabotagem. Depois o compose e o CI.

**Verificações em ordem:**
1. `pnpm -r build` compila `apps/api` e `packages/contracts` (vazios).
2. `pnpm test`: `GET /health` → 200, testado com `app.inject()` (o que no Express seria o supertest).
3. `pnpm arch` falha com cada arquivo de sabotagem e passa sem ele.
4. `docker compose up -d` sobe Postgres, Redis, RabbitMQ (com o painel de gerenciamento) e Mongo; `docker compose ps` mostra todos *healthy*.
5. PR aberto para `develop` roda `ci.yml`: install com cache do pnpm, lint, typecheck, test, arch.

**Dicas:** `pnpm-workspace.yaml` com `apps/*` e `packages/*`. Script na raiz: `"test": "pnpm -r test"`. Healthchecks: `pg_isready`, `redis-cli ping`, `rabbitmq-diagnostics -q ping`, `mongosh --eval "db.adminCommand('ping')"`. No Actions: `pnpm/action-setup` + `actions/setup-node` com `cache: pnpm`.

**Pronto quando:**
- [x] `pnpm test`, `pnpm typecheck`, `pnpm lint` e `pnpm arch` verdes na raiz
- [x] as duas regras provadas com sabotagem
- [x] compose com os 4 serviços *healthy*
- [x] CI verde no primeiro PR

### E1 · Acoplamento, conascência e coesão na prática · 5 h · semana 1

**Conceito:** acoplamento é o quanto mudar um lugar obriga a mudar outro. Conascência dá nome a cada tipo. Estáticas, da mais fraca à mais forte: nome, tipo, significado, posição, algoritmo. Dinâmicas: execução, tempo, valor, identidade. Regra prática: quanto mais forte, mais perto (mesma função ou módulo); atravessando módulo ou serviço, só nome e tipo. Coesão: o que muda junto fica junto. Khononov junta isso em três eixos: força da integração, distância e volatilidade.

**Exemplo resolvido (Claude):** `kata/taxa-entrega/` com uma função `calcularTaxa(2.5, 1, true, 3)` cheia de acoplamento: posição (4 parâmetros soltos), significado (`1` quer dizer "chuva"; reais em `float`), algoritmo (o mesmo arredondamento copiado em dois lugares). Primeiro, testes de caracterização verdes. O Claude refatora a posição (parâmetros → objeto com nomes), escreve a 1ª entrada do `docs/conascencia.md` e o ADR 0001 (monólito modular com extração depois).

**Sua tarefa:** refatorar o significado (union `'sol' | 'chuva'` + `Cents` em centavos) e o algoritmo (um lugar só), com os testes verdes o tempo todo. Escrever 2 entradas no diário e o ADR 0002 (schema e usuário por módulo), na forma do 0001.

**Testes em ordem:**
1. Os testes de caracterização continuam verdes depois de cada refatoração.
2. Teste de tipo: passar reais (`number`) onde se espera `Cents` não compila.
3. Arredondamento: um único teste cobre o caso que antes estava duplicado.

**Dicas:** *branded type*: `type Cents = number & { readonly __brand: 'Cents' }`. Teste de tipo com `expectTypeOf` do Vitest ou `// @ts-expect-error`.

**Pronto quando:**
- [ ] kata refatorado, testes verdes
- [ ] 3 entradas no diário (a 1ª do Claude, 2 suas)
- [ ] ADR 0001 e 0002 em `docs/adr/`

### E2 · identity: login com Google e JWT próprio · 10 h · semanas 1–2

**Conceito:** OIDC é OAuth 2 + identidade (o *ID token*). No fluxo *Authorization Code* + PKCE, o servidor troca um código por tokens, e o PKCE prova que quem troca é quem pediu. Depois do Google, o sistema emite o próprio token: *access* curto (15 min, RS256) e *refresh* rotativo. O JWKS publica a chave pública, para qualquer serviço validar o token sem chamar a api (sem acoplamento temporal).

**Exemplo resolvido (Claude):** `TokenService` (emitir e validar o *access token* com `jose`) + o endpoint `/.well-known/jwks.json`, com testes. Também a tabela STRIDE do módulo identity em `docs/ameacas/identity.md`, como modelo.

**Sua tarefa:** *refresh token* rotativo com detecção de reuso; porta `IdentityProvider` com `FakeIdentityProvider` e `GoogleIdentityProvider`.

**Testes em ordem:**
1. Login pelo fake devolve *access* + *refresh*.
2. *Refresh* válido devolve um par novo e invalida o anterior.
3. *Refresh* antigo reutilizado → 401 e revoga a família inteira.
4. *Refresh* expirado → 401.
5. Logout revoga a família.
6. *Access* com `alg: none` ou assinado por outra chave → 401.
7. Rota de operador com token de cliente → 403.
8. Callback do Google com `state` diferente do guardado → 400.
9. Com `NODE_ENV=production`, o fake não é registrado.
10. 10 tentativas de login em 1 min do mesmo IP → 429.

**Dicas:**
- openid-client v6: `discovery`, `randomPKCECodeVerifier`, `calculatePKCECodeChallenge`, `randomState`, `randomNonce`, `buildAuthorizationUrl`, `authorizationCodeGrant`.
- `jose`: `generateKeyPair`, `exportJWK`, `SignJWT`, `jwtVerify`, `createLocalJWKSet` (testes) e `createRemoteJWKSet` (serviços).
- Usuário vinculado pelo `sub` do Google, nunca pelo e-mail. `kid` no header do JWT, para permitir trocar a chave.
- Refresh no Redis: `SET refresh:<id> <família> EX <ttl>`; família revogada com uma chave própria.
- Cookie do refresh: `httpOnly`, `secure`, `sameSite=strict`, `path=/auth/refresh`.
- Redirect URI no Google Cloud Console: `http://localhost:3000/auth/google/callback`.
- Limite de tentativas: `@fastify/rate-limit` só nas rotas de auth.

**Segurança:** API2 (autenticação quebrada), API4 (consumo sem limite), API5 (autorização por função).

**Pronto quando:**
- [ ] login real com Google em localhost
- [ ] testes 1–10 verdes
- [ ] `jwks.json` servindo com `kid`
- [ ] STRIDE do identity em `docs/ameacas/`

### E3 · catalog + orders: domínio, estados e dados por módulo · 12 h · semana 2

**Conceito:** o agregado `Order` protege as regras: ninguém muda o status por fora. Os estados viram uma máquina com transições permitidas. *Value objects* (`Money`, `Coordinates`) carregam significado no tipo. O mapper isola o Kysely do domínio. Outbox: o evento é gravado na mesma transação do pedido, senão acontece de salvar e não publicar, ou publicar e não salvar.

**Exemplo resolvido (Claude):** *value object* `Money` (centavos, soma, multiplicação por quantidade, sem `float`) com testes + a transição `PAID → ACCEPTED`.

**Sua tarefa:** `Coordinates` na mesma forma; as outras transições; `OrderRepositoryPg` com mapper; migrações dos schemas `catalog` e `orders` com seus usuários; `POST /orders` e `GET /orders/:id`. Tabela STRIDE do orders, na forma da do identity.

**Testes em ordem:**
1. `Coordinates` fora de −90..90 / −180..180 → erro de domínio; igualdade por valor.
2. `Order` nasce `PLACED`, com total = soma dos itens.
3. `PLACED → PAID → ACCEPTED → READY`; `PLACED → READY` lança erro.
4. `REJECTED` só a partir de `PAID`; `CANCELED` nunca depois de `DELIVERED`.
5. Cada transição deixa um evento de domínio pendente (`order.accepted.v1`…).
6. (integração) Salvar grava pedido + outbox na mesma transação: erro no outbox → pedido não fica salvo.
7. (integração) O usuário `orders_app` não consegue `SELECT` em `catalog.restaurants`.
8. (API) Cliente A busca o pedido do cliente B → 404.
9. (API) Body de `POST /orders` com `status`, `total` ou `price` → 400.

**Dicas:**
- O preço vem do catalog, pela API pública do módulo, nunca do body.
- `GRANT USAGE ON SCHEMA orders TO orders_app;` e nada no schema `catalog`.
- Kysely: `db.transaction().execute(async (trx) => { ... })`.
- Fastify: JSON Schema no body com `additionalProperties: false`.
- 404 em vez de 403: não revela que o pedido existe.
- `@fastify/helmet` e `@fastify/cors` (só a origem da central).

**Segurança:** API1 (BOLA), API3 (autorização por propriedade), API8 (configuração).

**Pronto quando:**
- [ ] testes 1–9 verdes
- [ ] `pnpm arch` verde (orders só usa `catalog/index.ts`)
- [ ] STRIDE do orders em `docs/ameacas/`

### E4 · Outbox, RabbitMQ e BullMQ · 10 h · semana 3

**Conceito:** o *relay* lê o outbox e publica (como um worker que esvazia uma caixa de saída). A entrega é "pelo menos uma vez", então o consumidor precisa ser idempotente. *Publisher confirms*: o RabbitMQ confirma que recebeu. DLQ: a mensagem que falhou N vezes vai para uma fila de quarentena e não trava as outras. Contrato versionado: o produtor valida de forma estrita, o consumidor ignora campos que não conhece (leitor tolerante). Job atrasado no BullMQ para timeout.

**Exemplo resolvido (Claude):** *relay* com `SELECT … FOR UPDATE SKIP LOCKED` + publicação num *confirm channel*, com teste de integração; esquema `order.accepted.v1` em `packages/contracts`.

**Sua tarefa:** consumidor idempotente (tabela `inbox` por módulo) + DLQ; esquema `order.placed.v1` na mesma forma; job "restaurante não respondeu em 5 min → cancela". ADR 0003 (outbox em vez de publicar direto).

**Testes em ordem:**
1. Rollback da transação → nada chega no RabbitMQ.
2. Dois *relays* juntos não publicam o mesmo evento duas vezes.
3. A mesma mensagem entregue 2× → efeito aplicado 1×.
4. Mensagem que não passa no esquema → DLQ, sem travar a fila.
5. Consumidor que lança erro 3× → DLQ (retry com atraso).
6. Pedido `PAID` sem aceite em 5 min → `CANCELED` + `order.canceled.v1` (no teste, atraso curto).
7. Restaurante aceita antes do timeout → job removido, nada acontece.

**Dicas:**
- Exchange `topic` `ifood.events`; *routing key* = nome do evento.
- `ch.prefetch(10)`, `noAck: false`; DLQ com o argumento `x-dead-letter-exchange` na fila.
- No consumidor: gravar o `message_id` na `inbox` e aplicar o efeito na MESMA transação.
- `jobId` determinístico (`timeout:restaurant:<orderId>`) para poder remover o job.
- Zod 4: `z.toJSONSchema()` gera o JSON Schema; o AsyncAPI sai dele.

**Segurança:** API9 (inventário): todo evento documentado e versionado.

**Pronto quando:**
- [ ] testes 1–7 verdes
- [ ] painel do RabbitMQ mostrando a DLQ com a mensagem inválida
- [ ] ADR 0003

### E5 · geo: APIs externas de localização · 8 h · semana 3

**Conceito:** camada anticorrupção: o adaptador traduz o JSON do provedor para o seu modelo, e nada do provedor passa daí. Timeout, retry e *circuit breaker* (um disjuntor: falhou demais, para de tentar por um tempo). Reserva automática (*fallback*). Cache de resposta externa com TTL. Respeitar a política de uso: o Nominatim público aceita no máximo 1 requisição por segundo, pede identificação e cache. Aviso: OSRM, GeoJSON e o `GEOADD` do Redis usam `lng,lat`; o Leaflet usa `lat,lng`. É conascência de posição esperando para virar bug.

**Exemplo resolvido (Claude):** `ViaCepAdapter` (porta `CepLookup`): timeout, tradução para o *value object* `Address`, erro de domínio `CepNotFound` quando o ViaCEP devolve `{"erro": true}`, testes com respostas gravadas.

**Sua tarefa:** `BrasilApiAdapter` na mesma forma; `FallbackCepLookup` com *circuit breaker*; `NominatimGeocoder` com cache e limitador; `OsrmRouteProvider` + container do OSRM com o recorte da sua cidade.

**Testes em ordem:**
1. BrasilAPI: CEP válido → `Address`; 404 → `CepNotFound`.
2. ViaCEP em timeout → a resposta vem do BrasilAPI.
3. 5 falhas seguidas abrem o circuito: a 6ª chamada nem tenta o ViaCEP.
4. Passado o tempo de espera, o circuito testa de novo e fecha se der certo.
5. Geocodificar o mesmo endereço 2× → 1 chamada ao Nominatim.
6. 10 geocodificações em paralelo → nunca mais de 1 por segundo.
7. (integração) OSRM: rota entre dois pontos da cidade → distância em metros e duração em segundos.
8. Nenhum tipo de provedor exportado por `geo/index.ts`.

**Dicas:**
- `AbortSignal.timeout(3000)` no `fetch`; respostas gravadas com `msw` (`setupServer` de `msw/node`).
- *Circuit breaker*: `opossum` ou à mão (estados fechado, aberto, meio-aberto).
- Cache: chave `geo:v1:<hash do endereço normalizado>`, TTL de 30 dias.
- BullMQ: `new Worker(fila, fn, { limiter: { max: 1, duration: 1000 } })`; `User-Agent` com nome do projeto e contato.
- OSRM: baixar `sudeste-latest.osm.pbf` da Geofabrik, recortar com `osmium extract -b <bbox>`, depois `osrm-extract -p /opt/car.lua`, `osrm-partition`, `osrm-customize`, `osrm-routed --algorithm mld`. Rota: `/route/v1/driving/{lng},{lat};{lng},{lat}?overview=full&geometries=geojson`.

**Segurança e LGPD:** API10 (consumo inseguro de APIs): validar a resposta do provedor com esquema antes de usar. Endereço é dado pessoal: não vai inteiro para o log.

**Pronto quando:**
- [ ] testes 1–8 verdes
- [ ] OSRM no compose respondendo
- [ ] entrada no diário sobre `lng,lat` × `lat,lng` e o teste que protege

### E6 · payments: fake e Mercado Pago · 12 h · semana 4

**Conceito:** a porta `PaymentGateway` é desenhada pelo seu domínio, não pela API do provedor. Webhook: o provedor chama você (um *callback* HTTP). A assinatura (HMAC) prova que veio dele; idempotência pelo id do evento; status que nunca regride (webhook fora de ordem); reconciliação: um job que compara o seu banco com o provedor; estorno.

**Exemplo resolvido (Claude):** `FakePaymentGateway` com cenários (aprova, recusa, timeout, webhook duplicado, webhook fora de ordem) + `describePaymentGatewayContract(criarGateway)`, a suíte de contrato da porta, verde para o fake.

**Sua tarefa:** `MercadoPagoGateway` passando na MESMA suíte (rodando contra o sandbox, no script `test:ext`); endpoint de webhook; estorno em `order.rejected.v1` e `order.canceled.v1`; job de reconciliação. STRIDE do payments.

**Testes em ordem:**
1. (contrato) Cobrança aprovada → id externo + status.
2. (contrato) Valor sempre em centavos na porta; o adaptador converte (o MP usa decimal).
3. Webhook com assinatura inválida → 401, nada muda.
4. Webhook duplicado → efeito 1×.
5. "approved" chegando depois de "refunded" não volta o status.
6. `order.rejected.v1` → estorno; falha do provedor → retry com espera crescente.
7. Provedor fora do ar: timeout de 5 s, circuito abre, pedido fica `PLACED` e o `POST /orders` não quebra.
8. Reconciliação acha pagamento aprovado no provedor que o banco não viu → corrige e registra.

**Dicas:**
- MP: validar o header `x-signature` (`ts` + `v1`, HMAC-SHA256 com a chave secreta do webhook), conforme a documentação; `X-Idempotency-Key` em toda criação de pagamento.
- `notification_url` vai em cada pagamento: aponte para o seu domínio fixo do ngrok.
- No webhook, use o corpo só como aviso: busque o status do pagamento na API do provedor.

**Segurança:** API10 (consumo inseguro de APIs), API6 (fluxo de negócio sensível: pagamento).

**Pronto quando:**
- [ ] testes 1–8 verdes; contrato verde para fake e MP
- [ ] pagamento no sandbox via ngrok leva o pedido para `PAID`
- [ ] recusa do restaurante gera estorno no sandbox

### E7 · dispatch: oferta em cascata · 12 h · semanas 4–5

**Conceito:** Redis GEO é um índice espacial ("quem está num raio de 3 km"). Lock com `SET NX PX` é um cadeado com validade. A corrida entre "aceitou" e "expirou" se resolve com um script Lua, que o Redis executa inteiro sem intercalar nada. O timeout vira um job atrasado, e a cascata passa a oferta para o próximo da lista.

**Exemplo resolvido (Claude):** `findCandidates(coordenadasDoRestaurante, raioKm)` com `GEOSEARCH`, excluindo quem está ocupado, com teste de integração.

**Sua tarefa:** lock, oferta, timeout, aceitar/recusar, cascata e raio crescente; consumir `order.accepted.v1`; publicar `courier.assigned.v1` e `dispatch.failed.v1`. ADR 0004 (cascata em vez de lote).

**Testes em ordem:**
1. O candidato mais perto recebe a oferta primeiro.
2. Entregador com oferta aberta não recebe outra.
3. Recusou → o próximo da lista recebe.
4. 30 s sem resposta → o próximo da lista recebe.
5. Aceitou → `courier.assigned.v1`; o entregador sai da lista de livres.
6. Aceite e timeout no mesmo instante → exatamente um vence (rodar 100×).
7. Dois pedidos e um único entregador livre → só um fica com ele; o outro segue a cascata.
8. Ninguém aceita → raio 3 → 5 → 8 km; esgotou → `dispatch.failed.v1`.
9. Entregador tenta aceitar uma oferta que não é dele → 403.

**Dicas:**
- `GEOADD couriers:free <lng> <lat> <id>` (lng primeiro!); `GEOSEARCH couriers:free FROMLONLAT <lng> <lat> BYRADIUS 3 km ASC COUNT 10`.
- Lock: `SET courier:<id>:offer <orderId> NX PX 35000`.
- Aceite atômico: um script Lua que confere se a oferta ainda é desse pedido, apaga a oferta e tira o entregador de `couriers:free`.
- BullMQ: `delay: 30_000`, `jobId: offer:<orderId>:<courierId>`.
- Vitest: `test('…', { repeats: 100 }, fn)` para o teste 6.
- As posições chegam por um handler `onCourierLocation`. Nesta etapa quem chama são os testes; na E8, um evento.

**Segurança:** API1 (BOLA na oferta), API6 (fluxo sensível: aceitar corrida).

**Pronto quando:**
- [ ] testes 1–9 verdes; o 6 verde 100× seguidas
- [ ] ADR 0004
- [ ] entrada no diário: conascência de tempo no aceite

### E8 · tracking: rastreio ao vivo · 8 h · semana 5

**Conceito:** conexões abertas (WebSocket). Último estado no Redis (rápido, volátil) e histórico no Mongo (*time series* com expiração). Cada instância só conhece os próprios sockets, então o pub/sub do Redis espalha as posições entre instâncias. Limitar a taxa de eventos.

**Exemplo resolvido (Claude):** `POST /couriers/me/location` (valida e grava o último estado no Redis, com TTL de presença) + teste.

**Sua tarefa:** histórico no Mongo; WebSocket `/ws` autenticado por JWT, com um canal por pedido; pub/sub; `courier.location_updated.v1` limitado a 1 a cada 10 s por entregador, alimentando o dispatch. ADR 0005: como o dispatch sabe onde estão os entregadores (evento, chamada síncrona ou Redis compartilhado; o acoplamento de cada opção).

**Testes em ordem:**
1. Posição com coordenada inválida → 400.
2. Entregador sem mandar posição há 30 s some da lista de livres.
3. Histórico gravado no Mongo, e a coleção tem expiração configurada.
4. Cliente conecta no WS com JWT, assina o próprio pedido e recebe a posição do entregador.
5. Cliente tenta assinar o pedido de outro → recusado.
6. Duas instâncias da api: posição recebida na A chega ao cliente conectado na B.
7. 20 posições em 10 s → 1 evento `courier.location_updated.v1`.

**Dicas:**
- `@fastify/websocket`. Token na primeira mensagem, não na query string (a query vai para o log).
- Mongo: coleção `courier_positions` com `timeseries: { timeField: 'at', metaField: 'courierId' }` e `expireAfterSeconds`. O monitor de expiração roda a cada ~60 s, então no teste confira a configuração e não espere a deleção.
- Redis: `SET courier:<id>:pos … EX 30` e `PUBLISH order:<id>:pos …`.

**Segurança e LGPD:** API1 (BOLA no WebSocket). Localização do entregador é dado pessoal: histórico por 7 dias e nunca no log.

**Pronto quando:**
- [ ] testes 1–7 verdes
- [ ] o dispatch recebe as posições pelo evento
- [ ] ADR 0005; STRIDE do tracking

### E9 · Simulador e central de operações · 10 h · semanas 5–6

**Conceito:** gerador de carga com regra de negócio (um k6 que se comporta como gente). Curva de pico. React consumindo WebSocket com reconexão. Mapa com Leaflet.

**Exemplo resolvido (Claude):** bot de restaurante (aceita 90%, demora de 1 a 4 min, recusa 10%), com teste usando relógio falso.

**Sua tarefa:** bot de cliente (curva das 19h às 21h comprimida: 1 h simulada = 5 min reais) e bot de entregador (pede a rota ao OSRM, anda ponto a ponto, manda GPS a cada 3 s, aceita 80% das ofertas, marca retirada e entrega). Central em React: mapa com entregadores livres e ocupados, pedidos por status, alerta de `dispatch.failed`. Telas mínimas: fazer pedido, aceitar pedido, aceitar corrida.

**Testes e verificações em ordem:**
1. Bot de entregador chega ao destino em tempo ≈ duração do OSRM ÷ fator de aceleração.
2. Bot de cliente gera pedidos por minuto seguindo a curva.
3. `pnpm sim` com 50 entregadores e 200 pedidos em 10 min: ciclo completo de `PLACED` a `DELIVERED`, sem intervenção.
4. A central mostra a mudança de status em menos de 2 s.

**Dicas:** os bots usam os adaptadores fake (identity e payment) pela flag de desenvolvimento. `react-leaflet`; lembre que o Leaflet usa `[lat, lng]`. Reconexão do WebSocket com espera crescente. Respeite a política de uso dos tiles do OpenStreetMap (sem recarregar o mapa sem necessidade).

**Pronto quando:**
- [ ] verificações 1–4
- [ ] central com o mapa ao vivo

### E10 · Observabilidade: métricas, logs e traces · 10 h · semana 6

**Conceito:** os três sinais. OpenTelemetry é um padrão único para instrumentar e mandar para qualquer destino. O `trace_id` viaja no header HTTP e precisa viajar também no header da mensagem e nos dados do job. RED: taxa, erros e duração. SLO: a meta (ex.: p99 do `POST /orders` abaixo de 300 ms). Alerta só para o que exige ação.

**Exemplo resolvido (Claude):** `packages/observability` (SDK do OpenTelemetry + pino com `trace_id`) e a propagação manual no RabbitMQ (`propagation.inject` ao publicar, `propagation.extract` ao consumir), com teste provando que o consumidor continua o mesmo trace.

**Sua tarefa:** a mesma propagação no BullMQ (contexto no `data` do job); Alloy coletando os logs dos containers e recebendo OTLP; Prometheus, Loki, Tempo e Grafana no compose; dashboards; 2 alertas.

**Verificações em ordem:**
1. (teste) O job do BullMQ aparece no mesmo trace do request que o criou.
2. No Grafana: request lento → log com `trace_id` → trace no Tempo atravessando api → RabbitMQ → consumidor.
3. Dashboards: RED por rota, lag das filas, pool do Postgres, hit rate do cache do geo, pedidos por minuto, tempo até o entregador aceitar.
4. Alertas (p99 do `POST /orders` > 300 ms por 5 min; mensagem na DLQ) disparados de propósito e chegando no Telegram ou Discord.
5. (teste) O `redact` do pino esconde token, endereço e coordenadas.

**Dicas:** se fizer a propagação manual, desligue a instrumentação automática do amqplib (senão os spans saem duplicados). O Promtail chegou ao fim da vida em março de 2026: use o Grafana Alloy. Loki e Tempo em modo monolítico, com limite de memória.

**Segurança e LGPD:** alerta de pico de 401/403 (força bruta ou varredura de BOLA); logs sem dado pessoal.

**Pronto quando:**
- [ ] verificações 1–5
- [ ] prints dos dashboards no PR

### E11 · Deploy: VPS, Swarm, Traefik e CI/CD completo · 12 h · semana 7

**Conceito:** o Swarm é um compose com réplicas, *rolling update*, *secrets* e *healthcheck*. O Traefik lê as labels dos serviços e passa a rotear sozinho. *Rolling update* `start-first`: sobe o novo antes de derrubar o velho. A migração roda antes do deploy e precisa ser compatível com a versão anterior (*expand/contract*). Rollback automático. Imagens multi-stage. Painéis só por VPN.

**Exemplo resolvido (Claude):** Dockerfile multi-stage da api (só dependências de produção, usuário não-root, `HEALTHCHECK`).

**Sua tarefa:** Dockerfile do workers e da web na mesma forma; `infra/stack.yml`; workflow `deploy.yml`; checklist da seção 7; VPN para os painéis; ngrok na VPS.

**Verificações em ordem:**
1. Checklist da seção 7 completo (`ss -tlnp` na VPS sem banco escutando para fora).
2. Merge na `main` → deploy automático em menos de 10 min.
3. k6 rodando durante um deploy: 0 erros.
4. Imagem quebrada de propósito → smoke test falha → rollback automático.
5. Migração *expand* aplicada com a versão antiga ainda rodando, sem erro.
6. Grafana, painel do RabbitMQ e central acessíveis só pela VPN.

**Dicas:**
- `pnpm --filter api deploy --prod <pasta>` gera uma pasta só com o necessário (confira na doc do pnpm a flag que a sua versão exige).
- Stack: `deploy.update_config` com `order: start-first` e `failure_action: rollback`; `deploy.resources.limits`; `secrets:` lidos de `/run/secrets/…`.
- Traefik v3 com `providers.swarm`; labels em `deploy.labels`.
- GHCR: `docker/login-action` + `docker/build-push-action`, tag = SHA do commit; migração com `docker run --rm` da imagem nova antes do `docker stack deploy`.
- Deploy por SSH com chave dedicada guardada nos secrets do GitHub.
- Sem domínio: o ngrok na VPS vira a porta HTTPS pública (webhooks e callback do Google em produção). O plano gratuito tem limite de endpoints; enquanto a VPS usa o domínio fixo, no dev use localhost (Google), `stripe listen` (Stripe) e um túnel temporário (MP).

**Pronto quando:**
- [ ] verificações 1–6
- [ ] README com "como fazer deploy" e "como fazer rollback na mão"

### E12 · Extrair o dispatch-svc · 10 h · depois das férias

**Conceito:** extração por estrangulamento. Se as fronteiras foram respeitadas, extrair é mudar o deploy, não o código. Onde precisar mudar código, achou acoplamento escondido: registre no diário. O serviço valida o JWT sozinho pela JWKS e guarda a própria cópia da localização dos restaurantes, atualizada por evento.

**Exemplo resolvido (Claude):** `apps/dispatch-svc` com o bootstrap mínimo do Fastify + validação de JWT com `createRemoteJWKSet`, com teste.

**Sua tarefa:** mover o módulo; schema `dispatch` com connection string própria; cópia local dos restaurantes via `restaurant.location_changed.v1`; tirar o dispatch da api; serviço no stack e no pipeline; medir o acoplamento antes e depois. ADR 0006.

**Verificações em ordem:**
1. `pnpm arch`: nada na api importa dispatch.
2. Com a api parada, o dispatch-svc continua validando tokens.
3. dispatch-svc derrubado: pedidos continuam sendo criados e pagos; quando ele volta, processa o que acumulou e nada se perde.
4. Restaurante muda de endereço → a cópia no dispatch atualiza.
5. O trace atravessa api → RabbitMQ → dispatch-svc.
6. Duas réplicas do dispatch-svc: nenhum entregador recebe duas ofertas (o lock está no Redis, não na memória).

**Dicas:** compare o grafo de dependências antes e depois (`depcruise --output-type dot`). Instabilidade por módulo: I = Ce ÷ (Ca + Ce), ou seja, dependências que saem ÷ total de dependências.

**Pronto quando:**
- [ ] verificações 1–6
- [ ] ADR 0006 (o que mudou e o que doeu)

### E13 · Carga, gargalos e cache · 6 h

**Conceito:** teste de carga com cenário. O gargalo se acha pelo dado, não pelo palpite. *Cache-aside* com invalidação por evento. Pool de conexões. Índice.

**Exemplo resolvido (Claude):** cenário k6 do pico (`ramping-arrival-rate` até a taxa alvo) + leitura guiada do primeiro gargalo no Grafana.

**Sua tarefa:** corrigir 2 gargalos com evidência (antes e depois no Grafana), um deles com cache do cardápio no Redis, invalidado por `catalog.menu_changed.v1`. Fazer o SLO bater no pico.

**Verificações em ordem:**
1. Linha de base registrada no PR (req/s, p99, erros).
2. Gargalo 1: causa provada (trace, `EXPLAIN` ou métrica) e corrigida.
3. Cardápio servido do cache; mudança no cardápio invalida em menos de 1 s (teste).
4. Gargalo 2 corrigido.
5. p99 do `POST /orders` abaixo de 300 ms no pico.

**Dicas:** `EXPLAIN (ANALYZE, BUFFERS)`, extensão `pg_stat_statements`, pool do `pg` × `max_connections` do Postgres.

**Pronto quando:**
- [ ] verificações 1–5
- [ ] relatório curto em `docs/carga.md`

### E14 · Stripe: o segundo adaptador de pagamento · 7 h

**Conceito:** o segundo adaptador é o teste de verdade da porta. Se ela herdou algo do Mercado Pago (formato do valor, nome dos status, forma do webhook), aparece aqui.

**Exemplo resolvido:** não há um novo. O par já está feito: o fake (Claude) e o Mercado Pago (você). Agora você faz o terceiro sozinho, com a mesma suíte de contrato.

**Testes em ordem:**
1. Suíte `describePaymentGatewayContract` verde para o Stripe.
2. Webhook com `Stripe-Signature` inválido → 401.
3. Trocar de provedor é trocar uma variável de ambiente.

**Dicas:** o Stripe trabalha na menor unidade da moeda (centavos); `stripe listen --forward-to localhost:3000/webhooks/stripe` no dev.

**Pronto quando:**
- [ ] testes 1–3 verdes
- [ ] entrada no diário: o que vazou da porta (se vazou) e como foi corrigido

### E15 · Pact: contratos entre serviços · 5 h

**Conceito:** contrato guiado pelo consumidor: o consumidor descreve o que espera da mensagem, e o produtor roda essa expectativa no próprio CI.

**Exemplo resolvido (Claude):** contrato de `order.accepted.v1` (consumidor: dispatch-svc; produtor: api).

**Sua tarefa:** contrato de `courier.assigned.v1` (consumidor: api; produtor: dispatch-svc) na mesma forma, e o job no CI.

**Verificações em ordem:**
1. Remover um campo que o consumidor usa → CI do produtor fica vermelho.
2. Adicionar um campo novo → continua verde (leitor tolerante).
3. Renomear um campo → vermelho; resolver publicando a v2 junto com a v1.

**Dicas:** Pact JS com contratos de mensagem assíncrona; os arquivos de contrato ficam no próprio repo (é monorepo, não precisa de Pact Broker).

**Pronto quando:**
- [ ] verificações 1–3

### E16 · Extrair o tracking-svc · 6 h

**Conceito:** o mesmo método da E12. A diferença é que há conexões WebSocket abertas: o deploy precisa parar de aceitar conexões novas, avisar os clientes e esperar (*graceful shutdown*). Não precisa de sessão fixa no Traefik, porque o pub/sub do Redis já espalha as posições.

**Exemplo resolvido:** não há um novo. Repete a forma da E12, que você já fez.

**Verificações em ordem:**
1. Nada na api importa tracking.
2. Deploy do tracking-svc com 500 sockets abertos (k6): os clientes reconectam sozinhos e nenhuma posição se perde no histórico.
3. O Traefik roteia `/ws` para o tracking-svc.

**Pronto quando:**
- [ ] verificações 1–3
- [ ] ADR 0007

---

## 5. Quadro de progresso

Situação: ⬜ a fazer · 🟡 em andamento · ✅ pronta (com a data)

| # | Etapa | Horas | Semana | Situação |
|---|---|---|---|---|
| E0 | Fundação do monorepo | 6 | 1 | ✅ 25/12/2026 |
| E1 | Acoplamento, conascência e coesão | 5 | 1 | ⬜ |
| E2 | identity: Google + JWT | 10 | 1–2 | ⬜ |
| E3 | catalog + orders | 12 | 2 | ⬜ |
| E4 | Outbox, RabbitMQ e BullMQ | 10 | 3 | ⬜ |
| E5 | geo: APIs de localização | 8 | 3 | ⬜ |
| E6 | payments: fake + Mercado Pago | 12 | 4 | ⬜ |
| E7 | dispatch: oferta em cascata | 12 | 4–5 | ⬜ |
| E8 | tracking: rastreio ao vivo | 8 | 5 | ⬜ |
| E9 | Simulador e central | 10 | 5–6 | ⬜ |
| E10 | Observabilidade | 10 | 6 | ⬜ |
| E11 | Deploy: Swarm, Traefik, CI/CD | 12 | 7 | ⬜ |
| E12 | Extrair dispatch-svc | 10 | depois | ⬜ |
| E13 | Carga, gargalos e cache | 6 | depois | ⬜ |
| E14 | Stripe | 7 | depois | ⬜ |
| E15 | Pact | 5 | depois | ⬜ |
| E16 | Extrair tracking-svc | 6 | depois | ⬜ |
| | **Total** | **149** | | |

---

## 6. Trilha de segurança

### OWASP API Security Top 10 (2023) por etapa

| Risco | Onde aparece | Etapa |
|---|---|---|
| API1 · BOLA (acesso a objeto de outro) | pedido de outro cliente; oferta de outro entregador; canal do WebSocket | E3, E7, E8 |
| API2 · Autenticação quebrada | refresh com reuso, `alg: none`, `state` do OIDC | E2 |
| API3 · Autorização por propriedade | body com `status`, `total` ou `price` | E3 |
| API4 · Consumo sem limite | limite de taxa no login; limitador do Nominatim | E2, E5 |
| API5 · Autorização por função | rota de operador com token de cliente | E2 |
| API6 · Fluxos de negócio sensíveis | pagamento; aceitar corrida | E6, E7 |
| API8 · Configuração | helmet, CORS, fake desligado em produção | E2, E3 |
| API9 · Inventário | eventos versionados e documentados (AsyncAPI) | E4 |
| API10 · Consumo inseguro de APIs | resposta de provedor validada; webhook confirmado na API do provedor | E5, E6 |

API7 (SSRF) fica de fora: o sistema só chama hosts fixos, nunca uma URL vinda do usuário.

### Modelagem de ameaças (STRIDE)

Uma tabela por módulo em `docs/ameacas/<módulo>.md`: ameaça → categoria STRIDE → teste que pega → status. A do identity é do Claude (E2); orders (E3), payments (E6), dispatch (E7) e tracking (E8) são suas.

### LGPD no projeto

| Dado pessoal | Onde | Cuidado | Etapa |
|---|---|---|---|
| Nome e e-mail | identity | só o que o Google devolve e o sistema usa | E2 |
| Endereço do cliente | orders, geo | fora dos logs; cache com chave em hash | E5, E10 |
| Localização do entregador | tracking | histórico por 7 dias; fora dos logs | E8, E10 |
| Pagamento | payments | nada de cartão no sistema; só o id externo | E6 |

---

## 7. Checklist mínimo do servidor

Não é trilha de estudo. É só para não expor nada na internet.

- [ ] Usuário próprio com sudo; login de root por SSH desligado
- [ ] SSH só com chave (`PasswordAuthentication no`)
- [ ] Firewall (ufw) liberando só SSH, 80 e 443
- [ ] Nenhum banco, fila ou painel com `ports:` no stack: o Docker publica portas por cima do ufw. Conferir com `ss -tlnp`
- [ ] Atualizações automáticas de segurança (`unattended-upgrades`)
- [ ] Backup diário do Postgres para fora da VPS, com um restore testado
- [ ] Grafana, painel do RabbitMQ e dashboard do Traefik só pela VPN (Tailscale ou WireGuard)

---

## 8. Referências

**Arquitetura e acoplamento**
- Vlad Khononov, *Balancing Coupling in Software Design* (Addison-Wesley, 2024)
- Mark Richards e Neal Ford, *Fundamentals of Software Architecture* (parte sobre modularidade e conascência)
- https://connascence.io
- Alistair Cockburn, *Hexagonal Architecture*: https://alistair.cockburn.us/hexagonal-architecture/
- Outbox: https://microservices.io/patterns/data/transactional-outbox.html

**Segurança**
- OWASP API Security Top 10 (2023): https://owasp.org/API-Security/

**Ferramentas** (documentação oficial)
- dependency-cruiser: https://github.com/sverweij/dependency-cruiser
- Kysely: https://kysely.dev
- openid-client: https://github.com/panva/openid-client · jose: https://github.com/panva/jose
- BullMQ: https://docs.bullmq.io · RabbitMQ: https://www.rabbitmq.com/tutorials
- Nominatim (política de uso): https://operations.osmfoundation.org/policies/nominatim/
- OSRM: https://project-osrm.org · Recortes OSM: https://download.geofabrik.de/south-america/brazil.html
- Mercado Pago: https://www.mercadopago.com.br/developers · Stripe webhooks: https://docs.stripe.com/webhooks
- OpenTelemetry JS: https://opentelemetry.io/docs/languages/js/ · Grafana Alloy: https://grafana.com/docs/alloy/latest/
- Traefik: https://doc.traefik.io/traefik/ · Pact: https://docs.pact.io · k6: https://grafana.com/docs/k6/latest/

**Diagrama da arquitetura:** https://claude.ai/artifact/YSgn5RWsnFVF443YNxj6h7
