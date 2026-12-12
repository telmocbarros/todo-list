import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';
import { as, signUpAndLogIn } from './test/auth.js';
import { createTestDependencies } from './test/dependencies.js';

describe('the outbox worker', () => {
  let stop = async () => {};

  afterEach(() => stop());

  it('records the events of a deleted label in the background', async () => {
    const { close, ...dependencies } = await createTestDependencies();
    const app = buildApp(dependencies, { outboxIntervalMs: 10 });
    stop = async () => {
      await app.close();
      close();
    };
    const api = as(app, await signUpAndLogIn(app, dependencies.emailSender));
    const post = async (url: string, payload: object) => (await api({ method: 'POST', url, payload })).json();
    const label = await post('/labels', { name: 'Work', color: '#000000' });
    const todo = await post('/todos', { title: 't', labelIds: [label.id] });

    expect((await api({ method: 'DELETE', url: `/labels/${label.id}` })).statusCode).toBe(204);

    await vi.waitFor(async () => {
      const res = await api({ method: 'GET', url: `/todos/${todo.id}/events` });
      expect(res.json().items).toHaveLength(2);
    });
  });
});
