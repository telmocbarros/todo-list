import { EmailTokenRepository } from '../auth/email-token.repository.js';
import { SessionRepository } from '../auth/session.repository.js';
import { createDatabase } from '../db/client.js';
import { HealthRepository } from '../health/health.repository.js';
import { LabelRepository } from '../labels/label.repository.js';
import { OutboxRepository } from '../outbox/outbox.repository.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { TodoRepository } from '../todos/todo.repository.js';
import { TodoEventRepository } from '../todos/todo-event.repository.js';
import { UserRepository } from '../users/user.repository.js';
import { TestMailbox } from './mailbox.js';

/**
 * Fresh, isolated repositories backed by an in-memory SQLite database (same code path as production),
 * plus a mailbox that records email instead of sending it: everything `buildApp` needs.
 */
export const createTestDependencies = async () => {
  const { db, close } = await createDatabase(':memory:');
  return {
    todoRepository: new TodoRepository(db),
    todoEventRepository: new TodoEventRepository(db),
    labelRepository: new LabelRepository(db),
    userRepository: new UserRepository(db),
    sessionRepository: new SessionRepository(db),
    emailTokenRepository: new EmailTokenRepository(db),
    settingsRepository: new SettingsRepository(db),
    outboxRepository: new OutboxRepository(db),
    healthRepository: new HealthRepository(db),
    emailSender: new TestMailbox(),
    close,
  };
};
