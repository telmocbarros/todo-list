import { describe, expect, it } from 'vitest';
import { createDatabase } from '../db/client.js';
import { HealthRepository } from './health.repository.js';

describe('HealthRepository', () => {
  it('pings an open database', async () => {
    const { db, close } = await createDatabase(':memory:');

    await expect(new HealthRepository(db).ping()).resolves.toBeUndefined();
    close();
  });

  it('fails once the database is closed', async () => {
    const { db, close } = await createDatabase(':memory:');
    close();

    await expect(new HealthRepository(db).ping()).rejects.toThrow();
  });
});
