import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type IAppOptions } from './app.js';
import { createTestDependencies } from './test/dependencies.js';

const UI = 'https://app.example.com';

describe('security headers and CORS', () => {
  let app: FastifyInstance;
  let closeDatabase: () => void;

  const start = async (options: IAppOptions = {}) => {
    const { close, ...dependencies } = await createTestDependencies();
    closeDatabase = close;
    app = buildApp(dependencies, options);
    return app;
  };

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  describe('security headers', () => {
    it('are set on every response, errors included', async () => {
      await start();

      for (const url of ['/health', '/todos', '/nowhere']) {
        const { headers } = await app.inject({ method: 'GET', url });

        expect(headers['x-content-type-options']).toBe('nosniff');
        expect(headers['content-security-policy']).toBe("default-src 'none';frame-ancestors 'none'");
        expect(headers['referrer-policy']).toBe('no-referrer');
        expect(headers['x-frame-options']).toBe('DENY');
        expect(headers['strict-transport-security']).toMatch(/^max-age=\d+$/);
        expect(headers['x-powered-by']).toBeUndefined();
      }
    });

    it('keep responses out of shared caches, which matters for per-user data', async () => {
      await start();

      for (const url of ['/priorities', '/todos', '/nowhere']) {
        expect((await app.inject({ method: 'GET', url })).headers['cache-control']).toBe('no-store');
      }
    });
  });

  describe('CORS', () => {
    const get = (origin: string, url = '/priorities') => app.inject({ method: 'GET', url, headers: { origin } });

    it('lets an allowed origin read responses, with cookies', async () => {
      await start({ allowedOrigins: [UI] });

      const { headers } = await get(UI);

      expect(headers['access-control-allow-origin']).toBe(UI);
      expect(headers['access-control-allow-credentials']).toBe('true');
      expect(headers.vary).toMatch(/Origin/i);
    });

    it('lets an allowed origin read error responses too, so the UI can show them', async () => {
      await start({ allowedOrigins: [UI] });

      const res = await get(UI, '/todos');

      expect(res.statusCode).toBe(401);
      expect(res.headers['access-control-allow-origin']).toBe(UI);
    });

    it('answers a preflight from an allowed origin', async () => {
      await start({ allowedOrigins: [UI] });

      const res = await app.inject({
        method: 'OPTIONS',
        url: '/todos/1',
        headers: {
          origin: UI,
          'access-control-request-method': 'PATCH',
          'access-control-request-headers': 'content-type',
        },
      });

      expect(res.statusCode).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe(UI);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(res.headers['access-control-allow-methods']).toMatch(/PATCH/);
      expect(res.headers['access-control-allow-headers']).toMatch(/content-type/i);
      expect(Number(res.headers['access-control-max-age'])).toBeGreaterThan(0);
    });

    it('gives other origins nothing, so the browser blocks them', async () => {
      await start({ allowedOrigins: [UI] });

      const read = await get('https://evil.example.com');
      const preflight = await app.inject({
        method: 'OPTIONS',
        url: '/todos',
        headers: { origin: 'https://evil.example.com', 'access-control-request-method': 'POST' },
      });

      expect(read.headers['access-control-allow-origin']).toBeUndefined();
      // Without allow-origin the browser refuses the request, whatever else is listed
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('is off when no origin is allowed', async () => {
      await start();

      const { headers } = await get(UI);

      expect(headers['access-control-allow-origin']).toBeUndefined();
      expect(headers['access-control-allow-credentials']).toBeUndefined();
    });

    it('never answers with a wildcard', async () => {
      await start({ allowedOrigins: [UI] });

      expect((await get('null')).headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});
