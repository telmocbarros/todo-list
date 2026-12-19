import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { as, signUpAndLogIn } from './test/auth.js';
import { createTestDependencies } from './test/dependencies.js';

describe('settings API', () => {
  let app: FastifyInstance;
  let api: ReturnType<typeof as>;
  let closeDatabase: () => void;

  beforeEach(async () => {
    const { close, ...repositories } = await createTestDependencies();
    closeDatabase = close;
    app = buildApp(repositories);
    api = as(app, await signUpAndLogIn(app, repositories.emailSender));
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  const patch = (payload: object) => api({ method: 'PATCH', url: '/me/settings', payload });

  it('GET /me/settings returns the defaults for a new user', async () => {
    const res = await api({ method: 'GET', url: '/me/settings' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ language: 'en', timeZone: 'UTC', dateFormat: 'YYYY-MM-DD', timeFormat: '24h' });
  });

  it('PATCH /me/settings changes the given settings and returns them all', async () => {
    const res = await patch({ language: 'pt-PT', timeZone: 'Europe/Lisbon', dateFormat: 'DD/MM/YYYY' });
    expect(res.statusCode).toBe(200);
    const expected = { language: 'pt-PT', timeZone: 'Europe/Lisbon', dateFormat: 'DD/MM/YYYY', timeFormat: '24h' };
    expect(res.json()).toEqual(expected);
    expect((await api({ method: 'GET', url: '/me/settings' })).json()).toEqual(expected);
  });

  it('PATCH /me/settings rejects unknown values and an empty body (400)', async () => {
    const bad = [{ language: 'xx' }, { timeZone: 'Nowhere/Land' }, { dateFormat: 'D.M.Y' }, { timeFormat: '13h' }, {}];
    for (const payload of bad) {
      expect((await patch(payload)).statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it('PATCH /me/settings ignores unknown fields, like the rest of the API', async () => {
    const res = await patch({ timeFormat: '12h', colour: 'blue' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).not.toHaveProperty('colour');
  });

  it('needs a session (401)', async () => {
    expect((await app.inject({ method: 'GET', url: '/me/settings' })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'PATCH', url: '/me/settings', payload: { timeFormat: '12h' } })).statusCode,
    ).toBe(401);
  });
});
