import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { as, signUpAndLogIn } from './test/auth.js';
import { createTestDependencies } from './test/dependencies.js';

describe('GET /todos/:id/events', () => {
  let app: FastifyInstance;
  let ada: ReturnType<typeof as>;
  let bob: ReturnType<typeof as>;
  let closeDatabase: () => void;

  beforeEach(async () => {
    const { close, ...dependencies } = await createTestDependencies();
    closeDatabase = close;
    app = buildApp(dependencies);
    ada = as(app, await signUpAndLogIn(app, dependencies.emailSender, 'ada'));
    bob = as(app, await signUpAndLogIn(app, dependencies.emailSender, 'bob'));
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  const create = async () => (await ada({ method: 'POST', url: '/todos', payload: { title: 'a' } })).json();

  it('returns the trail, even after the todo is deleted (200)', async () => {
    const { id } = await create();
    await ada({ method: 'DELETE', url: `/todos/${id}` });

    const res = await ada({ method: 'GET', url: `/todos/${id}/events` });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      items: [
        { todoId: id, type: 'created', payload: { todo: { title: 'a' } } },
        { todoId: id, type: 'deleted' },
      ],
      nextCursor: null,
    });
    expect(res.json().items[0]).not.toHaveProperty('userId');
  });

  it('pages with limit and cursor', async () => {
    const { id } = await create();
    await ada({ method: 'PATCH', url: `/todos/${id}`, payload: { title: 'b' } });
    const page = async (query: string) => (await ada({ method: 'GET', url: `/todos/${id}/events?${query}` })).json();

    const first = await page('limit=1');
    const second = await page(`limit=1&cursor=${first.nextCursor}`);

    expect(first.items.map((e: { type: string }) => e.type)).toEqual(['created']);
    expect(second.items.map((e: { type: string }) => e.type)).toEqual(['updated']);
    expect(second.nextCursor).toBeNull();
  });

  it.each(['limit=0', 'limit=101', 'cursor=<x>'])('rejects %s (400)', async (query) => {
    const { id } = await create();

    expect((await ada({ method: 'GET', url: `/todos/${id}/events?${query}` })).statusCode).toBe(400);
  });

  it("answers 404 for another user's todo", async () => {
    const { id } = await create();

    const res = await bob({ method: 'GET', url: `/todos/${id}/events` });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Todo not found', code: 'todo.not_found' });
  });

  it('requires a session (401)', async () => {
    const res = await app.inject({ method: 'GET', url: '/todos/any-id/events' });

    expect(res.statusCode).toBe(401);
  });
});
