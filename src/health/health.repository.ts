import { sql } from 'drizzle-orm';
import type { TDatabase } from '../db/client.js';

export interface IHealthRepository {
  /** Resolves if the database answers a trivial query; rejects otherwise. */
  ping(): Promise<void>;
}

export class HealthRepository implements IHealthRepository {
  constructor(private readonly db: TDatabase) {}

  async ping(): Promise<void> {
    await this.db.run(sql`select 1`);
  }
}
