import { ValidationError } from '../errors.js';
import type { UpdateSettingsDTO } from './settings.dto.js';
import { DEFAULT_SETTINGS, type SettingsModel } from './settings.model.js';
import type { ISettingsRepository } from './settings.repository.js';

/**
 * The canonical IANA name of a time zone (`america/new_york` → `America/New_York`), or a ValidationError.
 * `Intl.supportedValuesOf('timeZone')` is not used: it omits `UTC` and lags behind renames such as
 * `Europe/Kyiv`. `Intl.DateTimeFormat` accepts every zone the runtime knows, plus bare offsets
 * (`+01:00`), which are refused because they ignore daylight saving.
 */
const canonicalTimeZone = (timeZone: string): string => {
  if (!/^[+-]/.test(timeZone)) {
    try {
      return new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
    } catch {
      // A RangeError for an unknown zone; reported below
    }
  }
  throw new ValidationError('settings.unknown_time_zone', { timeZone });
};

/** Each user's display settings. Users who never changed anything get the defaults, without a stored row. */
export class SettingsService {
  constructor(private readonly repository: ISettingsRepository) {}

  async get(userId: string): Promise<SettingsModel> {
    return (await this.repository.find(userId)) ?? DEFAULT_SETTINGS;
  }

  async update(userId: string, patch: UpdateSettingsDTO): Promise<SettingsModel> {
    const timeZone = patch.timeZone === undefined ? undefined : canonicalTimeZone(patch.timeZone);
    return this.repository.save(userId, {
      ...(await this.get(userId)),
      ...patch,
      ...(timeZone !== undefined && { timeZone }),
    });
  }
}
