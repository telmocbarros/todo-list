import { sql } from 'drizzle-orm';
import type { TDatabase } from '../db/client.js';
import { outbox } from '../db/schema.js';
import type { OutboxMessageModel } from './outbox.model.js';

/**
 * Reads the pending messages. Messages are written and removed by the repository that owns the data,
 * inside its own transaction.
 */
export interface IOutboxRepository {
  /** The oldest pending messages, in the order they were written. */
  findPending(limit: number): Promise<OutboxMessageModel[]>;
}

export class OutboxRepository implements IOutboxRepository {
  constructor(private readonly db: TDatabase) {}

  findPending(limit: number): Promise<OutboxMessageModel[]> {
    return this.db.select().from(outbox).orderBy(sql`rowid`).limit(limit);
  }
}
