import rateLimitPlugin from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest, onRequestAsyncHookHandler, RouteShorthandOptions } from 'fastify';
import fp from 'fastify-plugin';
import type { TRateLimiterKind } from '../config.js';
import { TooManyRequestsError } from '../errors.js';
import { SlidingWindowRateLimiter } from './rate-limiter.js';

const MINUTE_MS = 60 * 1000;

/** Every attempt counts, per client IP. */
export const RATE_LIMITS = {
  login: { max: 10, windowMs: 15 * MINUTE_MS },
  signup: { max: 5, windowMs: 60 * MINUTE_MS },
  resendVerification: { max: 3, windowMs: 60 * MINUTE_MS },
  forgotPassword: { max: 3, windowMs: 60 * MINUTE_MS },
} as const;

/**
 * A blunt cap on every request from one IP, whatever it asks for, unknown routes included. It is far
 * above real use (10 requests a second, sustained); it only bounds what a single client can cost.
 * Behind a reverse proxy, `TRUST_PROXY` must be on, or every user shares the proxy's address and its limit.
 */
export const OVERALL_RATE_LIMIT = { max: 600, windowMs: MINUTE_MS } as const;

/** The probes must answer whenever the app is up, however busy their caller has been. */
const UNLIMITED_PATHS: ReadonlySet<string> = new Set(['/health', '/ready']);
const isProbe = (req: FastifyRequest): boolean => UNLIMITED_PATHS.has(req.routeOptions?.url ?? '');

export type TRateLimitedRoute = keyof typeof RATE_LIMITS;
/** Options to spread into a route definition, so the route is limited by the chosen implementation. */
export type TRateLimitRouteOptions = Pick<RouteShorthandOptions, 'config' | 'onRequest'>;
type TRateLimitRoutes = Record<TRateLimitedRoute, TRateLimitRouteOptions>;

const forEachRoute = (build: (route: TRateLimitedRoute) => TRateLimitRouteOptions): TRateLimitRoutes => {
  const options = {} as TRateLimitRoutes;
  for (const route of Object.keys(RATE_LIMITS) as TRateLimitedRoute[]) options[route] = build(route);
  return options;
};

/**
 * Registers the overall limit as an app-wide `onRequest` hook, once the CORS and security-header plugins
 * have registered theirs: a hook added directly would run before them, and its 429 would reach a browser
 * without the headers that let a UI read it. It also runs before the session lookup of any route.
 */
const limitOverall = (app: FastifyInstance, createHook: (app: FastifyInstance) => onRequestAsyncHookHandler): void => {
  app.register(
    fp(
      async (instance) => {
        const check = createHook(instance);
        instance.addHook('onRequest', async (req, reply) => {
          if (!isProbe(req)) await check.call(instance, req, reply);
        });
      },
      { name: 'overall-rate-limit' },
    ),
  );
};

/**
 * Sets up rate limiting with either implementation, returning the route options for each limited route,
 * and limiting every route overall. Both answer a blocked request with 429, a `Retry-After` header in
 * seconds and the same body. Must run before the limited routes are registered: the plugin attaches to
 * routes as they are added.
 */
export const setUpRateLimits = (app: FastifyInstance, kind: TRateLimiterKind): TRateLimitRoutes => {
  if (kind === 'plugin') {
    app.register(rateLimitPlugin, {
      global: false,
      // The plugin sets Retry-After, then throws this, so our error handler formats it like every other error
      errorResponseBuilder: () => new TooManyRequestsError('request.rate_limited'),
    });
    limitOverall(app, (instance) => {
      const check = instance.createRateLimit({ max: OVERALL_RATE_LIMIT.max, timeWindow: OVERALL_RATE_LIMIT.windowMs });
      return async (req, reply) => {
        const limit = await check(req);
        if (!limit.isAllowed && limit.isExceeded) {
          reply.header('retry-after', limit.ttlInSeconds);
          throw new TooManyRequestsError('request.rate_limited');
        }
      };
    });
    return forEachRoute((route) => {
      const { max, windowMs } = RATE_LIMITS[route];
      return { config: { rateLimit: { max, timeWindow: windowMs } } };
    });
  }

  const limiters = Object.fromEntries(
    Object.entries(RATE_LIMITS).map(([route, limit]) => [route, new SlidingWindowRateLimiter(limit)]),
  ) as Record<TRateLimitedRoute, SlidingWindowRateLimiter>;
  const overall = new SlidingWindowRateLimiter(OVERALL_RATE_LIMIT);

  // Forget clients that have gone quiet, so memory does not grow with every IP ever seen
  const sweeper = setInterval(() => {
    for (const limiter of [...Object.values(limiters), overall]) limiter.sweep();
  }, MINUTE_MS);
  sweeper.unref();
  app.addHook('onClose', async () => clearInterval(sweeper));

  const rejectOver =
    (limiter: SlidingWindowRateLimiter): onRequestAsyncHookHandler =>
    async (req, reply) => {
      const { allowed, retryAfterMs } = limiter.hit(req.ip);
      if (!allowed) {
        reply.header('retry-after', Math.ceil(retryAfterMs / 1000));
        throw new TooManyRequestsError('request.rate_limited');
      }
    };

  limitOverall(app, () => rejectOver(overall));

  return forEachRoute((route) => ({ onRequest: rejectOver(limiters[route]) }));
};
