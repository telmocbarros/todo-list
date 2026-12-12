import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { TEmailTokenType } from '../auth/email-token.model.js';
import type { OutboxMessageModel } from '../outbox/outbox.model.js';
import type { TDateFormat, TLanguage, TTimeFormat } from '../settings/settings.model.js';
import type { TPriority } from '../todos/priority.js';
import type { TodoEventModel, TTodoEventType } from '../todos/todo-event.model.js';

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    username: text('username').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    // Null until the user follows the link in the verification email; they cannot log in before that
    emailVerifiedAt: text('email_verified_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('users_email_unique').on(sql`lower(${table.email})`),
    uniqueIndex('users_username_unique').on(sql`lower(${table.username})`),
  ],
);

export const sessions = sqliteTable('sessions', {
  // SHA-256 hash of the cookie token, never the token itself
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
});

/** Single-use links sent by email: verifying an address, or resetting a password. */
export const emailTokens = sqliteTable(
  'email_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').$type<TEmailTokenType>().notNull(),
    // SHA-256 hash of the token in the link, never the token itself
    tokenHash: text('token_hash').notNull(),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [uniqueIndex('email_tokens_hash_unique').on(table.tokenHash)],
);

export const labels = sqliteTable(
  'labels',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull(),
  },
  // Names are unique per user, ignoring case: two people can both have a "Work" label
  (table) => [uniqueIndex('labels_user_name_unique').on(table.userId, sql`lower(${table.name})`)],
);

export const todos = sqliteTable(
  'todos',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    completed: integer('completed', { mode: 'boolean' }).notNull(),
    // When the todo was last completed; kept on reopening, so it stays in the history until cleared
    completedAt: text('completed_at'),
    priority: text('priority').$type<TPriority>().notNull(),
    dueDate: text('due_date'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  // Serves the history list: one user's todos by completedAt, then id, in the order pages are read
  (table) => [index('todos_user_history_idx').on(table.userId, table.completedAt, table.id)],
);

export const todoLabels = sqliteTable(
  'todo_labels',
  {
    todoId: text('todo_id')
      .notNull()
      .references(() => todos.id, { onDelete: 'cascade' }),
    // Deliberately not a foreign key: a deleted label's links stay until the outbox worker detaches
    // them and records it. Reads join `labels`, so they never show such a link
    labelId: text('label_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.todoId, table.labelId] }),
    index('todo_labels_label_idx').on(table.labelId),
  ],
);

/** Pending background work; see `OutboxMessageModel`. */
export const outbox = sqliteTable('outbox', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  type: text('type').$type<OutboxMessageModel['type']>().notNull(),
  payload: text('payload', { mode: 'json' }).$type<OutboxMessageModel['payload']>().notNull(),
  createdAt: text('created_at').notNull(),
});

/** The audit trail: appended to, never updated or deleted. */
export const todoEvents = sqliteTable(
  'todo_events',
  {
    // The order events were written, which pages follow; timestamps can be equal
    position: integer('position').primaryKey({ autoIncrement: true }),
    id: text('id').notNull(),
    // Deliberately no foreign keys: events outlive both the todo they describe and the account
    todoId: text('todo_id').notNull(),
    userId: text('user_id').notNull(),
    type: text('type').$type<TTodoEventType>().notNull(),
    payload: text('payload', { mode: 'json' }).$type<TodoEventModel['payload']>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('todo_events_id_unique').on(table.id),
    index('todo_events_user_todo_idx').on(table.userId, table.todoId, table.position),
  ],
);

// One row per user, created on their first change; until then the defaults in settings.model.ts apply
export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  language: text('language').$type<TLanguage>().notNull(),
  timeZone: text('time_zone').notNull(),
  dateFormat: text('date_format').$type<TDateFormat>().notNull(),
  timeFormat: text('time_format').$type<TTimeFormat>().notNull(),
  updatedAt: text('updated_at').notNull(),
});
