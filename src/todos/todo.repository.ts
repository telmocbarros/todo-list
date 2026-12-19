import { and, desc, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { TDatabase } from '../db/client.js';
import { labels, outbox, todoEvents, todoLabels, todos } from '../db/schema.js';
import type { OutboxMessageModel } from '../outbox/outbox.model.js';
import type { TodoModel } from './todo.model.js';
import type { TodoEventModel } from './todo-event.model.js';

/** Where the previous history page ended: the last todo's `completedAt` and `id`. */
export interface ITodoCursor {
  completedAt: string;
  id: string;
}

/**
 * `active`: todos not completed, in creation order (unbounded, as a user keeps few open).
 * `history`: todos with a `completedAt`, newest first, one page of `limit` after `after`.
 */
export type TTodoQuery = { status: 'active' } | { status: 'history'; limit: number; after?: ITodoCursor };

/** Every method is scoped to one owner: a user can never see or change another user's todos. */
export interface ITodoRepository {
  findMany(userId: string, query: TTodoQuery): Promise<TodoModel[]>;
  findById(userId: string, id: string): Promise<TodoModel | undefined>;
  /** `event` is the audit record of this change, stored with it or not at all. */
  save(userId: string, todo: TodoModel, event?: TodoEventModel): Promise<TodoModel>;
  /** As `save`; `event` is only stored if a todo was deleted. */
  delete(userId: string, id: string, event?: TodoEventModel): Promise<boolean>;
  /**
   * Does the work of a `label.deleted` message, all in one transaction: detaches the label from the
   * user's todos, stores the event `record` returns for each, and removes the message. Does nothing if
   * the message is already gone.
   */
  detachLabel(message: OutboxMessageModel, record: (todo: TodoModel) => TodoEventModel): Promise<void>;
}

type TTodoRow = typeof todos.$inferSelect;
/** The database, or a transaction on it. */
type TExecutor = Pick<TDatabase, 'select'>;

// The owner stays inside the repository; it is not part of the model the API returns
const toTodo = ({ userId: _userId, ...row }: TTodoRow, labelIds: string[]): TodoModel => ({ ...row, labelIds });

export class TodoRepository implements ITodoRepository {
  constructor(private readonly db: TDatabase) {}

  async findMany(userId: string, query: TTodoQuery): Promise<TodoModel[]> {
    const rows = query.status === 'active' ? await this.findActive(userId) : await this.findHistory(userId, query);
    return this.withLabels(rows);
  }

  private findActive(userId: string): Promise<TTodoRow[]> {
    return this.db
      .select()
      .from(todos)
      .where(and(eq(todos.userId, userId), eq(todos.completed, false)))
      .orderBy(sql`rowid`);
  }

  private findHistory(userId: string, { limit, after }: { limit: number; after?: ITodoCursor }): Promise<TTodoRow[]> {
    // Keyset pagination: rows strictly after the cursor in (completedAt desc, id desc) order,
    // so pages stay correct while todos are completed or cleared in between
    const afterCursor =
      after &&
      or(
        lt(todos.completedAt, after.completedAt),
        and(eq(todos.completedAt, after.completedAt), lt(todos.id, after.id)),
      );
    return this.db
      .select()
      .from(todos)
      .where(and(eq(todos.userId, userId), isNotNull(todos.completedAt), afterCursor))
      .orderBy(desc(todos.completedAt), desc(todos.id))
      .limit(limit);
  }

  /**
   * Loads the label ids of the given todos in one query, keeping each todo's label order. The join
   * leaves out deleted labels that are still waiting to be detached.
   */
  private async withLabels(rows: TTodoRow[], db: TExecutor = this.db): Promise<TodoModel[]> {
    if (rows.length === 0) return [];
    const links = await db
      .select({ todoId: todoLabels.todoId, labelId: todoLabels.labelId })
      .from(todoLabels)
      .innerJoin(labels, eq(labels.id, todoLabels.labelId))
      .where(
        inArray(
          todoLabels.todoId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(sql`${todoLabels}.rowid`);

    const labelIdsByTodo = new Map<string, string[]>();
    for (const { todoId, labelId } of links) {
      labelIdsByTodo.set(todoId, [...(labelIdsByTodo.get(todoId) ?? []), labelId]);
    }
    return rows.map((row) => toTodo(row, labelIdsByTodo.get(row.id) ?? []));
  }

  async findById(userId: string, id: string): Promise<TodoModel | undefined> {
    const [row] = await this.db
      .select()
      .from(todos)
      .where(and(eq(todos.id, id), eq(todos.userId, userId)));
    if (!row) return undefined;
    const [todo] = await this.withLabels([row]);
    return todo;
  }

  async save(userId: string, todo: TodoModel, event?: TodoEventModel): Promise<TodoModel> {
    const { labelIds, ...row } = todo;
    await this.db.transaction(async (tx) => {
      const result = await tx
        .insert(todos)
        .values({ ...row, userId })
        // An id that exists under another owner is left untouched
        .onConflictDoUpdate({ target: todos.id, set: row, setWhere: eq(todos.userId, userId) });
      // Stop before touching its labels too; throwing rolls the transaction back
      if (result.rowsAffected === 0) throw new Error(`Todo ${todo.id} belongs to another user`);

      // Links to deleted labels are left for the outbox worker, which records their removal
      const existing = tx.select({ id: labels.id }).from(labels);
      await tx.delete(todoLabels).where(and(eq(todoLabels.todoId, todo.id), inArray(todoLabels.labelId, existing)));
      if (labelIds.length > 0) {
        // Checked here because `label_id` has no foreign key
        const found = await tx.select({ id: labels.id }).from(labels).where(inArray(labels.id, labelIds));
        if (found.length !== labelIds.length) throw new Error(`Todo ${todo.id} refers to a missing label`);
        await tx.insert(todoLabels).values(labelIds.map((labelId) => ({ todoId: todo.id, labelId })));
      }
      if (event) await tx.insert(todoEvents).values({ ...event, userId });
    });
    return todo;
  }

  async delete(userId: string, id: string, event?: TodoEventModel): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const result = await tx.delete(todos).where(and(eq(todos.id, id), eq(todos.userId, userId)));
      const deleted = result.rowsAffected > 0;
      if (deleted && event) await tx.insert(todoEvents).values({ ...event, userId });
      return deleted;
    });
  }

  async detachLabel(message: OutboxMessageModel, record: (todo: TodoModel) => TodoEventModel): Promise<void> {
    const { userId, payload } = message;
    await this.db.transaction(async (tx) => {
      const claimed = await tx.delete(outbox).where(eq(outbox.id, message.id));
      if (claimed.rowsAffected === 0) return;

      const withLabel = tx
        .select({ id: todoLabels.todoId })
        .from(todoLabels)
        .where(eq(todoLabels.labelId, payload.labelId));
      const rows = await tx
        .select()
        .from(todos)
        .where(and(eq(todos.userId, userId), inArray(todos.id, withLabel)))
        .orderBy(sql`rowid`);
      // One at a time: a single statement could exceed SQLite's limit on parameters
      for (const todo of await this.withLabels(rows, tx)) {
        await tx.insert(todoEvents).values({ ...record(todo), userId });
        await tx.delete(todoLabels).where(and(eq(todoLabels.todoId, todo.id), eq(todoLabels.labelId, payload.labelId)));
      }
    });
  }
}
