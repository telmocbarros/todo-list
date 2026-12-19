import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { as, signUpAndLogIn } from './test/auth.js';
import { createTestDependencies } from './test/dependencies.js';
import type { TestMailbox } from './test/mailbox.js';

const PT = { 'accept-language': 'pt-PT' };

describe('translated error messages', () => {
  let app: FastifyInstance;
  let mailbox: TestMailbox;
  let closeDatabase: () => void;

  const start = async () => {
    const { close, emailSender, ...dependencies } = await createTestDependencies();
    closeDatabase = close;
    mailbox = emailSender;
    app = buildApp({ ...dependencies, emailSender });
  };

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  it('answers in the language of Accept-Language, with the same code', async () => {
    await start();

    const english = await app.inject({ method: 'GET', url: '/todos' });
    const portuguese = await app.inject({ method: 'GET', url: '/todos', headers: PT });

    expect(english.json()).toEqual({ error: 'Authentication required', code: 'auth.required' });
    expect(portuguese.statusCode).toBe(401);
    expect(portuguese.json().code).toBe('auth.required');
    expect(portuguese.json().error).not.toBe('Authentication required');
  });

  it('fills the parameters into the translated message', async () => {
    await start();
    const user = as(app, await signUpAndLogIn(app, mailbox));
    await user({ method: 'POST', url: '/labels', payload: { name: 'Casa', color: '#ff0000' } });

    const res = await user({
      method: 'POST',
      url: '/labels',
      payload: { name: 'casa', color: '#00ff00' },
      headers: PT,
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('label.name_taken');
    expect(res.json().params).toEqual({ name: 'casa' });
    expect(res.json().error).toContain('casa');
    expect(res.json().error).not.toContain('already exists');
  });

  it('translates the messages that do not come from a service', async () => {
    await start();

    const unknownRoute = await app.inject({ method: 'GET', url: '/nowhere', headers: PT });

    expect(unknownRoute.json().code).toBe('request.route_not_found');
    expect(unknownRoute.json().error).not.toBe('Route not found');
  });

  it('falls back to English for a language it does not have', async () => {
    await start();

    const res = await app.inject({ method: 'GET', url: '/todos', headers: { 'accept-language': 'fr-FR' } });

    expect(res.json().error).toBe('Authentication required');
  });

  it('says which language it answered in, and that the answer depends on the request', async () => {
    await start();

    const portuguese = await app.inject({ method: 'GET', url: '/todos', headers: PT });
    const english = await app.inject({ method: 'GET', url: '/todos' });

    expect(portuguese.headers['content-language']).toBe('pt-PT');
    expect(english.headers['content-language']).toBe('en');
    expect(portuguese.headers.vary).toMatch(/accept-language/i);
  });

  it('leaves successful responses alone', async () => {
    await start();

    const res = await app.inject({ method: 'GET', url: '/priorities', headers: PT });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-language']).toBeUndefined();
  });
});
