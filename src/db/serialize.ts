import type { Client, Transaction } from '@libsql/client';

/** Lets one holder in at a time, in the order they asked. */
class Lock {
  private tail: Promise<void> = Promise.resolve();

  /** Resolves with a function that releases the lock, once everyone ahead has released theirs. */
  acquire(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const turn = this.tail.then(() => release);
    this.tail = this.tail.then(() => held);
    return turn;
  }
}

/** Hands back `transaction` so that finishing it, however it ends, releases the lock. */
const releasingOnFinish = (transaction: Transaction, release: () => void): Transaction =>
  new Proxy(transaction, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      const bound = (value as (...args: unknown[]) => unknown).bind(target);
      if (property !== 'commit' && property !== 'rollback' && property !== 'close') return bound;
      return (...args: unknown[]) => {
        try {
          return bound(...args);
        } finally {
          release();
        }
      };
    },
  });

/**
 * Makes the client run one statement or transaction at a time, which is what SQLite does anyway: it has a
 * single writer, and the driver fails a second one at once ("database is locked") instead of waiting for
 * the first. A transaction holds its turn until it commits or rolls back, so code inside it must use the
 * transaction it is given, never the client.
 */
export const serialize = (client: Client): Client => {
  const lock = new Lock();
  return new Proxy(client, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      const bound = (value as (...args: unknown[]) => Promise<unknown>).bind(target);

      if (property === 'transaction') {
        return async (...args: unknown[]) => {
          const release = await lock.acquire();
          try {
            return releasingOnFinish((await bound(...args)) as Transaction, release);
          } catch (error) {
            release();
            throw error;
          }
        };
      }
      if (property === 'execute' || property === 'batch' || property === 'migrate' || property === 'executeMultiple') {
        return async (...args: unknown[]) => {
          const release = await lock.acquire();
          try {
            return await bound(...args);
          } finally {
            release();
          }
        };
      }
      return bound;
    },
  });
};
