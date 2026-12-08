import { eq } from 'drizzle-orm';
import type { TDatabase } from '../db/client.js';
import { userSettings } from '../db/schema.js';
import type { SettingsModel } from './settings.model.js';

export interface ISettingsRepository {
  /** The user's saved settings, or undefined if they never changed any. */
  find(userId: string): Promise<SettingsModel | undefined>;
  /** Creates or replaces the user's settings. */
  save(userId: string, settings: SettingsModel): Promise<SettingsModel>;
}

export class SettingsRepository implements ISettingsRepository {
  constructor(private readonly db: TDatabase) {}

  async find(userId: string): Promise<SettingsModel | undefined> {
    const [row] = await this.db
      .select({
        language: userSettings.language,
        timeZone: userSettings.timeZone,
        dateFormat: userSettings.dateFormat,
        timeFormat: userSettings.timeFormat,
      })
      .from(userSettings)
      .where(eq(userSettings.userId, userId));
    return row;
  }

  async save(userId: string, settings: SettingsModel): Promise<SettingsModel> {
    const row = { ...settings, updatedAt: new Date().toISOString() };
    await this.db
      .insert(userSettings)
      .values({ userId, ...row })
      .onConflictDoUpdate({ target: userSettings.userId, set: row });
    return settings;
  }
}
