import { expect, test } from 'vitest';
import { buildApp } from './app.js';

test('GET /health responde 200', async () => {
  const app = buildApp();

  const resposta = await app.inject({ method: 'GET', url: '/health' });

  expect(resposta.statusCode).toBe(200);
  expect(resposta.json()).toEqual({ status: 'ok' });
});
