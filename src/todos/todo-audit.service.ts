import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { NotFoundError, ValidationError } from '../errors.js';
import type { TodoModel } from './todo.model.js';
import type { ITodoRepository } from './todo.repository.js';
import type { TodoEventModel, TTodoEventType } from './todo-event.model.js';
import type { ITodoEventRepository } from './todo-event.repository.js';

const event = (type: TTodoEventType, todo: TodoModel, at: string): TodoEventModel => ({
  id: randomUUID(),
  todoId: todo.id,
  type,
  payload: { todo },
  createdAt: at,
});

export interface ITodoEventPageQuery {
  limit: number;
  /** The `nextCursor` of the previous page; omitted for the first page. */
  cursor?: string;
}

export interface ITodoEventPage {
  items: TodoEventModel[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}

// Cursors are opaque to clients: the base64url position of the last event
const encodeCursor = (position: number): string => Buffer.from(String(position)).toString('base64url');

const decodeCursor = (cursor: string): number => {
  const position = Number(Buffer.from(cursor, 'base64url').toString());
  if (!Number.isSafeInteger(position) || position < 1) throw new ValidationError('todo.invalid_cursor');
  return position;
};

/**
 * Decides what the audit trail records, and reads it back. It does not write: the caller hands the
 * event to the todo repository, so the change and its record are stored together or not at all.
 */
export class TodoAuditService {
  constructor(
    private readonly events: ITodoEventRepository,
    private readonly todos: ITodoRepository,
  ) {}

  created(todo: TodoModel): TodoEventModel {
    return event('created', todo, todo.createdAt);
  }

  /** One event per change, named for completing or reopening if it did either; none if nothing changed. */
  updated(before: TodoModel, after: TodoModel): TodoEventModel | undefined {
    if (isDeepStrictEqual({ ...before, updatedAt: after.updatedAt }, after)) return undefined;
    let type: TTodoEventType = 'updated';
    if (before.completed !== after.completed) type = after.completed ? 'completed' : 'reopened';
    return event(type, after, after.updatedAt);
  }

  /** A todo losing a label because the label was deleted. The todo's own `updatedAt` does not change. */
  labelRemoved(todo: TodoModel, labelId: string, at: string): TodoEventModel {
    return event('updated', { ...todo, labelIds: todo.labelIds.filter((id) => id !== labelId) }, at);
  }

  deleted(todo: TodoModel, at: string): TodoEventModel {
    return event('deleted', todo, at);
  }

  /**
   * One page of a todo's trail, oldest first, also after it was deleted. Todos older than the trail have
   * an empty one. Another user's todo is not found, like everywhere else.
   */
  async list(userId: string, todoId: string, { limit, cursor }: ITodoEventPageQuery): Promise<ITodoEventPage> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    // One extra row tells whether another page follows, without a separate count
    const rows = await this.events.findByTodo(userId, todoId, { limit: limit + 1, after });
    if (rows.length === 0) await this.assertKnown(userId, todoId);

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(({ position: _position, ...item }) => item),
      nextCursor: rows.length > limit && last ? encodeCursor(last.position) : null,
    };
  }

  /** A todo is known to a user if it exists, or if it left a trail before being deleted. */
  private async assertKnown(userId: string, todoId: string): Promise<void> {
    if (await this.todos.findById(userId, todoId)) return;
    if ((await this.events.findByTodo(userId, todoId, { limit: 1 })).length > 0) return;
    throw new NotFoundError('todo.not_found');
  }
}
