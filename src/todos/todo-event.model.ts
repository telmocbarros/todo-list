import type { TodoModel } from './todo.model.js';

export type TTodoEventType = 'created' | 'updated' | 'completed' | 'reopened' | 'deleted';

/** One entry of the audit trail. Never changed once written, and it outlives its todo. */
export interface TodoEventModel {
  id: string;
  todoId: string;
  type: TTodoEventType;
  /** A snapshot of the todo after the change; for `deleted`, as it was just before. */
  payload: { todo: TodoModel };
  createdAt: string;
}
