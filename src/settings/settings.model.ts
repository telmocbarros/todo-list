/** Languages the UI is offered in, as BCP 47 tags. */
export const LANGUAGES = ['en', 'pt-PT'] as const;
/** Date patterns the UI can display; an enum rather than free-form format strings. */
export const DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'] as const;
export const TIME_FORMATS = ['24h', '12h'] as const;

export type TLanguage = (typeof LANGUAGES)[number];
export type TDateFormat = (typeof DATE_FORMATS)[number];
export type TTimeFormat = (typeof TIME_FORMATS)[number];

/** How the UI shows things to one user. The API itself always stores and returns UTC. */
export interface SettingsModel {
  language: TLanguage;
  /** An IANA time zone name, such as `Europe/Lisbon`. */
  timeZone: string;
  dateFormat: TDateFormat;
  timeFormat: TTimeFormat;
}

/** What a user has until they change something. */
export const DEFAULT_SETTINGS: SettingsModel = {
  language: 'en',
  timeZone: 'UTC',
  dateFormat: 'YYYY-MM-DD',
  timeFormat: '24h',
};
