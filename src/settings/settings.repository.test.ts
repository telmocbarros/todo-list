import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDependencies } from '../test/dependencies.js';
import { createTestUser } from '../test/users.js';
import type { SettingsModel } from './settings.model.js';
import type { ISettingsRepository } from './settings.repository.js';

const lisbon: SettingsModel = {
  language: 'pt-PT',
  timeZone: 'Europe/Lisbon',
  dateFormat: 'DD/MM/YYYY',
  timeFormat: '24h',
};

describe('SettingsRepository', () => {
  let settings: ISettingsRepository;
  let ada: string;
  let bob: string;
  let closeDatabase: () => void;

  beforeEach(async () => {
    const { settingsRepository, userRepository, close } = await createTestDependencies();
    settings = settingsRepository;
    closeDatabase = close;
    ada = await createTestUser(userRepository, 'ada');
    bob = await createTestUser(userRepository, 'bob');
  });

  afterEach(() => closeDatabase());

  it('finds nothing for a user who never saved settings', async () => {
    expect(await settings.find(ada)).toBeUndefined();
  });

  it("saves and replaces one user's settings, leaving others alone", async () => {
    await settings.save(ada, lisbon);
    await settings.save(ada, { ...lisbon, timeFormat: '12h' });
    await settings.save(bob, { ...lisbon, language: 'en' });

    expect(await settings.find(ada)).toEqual({ ...lisbon, timeFormat: '12h' });
    expect(await settings.find(bob)).toEqual({ ...lisbon, language: 'en' });
  });

  it('rejects settings for a user that does not exist', async () => {
    await expect(settings.save('ghost', lisbon)).rejects.toThrow();
  });
});
