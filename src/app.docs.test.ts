import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createTestDependencies } from './test/dependencies.js';

describe('API docs', () => {
  let app: FastifyInstance;
  let closeDatabase: () => void;

  const spec = async () => {
    const response = await app.inject({ method: 'GET', url: '/openapi.json' });
    expect(response.statusCode).toBe(200);
    return response.json();
  };

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  const start = async () => {
    const { close, ...dependencies } = await createTestDependencies();
    closeDatabase = close;
    app = buildApp(dependencies);
  };

  it('serves an OpenAPI document without a session', async () => {
    await start();

    const doc = await spec();

    expect(doc.openapi).toMatch(/^3\./);
    expect(doc.info.title).toBe('Todo list API');
  });

  it('describes the routes from their schemas', async () => {
    await start();

    const { paths } = await spec();

    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining([
        '/todos',
        '/todos/{id}',
        '/todos/history',
        '/labels',
        '/auth/login',
        '/me',
        '/priorities',
      ]),
    );
    expect(paths['/todos'].post.requestBody.content['application/json'].schema.properties).toHaveProperty('title');
  });

  it('does not list itself', async () => {
    await start();

    expect((await spec()).paths).not.toHaveProperty('/openapi.json');
  });

  it('says how to authenticate: the session cookie', async () => {
    await start();

    const { components } = await spec();

    expect(components.securitySchemes.session).toEqual({ type: 'apiKey', in: 'cookie', name: 'sid' });
  });
});
