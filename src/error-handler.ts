import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  type TErrorCode,
  type TErrorParams,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from './errors.js';
import { resolveLanguage, translate } from './i18n.js';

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
  /**
   * The message of a catalogue code, in the language the request asked for. The answer now depends on
   * `Accept-Language`, so say which language it is in and let caches know.
   */
  const message = (req: FastifyRequest, reply: FastifyReply, code: TErrorCode, params?: TErrorParams): string => {
    const language = resolveLanguage(req.headers['accept-language']);
    const vary = reply.getHeader('vary');
    reply.header('content-language', language);
    reply.header('vary', [vary, 'Accept-Language'].flat().filter(Boolean).join(', '));
    return translate(code, params, language);
  };

  app.setErrorHandler((error: FastifyError, req, reply) => {
    const match = statusByError.find(([type]) => error instanceof type);
    if (match && error instanceof AppError) {
      const { code, params } = error as AppError;
      return reply.code(match[1]).send({ error: message(req, reply, code, params), code, ...(params && { params }) });
    }

    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      // Fastify's own wording, which says what was wrong with the request, stays in English
      return reply.code(status).send({ error: error.message, code: REQUEST_CODES[status] ?? 'request.invalid' });
    }

    req.log.error({ err: error }, 'Request failed');
    return reply.code(500).send({ error: message(req, reply, 'server.error'), code: 'server.error' });
  });

  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({ error: message(req, reply, 'request.route_not_found'), code: 'request.route_not_found' }),
  );
};
