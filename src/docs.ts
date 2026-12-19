import swagger from '@fastify/swagger';
import type { FastifyInstance } from 'fastify';

/**
 * Serves the API description as an OpenAPI document at `GET /openapi.json`, generated from the JSON
 * schemas the routes already declare, so it cannot drift from what the routes accept.
 *
 * Only the document is served, not a browser UI: a UI needs scripts and styles, which the strict
 * security policy forbids. Point any OpenAPI viewer at the document instead.
 * Call before the routes are registered, because the document is built from the routes added after it.
 */
export const setUpApiDocs = (app: FastifyInstance): void => {
  app.register(swagger, {
    openapi: {
      info: { title: 'Todo list API', version: '1.0.0' },
      components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'sid' } } },
    },
  });

  app.register(async (docs) => {
    docs.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());
  });
};
