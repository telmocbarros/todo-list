import type { FastifyError, FastifyInstance } from 'fastify';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from './errors.js';

const statusByError = [
  [NotFoundError, 404],
  [ValidationError, 400],
  [UnauthorizedError, 401],
  [ForbiddenError, 403],
  [ConflictError, 409],
  [TooManyRequestsError, 429],
  [ServiceUnavailableError, 503],
] as const;

/** Codes for requests Fastify itself refuses, by status; any other 4xx is `request.invalid`. */
const REQUEST_CODES: Record<number, string> = {
  413: 'request.too_large',
  415: 'request.unsupported_media_type',
};

/**
 * Gives every failed request the same body: `{ error, code, params? }`. Anything unexpected is logged
 * and answered with a generic 500, so internal details never reach the client.
 */
export const setUpErrorResponses = (app: FastifyInstance): void => {
  app.setErrorHandler((error: FastifyError, req, reply) => {
    const match = statusByError.find(([type]) => error instanceof type);
    if (match && error instanceof AppError) {
      const { message, code, params } = error as AppError;
      return reply.code(match[1]).send({ error: message, code, ...(params && { params }) });
    }

    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({ error: error.message, code: REQUEST_CODES[status] ?? 'request.invalid' });
    }

    req.log.error({ err: error }, 'Request failed');
    return reply.code(500).send({ error: 'Internal server error', code: 'server.error' });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({ error: 'Route not found', code: 'request.route_not_found' }),
  );
};
