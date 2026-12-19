import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const TEN_MINUTES_SECONDS = 10 * 60;

/**
 * Response headers for a JSON API, and CORS for the UI origins that may use it.
 *
 * Nothing here is ever rendered, so the content security policy allows nothing and the API cannot be
 * framed. `Cache-Control: no-store` keeps per-user data out of shared caches, and applies to errors too.
 * `allowedOrigins` is the same list that lets a UI past the CSRF check; with none, CORS stays off and
 * browsers refuse cross-origin reads. Origins are matched exactly, and credentials are allowed because
 * sessions are cookies, so the answer is never a wildcard.
 */
export const setUpSecurity = (app: FastifyInstance, allowedOrigins: readonly string[]): void => {
  app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    // Only the host that sent it: subdomains may run other things, over plain HTTP
    strictTransportSecurity: { maxAge: ONE_YEAR_SECONDS, includeSubDomains: false },
    xFrameOptions: { action: 'deny' },
  });

  app.register(cors, {
    origin: allowedOrigins.length > 0 ? [...allowedOrigins] : false,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type'],
    maxAge: TEN_MINUTES_SECONDS,
  });

  app.addHook('onSend', async (_req, reply) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });
};
