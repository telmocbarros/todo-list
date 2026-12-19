import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setUpErrorResponses } from '../error-handler.js';
import { registerHealthRoutes } from './health.controller.js';
import type { IHealthRepository } from './health.repository.js';

describe('health routes', () => {
  let app: FastifyInstance;

  const start = (ping: IHealthRepository['ping'], timeoutMs?: number) => {
    app = Fastify();
    setUpErrorResponses(app);
    registerHealthRoutes(app, { ping }, { timeoutMs });
    return app;
  };

  afterEach(() => app.close());

  describe('GET /health', () => {
    it('answers 200 without touching the database', async () => {
      const ping = vi.fn().mockRejectedValue(new Error('down'));

      const res = await start(ping).inject({ method: 'GET', url: '/health' });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: 'ok' });
      expect(ping).not.toHaveBeenCalled();
    });
  });

  describe('GET /ready', () => {
    it('answers 200 when the database answers', async () => {
      const res = await start(async () => {}).inject({ method: 'GET', url: '/ready' });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: 'ok' });
    });

    it('answers 503 when the database fails, without saying why', async () => {
      const ping = async () => {
        throw new Error('SQLITE_CORRUPT: /secret/path');
      };

      const res = await start(ping).inject({ method: 'GET', url: '/ready' });

      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: 'Service unavailable', code: 'server.unavailable' });
    });

    it('answers 503 when the database does not answer in time', async () => {
      const res = await start(() => new Promise(() => {}), 20).inject({ method: 'GET', url: '/ready' });

      expect(res.statusCode).toBe(503);
      expect(res.json().code).toBe('server.unavailable');
    });
  });
});
