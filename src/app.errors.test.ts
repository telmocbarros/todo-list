import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';
import { as, signUpAndLogIn } from './test/auth.js';
import { createTestDependencies } from './test/dependencies.js';

describe('error responses', () => {
  let app: FastifyInstance;
  let api: ReturnType<typeof as>;
  let dependencies: Awaited<ReturnType<typeof createTestDependencies>>;

  beforeEach(async () => {
    dependencies = await createTestDependencies();
    app = buildApp(dependencies);
    api = as(app, await signUpAndLogIn(app, dependencies.emailSender));
  });

  afterEach(async () => {
    await app.close();
    dependencies.close();
  });

  const json = { 'content-type': 'application/json' };

  it('have a message and a code', async () => {
    const res = await api({ method: 'GET', url: '/todos/nope' });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Todo not found', code: 'todo.not_found' });
  });

  it('include the parameters of the message', async () => {
    const res = await api({ method: 'PATCH', url: '/me/settings', payload: { timeZone: 'Mars/Base' } });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: 'Unknown time zone: Mars/Base',
      code: 'settings.unknown_time_zone',
      params: { timeZone: 'Mars/Base' },
    });
  });

  it('use the same shape when the schema rejects a request', async () => {
    const res = await api({ method: 'POST', url: '/todos', payload: {} });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: expect.stringContaining('title'), code: 'request.invalid' });
  });

  it('use the same shape for a body that is not valid JSON', async () => {
    const res = await api({ method: 'POST', url: '/todos', headers: json, payload: '{' });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: expect.any(String), code: 'request.invalid' });
  });

  it('name a body that is too large', async () => {
    const res = await api({ method: 'POST', url: '/todos', payload: { title: 'a'.repeat(2_000_000) } });

    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: expect.any(String), code: 'request.too_large' });
  });

  it('name an unsupported content type', async () => {
    const res = await api({ method: 'POST', url: '/todos', headers: { 'content-type': 'text/xml' }, payload: '<a/>' });

    expect(res.statusCode).toBe(415);
    expect(res.json()).toEqual({ error: expect.any(String), code: 'request.unsupported_media_type' });
  });

  it('use the same shape for an unknown route', async () => {
    const res = await api({ method: 'GET', url: '/nowhere' });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Route not found', code: 'request.route_not_found' });
  });

  it('hide the details of an unexpected failure', async () => {
    vi.spyOn(dependencies.todoRepository, 'findMany').mockRejectedValue(new Error('SQLITE_CORRUPT: secret path'));

    const res = await api({ method: 'GET', url: '/todos' });

    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'Internal server error', code: 'server.error' });
  });
});
