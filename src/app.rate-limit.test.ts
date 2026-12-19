import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { RATE_LIMITERS } from './config.js';
import { createTestDependencies } from './test/dependencies.js';
import type { TestMailbox } from './test/mailbox.js';

const UI = 'https://app.example.com';

const account = {
  email: 'ada@example.com',
  username: 'ada',
  firstName: 'Ada',
  lastName: 'Lovelace',
  password: 'correct horse battery staple',
};

// The same behaviour is required of both implementations
describe.each(RATE_LIMITERS)('rate limiting (%s limiter)', (rateLimiter) => {
  let app: FastifyInstance;
  let mailbox: TestMailbox;
  let closeDatabase: () => void;

  beforeEach(async () => {
    const { close, ...repositories } = await createTestDependencies();
    closeDatabase = close;
    mailbox = repositories.emailSender;
    app = buildApp(repositories, { rateLimiter, allowedOrigins: [UI] });
  });

  afterEach(async () => {
    await app.close();
    closeDatabase();
  });

  const login = (password: string, remoteAddress = '203.0.113.1') =>
    app.inject({ method: 'POST', url: '/auth/login', payload: { email: account.email, password }, remoteAddress });

  const expectTooMany = (res: Awaited<ReturnType<typeof login>>, maxWaitSeconds: number) => {
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: 'Too many requests, try again later', code: 'request.rate_limited' });
    const retryAfter = Number(res.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(maxWaitSeconds);
  };

  describe('login: 10 attempts per 15 minutes per IP', () => {
    beforeEach(async () => {
      await app.inject({ method: 'POST', url: '/auth/signup', payload: account });
      const token = mailbox.lastToken(account.email);
      await app.inject({ method: 'POST', url: '/auth/verify-email', payload: { token } });
    });

    it('allows 10 attempts and rejects the 11th with 429 and Retry-After', async () => {
      for (let i = 0; i < 10; i++) expect((await login('wrong password')).statusCode).toBe(401);
      expectTooMany(await login('wrong password'), 15 * 60);
    });

    it('blocks before the route runs: the right password gets no session once the limit is reached', async () => {
      for (let i = 0; i < 10; i++) await login('wrong password');
      const res = await login(account.password);
      expect(res.statusCode).toBe(429);
      expect(res.cookies).toHaveLength(0);
    });

    it('limits each IP separately', async () => {
      for (let i = 0; i < 10; i++) await login('wrong password', '203.0.113.1');
      expect((await login(account.password, '198.51.100.7')).statusCode).toBe(200);
    });
  });

  describe('signup: 5 attempts per hour per IP', () => {
    it('allows 5 signups and rejects the 6th', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/auth/signup',
          payload: { ...account, email: `u${i}@example.com`, username: `user${i}` },
        });
        expect(res.statusCode).toBe(202);
      }
      const sixth = await app.inject({
        method: 'POST',
        url: '/auth/signup',
        payload: { ...account, email: 'u5@example.com', username: 'user5' },
      });
      expectTooMany(sixth, 60 * 60);
    });
  });

  // It sends email, so without a limit it could flood someone's inbox
  describe('resend verification: 3 attempts per hour per IP', () => {
    it('allows 3 requests and rejects the 4th', async () => {
      const resend = () =>
        app.inject({ method: 'POST', url: '/auth/resend-verification', payload: { email: account.email } });
      for (let i = 0; i < 3; i++) expect((await resend()).statusCode).toBe(202);
      expectTooMany(await resend(), 60 * 60);
    });
  });

  describe('forgot password: 3 attempts per hour per IP', () => {
    it('allows 3 requests and rejects the 4th', async () => {
      const forgot = () =>
        app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: account.email } });
      for (let i = 0; i < 3; i++) expect((await forgot()).statusCode).toBe(202);
      expectTooMany(await forgot(), 60 * 60);
    });
  });

  it('does not limit other routes below the overall limit', async () => {
    for (let i = 0; i < 30; i++) {
      expect((await app.inject({ method: 'GET', url: '/priorities' })).statusCode).toBe(200);
    }
  });

  // A blunt cap on any one client, whatever it asks for: nothing here is meant to be hit by real use
  describe('overall: 600 requests per minute per IP, across all routes', () => {
    const get = (url: string, remoteAddress = '203.0.113.1') =>
      app.inject({ method: 'GET', url, remoteAddress, headers: { origin: UI } });

    /** 600 requests, half of them to a route that does not exist, which count like any other. */
    const useUpTheLimit = async (remoteAddress?: string) => {
      for (let i = 0; i < 300; i++) {
        await get('/priorities', remoteAddress);
        await get('/nowhere', remoteAddress);
      }
    };

    it('allows 600 requests and rejects the 601st with 429 and Retry-After', async () => {
      await useUpTheLimit();

      expectTooMany(await get('/priorities'), 60);
    });

    it('rejects before anything else runs, so an unauthenticated flood never reaches the session lookup', async () => {
      await useUpTheLimit();

      const res = await get('/todos');

      expect(res.statusCode).toBe(429);
    });

    it('counts the requests that have a limit of their own too', async () => {
      for (let i = 0; i < 600; i++) {
        await app.inject({
          method: 'POST',
          url: '/auth/forgot-password',
          payload: { email: 'a@b.c' },
          remoteAddress: '203.0.113.1',
        });
      }

      expectTooMany(await get('/priorities'), 60);
    });

    it('limits each IP separately', async () => {
      await useUpTheLimit('203.0.113.1');

      expect((await get('/priorities', '198.51.100.7')).statusCode).toBe(200);
    });

    it('never blocks the health and readiness probes', async () => {
      await useUpTheLimit();

      expect((await get('/health')).statusCode).toBe(200);
      expect((await get('/ready')).statusCode).toBe(200);
      expect((await get('/priorities')).statusCode).toBe(429);
    });

    it('answers with the security and CORS headers, so a UI can read it', async () => {
      await useUpTheLimit();

      const { headers } = await get('/priorities');

      expect(headers['access-control-allow-origin']).toBe(UI);
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['cache-control']).toBe('no-store');
    });
  });
});
