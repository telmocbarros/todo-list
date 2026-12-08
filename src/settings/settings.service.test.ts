import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.js';
import { createTestDependencies } from '../test/dependencies.js';
import { createTestUser } from '../test/users.js';
import { DEFAULT_SETTINGS } from './settings.model.js';
import { SettingsService } from './settings.service.js';

describe('SettingsService', () => {
  let service: SettingsService;
  let ada: string;
  let bob: string;
  let closeDatabase: () => void;

  beforeEach(async () => {
    const { settingsRepository, userRepository, close } = await createTestDependencies();
    service = new SettingsService(settingsRepository);
    closeDatabase = close;
    ada = await createTestUser(userRepository, 'ada');
    bob = await createTestUser(userRepository, 'bob');
  });

  afterEach(() => closeDatabase());

  it('gives the defaults to a user who has changed nothing', async () => {
    expect(await service.get(ada)).toEqual(DEFAULT_SETTINGS);
  });

  it('changes only the given settings, and keeps them', async () => {
    const updated = await service.update(ada, { timeZone: 'Europe/Lisbon' });
    expect(updated).toEqual({ ...DEFAULT_SETTINGS, timeZone: 'Europe/Lisbon' });
    await service.update(ada, { timeFormat: '12h' });
    expect(await service.get(ada)).toEqual({ ...DEFAULT_SETTINGS, timeZone: 'Europe/Lisbon', timeFormat: '12h' });
    expect(await service.get(bob)).toEqual(DEFAULT_SETTINGS);
  });

  it('accepts any IANA time zone, storing its canonical spelling', async () => {
    expect((await service.update(ada, { timeZone: 'UTC' })).timeZone).toBe('UTC');
    expect((await service.update(ada, { timeZone: 'america/new_york' })).timeZone).toBe('America/New_York');
  });

  it('rejects an unknown time zone, or a bare offset', async () => {
    for (const timeZone of ['Mars/Olympus_Mons', '+01:00', '-0500', '']) {
      await expect(service.update(ada, { timeZone })).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await service.get(ada)).toEqual(DEFAULT_SETTINGS);
  });
});
