import type { FastifyInstance } from 'fastify';
import { ServiceUnavailableError } from '../errors.js';
import type { IHealthRepository } from './health.repository.js';

export interface IHealthOptions {
  /** How long the database has to answer `/ready`; slower counts as not ready. */
  timeoutMs?: number;
}

/**
 * Both routes are public and carry no data.
 * `/health` (liveness): the process is up and answering. It never touches the database, so a database
 * problem does not make an orchestrator restart a process that restarting cannot fix.
 * `/ready` (readiness): the app can serve requests, which needs a database that answers in time.
 */
export const registerHealthRoutes = (
  app: FastifyInstance,
  health: IHealthRepository,
  { timeoutMs = 2000 }: IHealthOptions = {},
): void => {
  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/ready', async (req) => {
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No answer from the database within ${timeoutMs} ms`)), timeoutMs);
    });
    try {
      await Promise.race([health.ping(), timedOut]);
    } catch (err) {
      // Why stays in the log: the response says nothing about the database
      req.log.error({ err }, 'Not ready');
      throw new ServiceUnavailableError('server.unavailable');
    } finally {
      clearTimeout(timer);
    }
    return { status: 'ok' };
  });
};
