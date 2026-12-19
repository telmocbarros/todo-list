/**
 * The English message of every error the services and hooks raise, by its stable code. Clients should
 * match on the code, which is part of the API; the wording may change, and translations go by code.
 * `{name}` is filled in from the error's parameters.
 */
const MESSAGES = {
  'auth.required': 'Authentication required',
  'auth.invalid_credentials': 'Invalid email or password',
  'auth.email_not_verified': 'Email not verified: follow the link we sent you, or ask for a new one',
  'auth.link_invalid': 'This link is invalid or has expired',
  'user.not_found': 'User not found',
  'todo.not_found': 'Todo not found',
  'todo.invalid_cursor': 'Invalid cursor',
  'todo.completed_in_history': 'Reopen the todo before removing it from the history',
  'label.not_found': 'Label not found',
  'label.unknown': 'Label {id} does not exist',
  'label.name_taken': 'Label "{name}" already exists',
  'settings.unknown_time_zone': 'Unknown time zone: {timeZone}',
  'request.cross_site': 'Cross-site request blocked',
  'request.rate_limited': 'Too many requests, try again later',
  'server.unavailable': 'Service unavailable',
} as const;

export type TErrorCode = keyof typeof MESSAGES;
export type TErrorParams = Record<string, string>;

/** An expected failure. The HTTP layer picks the status from the subclass. */
export abstract class AppError extends Error {
  constructor(
    readonly code: TErrorCode,
    readonly params?: TErrorParams,
  ) {
    super(MESSAGES[code].replace(/\{(\w+)\}/g, (placeholder, name: string) => params?.[name] ?? placeholder));
    this.name = new.target.name;
  }
}

export class NotFoundError extends AppError {}

export class ValidationError extends AppError {}

export class UnauthorizedError extends AppError {}

export class ForbiddenError extends AppError {}

export class TooManyRequestsError extends AppError {}

export class ConflictError extends AppError {}

export class ServiceUnavailableError extends AppError {}
