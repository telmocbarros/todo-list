import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('uses defaults: port 3000, local database, plain HTTP, no proxy, no extra origins, the plugin limiter', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      databasePath: './data/todo-list.db',
      tls: undefined,
      trustProxy: false,
      allowedOrigins: [],
      rateLimiter: 'plugin',
      appUrl: 'http://localhost:3000',
      smtp: undefined,
    });
  });

  describe('SMTP', () => {
    const smtp = { SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'Todo <no-reply@example.com>' };

    it('is off unless SMTP_HOST is set, so emails go to the console', () => {
      expect(loadConfig({}).smtp).toBeUndefined();
    });

    it('defaults to port 587 with TLS required and no login', () => {
      expect(loadConfig(smtp).smtp).toEqual({
        host: 'smtp.example.com',
        port: 587,
        from: 'Todo <no-reply@example.com>',
        auth: undefined,
        requireTls: true,
      });
    });

    it('reads the port, the login, and SMTP_REQUIRE_TLS=false for a local mail catcher', () => {
      const config = loadConfig({
        ...smtp,
        SMTP_PORT: '465',
        SMTP_USER: 'apikey',
        SMTP_PASSWORD: 'secret',
        SMTP_REQUIRE_TLS: 'false',
      });
      expect(config.smtp).toMatchObject({ port: 465, auth: { user: 'apikey', pass: 'secret' }, requireTls: false });
    });

    it('rejects a host without a sender address, a user without a password, and an invalid port', () => {
      expect(() => loadConfig({ SMTP_HOST: 'smtp.example.com' })).toThrow(/SMTP_FROM/);
      expect(() => loadConfig({ ...smtp, SMTP_USER: 'apikey' })).toThrow(/SMTP_USER and SMTP_PASSWORD/);
      expect(() => loadConfig({ ...smtp, SMTP_PASSWORD: 'secret' })).toThrow(/SMTP_USER and SMTP_PASSWORD/);
      expect(() => loadConfig({ ...smtp, SMTP_PORT: 'abc' })).toThrow(/SMTP_PORT/);
    });
  });

  it('reads API_URL for the links in emails, without a trailing slash, and rejects a non-URL', () => {
    expect(loadConfig({ API_URL: 'https://todo.example.com/' }).appUrl).toBe('https://todo.example.com');
    expect(loadConfig({ API_URL: 'https://example.com/todo/' }).appUrl).toBe('https://example.com/todo');
    expect(() => loadConfig({ API_URL: 'todo.example.com' })).toThrow(/API_URL/);
    expect(() => loadConfig({ API_URL: 'javascript:alert(1)' })).toThrow(/API_URL/);
  });

  it('reads ALLOWED_ORIGINS as a comma-separated list of origins, normalized', () => {
    const config = loadConfig({ ALLOWED_ORIGINS: 'https://app.example.com, http://localhost:5173/' });
    expect(config.allowedOrigins).toEqual(['https://app.example.com', 'http://localhost:5173']);
  });

  it('rejects an allowed origin that is not a plain origin', () => {
    expect(() => loadConfig({ ALLOWED_ORIGINS: 'not a url' })).toThrow(/ALLOWED_ORIGINS/);
    expect(() => loadConfig({ ALLOWED_ORIGINS: 'https://app.example.com/path' })).toThrow(/ALLOWED_ORIGINS/);
  });

  it('chooses the rate limiter with RATE_LIMITER, and rejects unknown values', () => {
    expect(loadConfig({ RATE_LIMITER: 'custom' }).rateLimiter).toBe('custom');
    expect(loadConfig({ RATE_LIMITER: 'plugin' }).rateLimiter).toBe('plugin');
    expect(() => loadConfig({ RATE_LIMITER: 'redis' })).toThrow(/RATE_LIMITER/);
  });

  it('reads API_PORT and DATABASE_PATH', () => {
    const config = loadConfig({ API_PORT: '8080', DATABASE_PATH: '/data/todo.db' });
    expect(config).toMatchObject({ port: 8080, databasePath: '/data/todo.db' });
  });

  it('enables TLS when both the key and certificate paths are set', () => {
    const config = loadConfig({ TLS_KEY_PATH: '/certs/key.pem', TLS_CERT_PATH: '/certs/cert.pem' });
    expect(config.tls).toEqual({ keyPath: '/certs/key.pem', certPath: '/certs/cert.pem' });
  });

  it('rejects a key without a certificate, and the other way round', () => {
    expect(() => loadConfig({ TLS_KEY_PATH: '/certs/key.pem' })).toThrow(/TLS_KEY_PATH and TLS_CERT_PATH/);
    expect(() => loadConfig({ TLS_CERT_PATH: '/certs/cert.pem' })).toThrow(/TLS_KEY_PATH and TLS_CERT_PATH/);
  });

  it('trusts the proxy only when TRUST_PROXY is "true"', () => {
    expect(loadConfig({ TRUST_PROXY: 'true' }).trustProxy).toBe(true);
    expect(loadConfig({ TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(loadConfig({ TRUST_PROXY: '1' }).trustProxy).toBe(false);
  });

  it('rejects an invalid API_PORT', () => {
    expect(() => loadConfig({ API_PORT: 'abc' })).toThrow(/API_PORT/);
  });
});
