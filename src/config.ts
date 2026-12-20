export interface ITlsPaths {
  keyPath: string;
  certPath: string;
}

export const RATE_LIMITERS = ['plugin', 'custom'] as const;
export type TRateLimiterKind = (typeof RATE_LIMITERS)[number];

export interface IAppConfig {
  port: number;
  databasePath: string;
  /** Set when the app terminates TLS itself; leave unset behind a proxy or host that does it. */
  tls: ITlsPaths | undefined;
  /** Trust X-Forwarded-* headers; only enable behind a reverse proxy you control. */
  trustProxy: boolean;
  /** Other origins allowed to send writes, such as a UI served from a different domain. */
  allowedOrigins: string[];
  /** `plugin` uses @fastify/rate-limit; `custom` uses our own sliding-window limiter. */
  rateLimiter: TRateLimiterKind;
  /** Where the web UI lives, for the links in emails. No trailing slash. */
  appUrl: string;
  /** Set to send real email; when unset, emails are printed to the console. */
  smtp: ISmtpConfig | undefined;
}

export interface ISmtpConfig {
  host: string;
  /** 465 uses TLS from the start; any other port (usually 587) upgrades with STARTTLS. */
  port: number;
  /** The sender, such as `Todo <no-reply@example.com>`; its domain needs SPF, DKIM and DMARC records. */
  from: string;
  auth: { user: string; pass: string } | undefined;
  /** Refuse to send over an unencrypted connection. Only turn off for a local mail catcher such as Mailpit. */
  requireTls: boolean;
}

const parseSmtp = (env: NodeJS.ProcessEnv): ISmtpConfig | undefined => {
  const { SMTP_HOST: host, SMTP_FROM: from, SMTP_USER: user, SMTP_PASSWORD: pass } = env;
  if (!host) return undefined;
  if (!from) throw new Error('SMTP_FROM must be set when SMTP_HOST is, such as "Todo <no-reply@example.com>"');
  if (Boolean(user) !== Boolean(pass)) throw new Error('SMTP_USER and SMTP_PASSWORD must be set together');

  const port = Number(env.SMTP_PORT ?? 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`SMTP_PORT must be an integer between 1 and 65535, got "${env.SMTP_PORT}"`);
  }

  return {
    host,
    port,
    from,
    auth: user && pass ? { user, pass } : undefined,
    requireTls: env.SMTP_REQUIRE_TLS !== 'false',
  };
};

/** An http(s) URL without a trailing slash, so paths can be appended to it. */
const parseAppUrl = (value: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`UI_URL must be a URL such as https://todo.example.com, got "${value}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`UI_URL must be an http or https URL, got "${value}"`);
  }
  return url.href.replace(/\/+$/, '');
};

/** A bare origin (scheme, host, optional port), normalized; anything with a path is rejected. */
const parseOrigin = (value: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`ALLOWED_ORIGINS must contain origins such as https://app.example.com, got "${value}"`);
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`ALLOWED_ORIGINS must contain origins without a path, got "${value}"`);
  }
  return url.origin;
};

export const loadConfig = (env: NodeJS.ProcessEnv): IAppConfig => {
  const port = Number(env.API_PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`API_PORT must be an integer between 0 and 65535, got "${env.API_PORT}"`);
  }

  const { TLS_KEY_PATH: keyPath, TLS_CERT_PATH: certPath } = env;
  if (Boolean(keyPath) !== Boolean(certPath)) {
    throw new Error('TLS_KEY_PATH and TLS_CERT_PATH must be set together');
  }

  const rateLimiter = env.RATE_LIMITER ?? 'plugin';
  if (!RATE_LIMITERS.includes(rateLimiter as TRateLimiterKind)) {
    throw new Error(`RATE_LIMITER must be one of ${RATE_LIMITERS.join(', ')}, got "${rateLimiter}"`);
  }

  return {
    port,
    databasePath: env.DATABASE_PATH ?? './data/todo-list.db',
    tls: keyPath && certPath ? { keyPath, certPath } : undefined,
    trustProxy: env.TRUST_PROXY === 'true',
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
      .map(parseOrigin),
    rateLimiter: rateLimiter as TRateLimiterKind,
    // The web UI's dev server in ../todo-list-web; set it to the real UI address when deployed
    appUrl: parseAppUrl(env.UI_URL ?? 'http://localhost:5173'),
    smtp: parseSmtp(env),
  };
};
