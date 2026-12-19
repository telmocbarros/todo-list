import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { createRequireUser, registerAuthRoutes } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import type { IEmailTokenRepository } from './auth/email-token.repository.js';
import { EmailTokenService } from './auth/email-token.service.js';
import { PasswordHasher } from './auth/password-hasher.js';
import { registerPasswordResetRoutes } from './auth/password-reset.controller.js';
import { PasswordResetService } from './auth/password-reset.service.js';
import type { ISessionRepository } from './auth/session.repository.js';
import type { TRateLimiterKind } from './config.js';
import { createCrossSiteWriteGuard } from './csrf.js';
import { setUpApiDocs } from './docs.js';
import { AccountEmails } from './email/account-emails.js';
import { type IEmailSender, sendInBackground } from './email/email-sender.js';
import { setUpErrorResponses } from './error-handler.js';
import { registerHealthRoutes } from './health/health.controller.js';
import type { IHealthRepository } from './health/health.repository.js';
import { LIMITS } from './input.js';
import { runPeriodically } from './jobs/run-periodically.js';
import { registerLabelRoutes } from './labels/label.controller.js';
import type { ILabelRepository } from './labels/label.repository.js';
import { LabelService } from './labels/label.service.js';
import type { IOutboxRepository } from './outbox/outbox.repository.js';
import { OutboxService } from './outbox/outbox.service.js';
import { setUpRateLimits } from './rate-limit/rate-limit.js';
import { setUpSecurity } from './security.js';
import { registerSettingsRoutes } from './settings/settings.controller.js';
import type { ISettingsRepository } from './settings/settings.repository.js';
import { SettingsService } from './settings/settings.service.js';
import { registerTodoRoutes } from './todos/todo.controller.js';
import type { ITodoRepository } from './todos/todo.repository.js';
import { TodoService } from './todos/todo.service.js';
import { TodoAuditService } from './todos/todo-audit.service.js';
import type { ITodoEventRepository } from './todos/todo-event.repository.js';
import { registerUserRoutes } from './users/user.controller.js';
import type { IUserRepository } from './users/user.repository.js';
import { UserService } from './users/user.service.js';

export interface IAppDependencies {
  todoRepository: ITodoRepository;
  todoEventRepository: ITodoEventRepository;
  labelRepository: ILabelRepository;
  userRepository: IUserRepository;
  sessionRepository: ISessionRepository;
  emailTokenRepository: IEmailTokenRepository;
  settingsRepository: ISettingsRepository;
  outboxRepository: IOutboxRepository;
  healthRepository: IHealthRepository;
  emailSender: IEmailSender;
}

export interface IAppOptions {
  /** Serve HTTPS directly. Omit when TLS is terminated by a proxy or the hosting platform. */
  https?: { key: Buffer; cert: Buffer };
  /** Trust X-Forwarded-* headers from a reverse proxy, so `req.ip` is the real client. */
  trustProxy?: boolean;
  /** Other origins that may use the API from a browser: allowed past the CSRF check, and by CORS. */
  allowedOrigins?: string[];
  /** Which rate limiter guards login and signup: the plugin (default) or our own. */
  rateLimiter?: TRateLimiterKind;
  /** Where the web UI lives, for the links in emails. */
  appUrl?: string;
  /** How often to delete used and expired email tokens, starting once the app is ready. Off when omitted. */
  cleanupIntervalMs?: number;
  /** How often to do the work waiting in the outbox, starting once the app is ready. Off when omitted. */
  outboxIntervalMs?: number;
}

export const buildApp = (
  {
    todoRepository,
    todoEventRepository,
    labelRepository,
    userRepository,
    sessionRepository,
    emailTokenRepository,
    settingsRepository,
    outboxRepository,
    healthRepository,
    emailSender,
  }: IAppDependencies,
  {
    https,
    trustProxy = false,
    allowedOrigins = [],
    rateLimiter = 'plugin',
    appUrl = 'http://localhost:3000',
    cleanupIntervalMs,
    outboxIntervalMs,
  }: IAppOptions = {},
): FastifyInstance => {
  const app = Fastify({ logger: true, trustProxy, bodyLimit: LIMITS.bodyBytes, ...(https && { https }) });

  setUpErrorResponses(app);

  setUpSecurity(app, allowedOrigins);
  app.addHook('onRequest', createCrossSiteWriteGuard(allowedOrigins));
  app.register(cookie);
  const rateLimits = setUpRateLimits(app, rateLimiter);
  setUpApiDocs(app);

  // Composition root: services and controllers are wired onto the injected repositories
  const hasher = new PasswordHasher();
  const auth = new AuthService(userRepository, sessionRepository, hasher);
  const requireUser = createRequireUser(auth);
  const emails = new AccountEmails(
    sendInBackground(emailSender, (err, { to, subject }) => app.log.error({ err, to, subject }, 'Email failed')),
    appUrl,
  );
  const tokens = new EmailTokenService(emailTokenRepository);
  const users = new UserService(userRepository, hasher, tokens, emails);
  const resets = new PasswordResetService(userRepository, sessionRepository, hasher, tokens, emails);

  if (cleanupIntervalMs) {
    let stopCleanup = () => {};
    app.addHook('onReady', async () => {
      stopCleanup = runPeriodically(
        async () => {
          const deleted = await tokens.deleteSpent();
          if (deleted > 0) app.log.info({ deleted }, 'Deleted spent email tokens');
        },
        cleanupIntervalMs,
        (err) => app.log.error({ err }, 'Token cleanup failed'),
      );
    });
    app.addHook('onClose', async () => stopCleanup());
  }

  const audit = new TodoAuditService(todoEventRepository, todoRepository);
  if (outboxIntervalMs) {
    const outbox = new OutboxService(outboxRepository, todoRepository, audit, (err, { id, type }) =>
      app.log.error({ err, id, type }, 'Outbox message failed'),
    );
    let stopOutbox = () => {};
    app.addHook('onReady', async () => {
      stopOutbox = runPeriodically(
        () => outbox.processPending(),
        outboxIntervalMs,
        (err) => app.log.error({ err }, 'Outbox run failed'),
      );
    });
    // Let a run in progress finish before the database is closed
    app.addHook('onClose', async () => {
      stopOutbox();
      await outbox.processPending().catch(() => {});
    });
  }

  // Routes go in a plugin, so they load after the plugins above; the rate-limit plugin
  // can only attach to routes added once it has loaded
  app.register(async (api) => {
    registerHealthRoutes(api, healthRepository);
    registerAuthRoutes(api, auth, rateLimits.login);
    registerUserRoutes(api, users, requireUser, rateLimits);
    registerPasswordResetRoutes(api, resets, rateLimits.forgotPassword);
    registerSettingsRoutes(api, new SettingsService(settingsRepository), requireUser);
    registerTodoRoutes(api, new TodoService(todoRepository, labelRepository, audit), audit, requireUser);
    registerLabelRoutes(api, new LabelService(labelRepository), requireUser);
  });

  return app;
};
