import { describe, expect, it } from 'vitest';
import { NotFoundError, ValidationError } from './errors.js';

describe('application errors', () => {
  it('carry a stable code and its English message', () => {
    const error = new NotFoundError('todo.not_found');

    expect(error.code).toBe('todo.not_found');
    expect(error.message).toBe('Todo not found');
    expect(error.params).toBeUndefined();
  });

  it('keep the parameters and fill them into the message', () => {
    const error = new ValidationError('settings.unknown_time_zone', { timeZone: 'Mars/Base' });

    expect(error.params).toEqual({ timeZone: 'Mars/Base' });
    expect(error.message).toBe('Unknown time zone: Mars/Base');
  });

  it('insert parameter values literally', () => {
    const error = new ValidationError('settings.unknown_time_zone', { timeZone: '$& {timeZone}' });

    expect(error.message).toBe('Unknown time zone: $& {timeZone}');
  });
});
