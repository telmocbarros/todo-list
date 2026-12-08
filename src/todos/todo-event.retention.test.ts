import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDatabase } from '../db/client.js';
import { todos, users } from '../db/schema.js';
import { createTestUser } from '../test/users.js';
import { UserRepository } from '../users/user.repository.js';
import { TodoEventRepository } from './todo-event.repository.js';
import type { TodoModel } from './todo.model.js';
import { TodoRepository } from './todo.repository.js';

describe('audit trail retention', () => {
  it("keeps a user's events after the account and its todos are deleted", async () => {
    const { db, close } = await createDatabase(':memory:');
    const ada = await createTestUser(new UserRepository(db), 'ada');
    const todo: TodoModel = {
      id: 't1',
      title: 'Buy milk',
      description: '',
      completed: false,
      completedAt: null,
      priority: 'low',
      labelIds: [],
      dueDate: null,
      createdAt: '2030-01-01T00:00:00.000Z',
      updatedAt: '2030-01-01T00:00:00.000Z',
    };
    await new TodoRepository(db).save(ada, todo, {
      id: 'e1',
      todoId: todo.id,
      type: 'created',
      payload: { todo },
      createdAt: todo.createdAt,
    });

    // There is no account deletion yet, so delete the row directly
    await db.delete(users).where(eq(users.id, ada));

    expect(await db.select().from(todos)).toEqual([]);
    expect(await new TodoEventRepository(db).findByTodo(ada, todo.id, { limit: 10 })).toHaveLength(1);
    close();
  });
});
