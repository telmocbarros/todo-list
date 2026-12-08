import { and, asc, eq, gt } from 'drizzle-orm';
import type { TDatabase } from '../db/client.js';
import { todoEvents } from '../db/schema.js';
import type { TodoEventModel } from './todo-event.model.js';

/** A stored event with its place in the trail, used to ask for the events that follow it. */
export type TStoredTodoEvent = TodoEventModel & { position: number };

export interface ITodoEventQuery {
  limit: number;
  /** Only events written after this position. */
  after?: number;
}

/**
 * Reads the audit trail. There is no way to write here on purpose: `ITodoRepository` stores each event
 * in the same transaction as the change it records.
 */
export interface ITodoEventRepository {
  /** The user's events for one todo, in the order they were written. */
  findByTodo(userId: string, todoId: string, query: ITodoEventQuery): Promise<TStoredTodoEvent[]>;
}

export class TodoEventRepository implements ITodoEventRepository {
  constructor(private readonly db: TDatabase) {}

  findByTodo(userId: string, todoId: string, { limit, after }: ITodoEventQuery): Promise<TStoredTodoEvent[]> {
    return this.db
      .select({
        position: todoEvents.position,
        id: todoEvents.id,
        todoId: todoEvents.todoId,
        type: todoEvents.type,
        payload: todoEvents.payload,
        createdAt: todoEvents.createdAt,
      })
      .from(todoEvents)
      .where(
        and(
          eq(todoEvents.userId, userId),
          eq(todoEvents.todoId, todoId),
          after === undefined ? undefined : gt(todoEvents.position, after),
        ),
      )
      .orderBy(asc(todoEvents.position))
      .limit(limit);
  }
}
