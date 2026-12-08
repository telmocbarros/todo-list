import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDependencies } from '../test/dependencies.js';
import { createTestUser } from '../test/users.js';
import type { TodoEventModel, TTodoEventType } from './todo-event.model.js';
import type { ITodoEventRepository } from './todo-event.repository.js';
import type { TodoModel } from './todo.model.js';
import type { ITodoRepository } from './todo.repository.js';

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

const event = (id: string, type: TTodoEventType, createdAt = todo.createdAt): TodoEventModel => ({
  id,
  todoId: todo.id,
  type,
  payload: { todo },
  createdAt,
});

describe('todo events storage', () => {
  let todos: ITodoRepository;
  let events: ITodoEventRepository;
  let ada: string;
  let bob: string;
  let closeDatabase: () => void;

  beforeEach(async () => {
    const { todoRepository, todoEventRepository, userRepository, close } = await createTestDependencies();
    todos = todoRepository;
    events = todoEventRepository;
    closeDatabase = close;
    ada = await createTestUser(userRepository, 'ada');
    bob = await createTestUser(userRepository, 'bob');
  });

  afterEach(() => closeDatabase());

  const all = { limit: 100 };

  it('stores the event given to save, and returns events in the order they were written', async () => {
    await todos.save(ada, todo, event('e2', 'created'));
    // Same timestamp, and ids that sort the other way: insertion order decides
    await todos.save(ada, todo, event('e1', 'updated'));

    const stored = await events.findByTodo(ada, todo.id, all);
    expect(stored).toEqual([
      { ...event('e2', 'created'), position: expect.any(Number) },
      { ...event('e1', 'updated'), position: expect.any(Number) },
    ]);
    expect(stored[0].position).toBeLessThan(stored[1].position);
  });

  it('returns at most `limit` events, starting after a position', async () => {
    for (const id of ['e1', 'e2', 'e3']) await todos.save(ada, todo, event(id, 'updated'));

    const first = await events.findByTodo(ada, todo.id, { limit: 2 });
    const rest = await events.findByTodo(ada, todo.id, { limit: 2, after: first[1].position });

    expect(first.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(rest.map((e) => e.id)).toEqual(['e3']);
  });

  it('keeps the events of a deleted todo, including the deletion', async () => {
    await todos.save(ada, todo, event('e1', 'created'));
    await todos.delete(ada, todo.id, event('e2', 'deleted'));

    expect((await events.findByTodo(ada, todo.id, all)).map((e) => e.type)).toEqual(['created', 'deleted']);
  });

  it("never shows one user another's events", async () => {
    await todos.save(ada, todo, event('e1', 'created'));

    expect(await events.findByTodo(bob, todo.id, all)).toEqual([]);
  });

  it('records nothing when there was nothing to delete', async () => {
    await todos.save(ada, todo);

    expect(await todos.delete(bob, todo.id, event('e1', 'deleted'))).toBe(false);
    expect(await events.findByTodo(bob, todo.id, all)).toEqual([]);
    expect(await events.findByTodo(ada, todo.id, all)).toEqual([]);
  });

  it('rolls the change back when its event cannot be stored', async () => {
    await todos.save(ada, todo, event('e1', 'created'));

    // A duplicate event id makes the insert fail
    await expect(todos.save(ada, { ...todo, title: 'Changed' }, event('e1', 'updated'))).rejects.toThrow();
    await expect(todos.delete(ada, todo.id, event('e1', 'deleted'))).rejects.toThrow();

    expect((await todos.findById(ada, todo.id))?.title).toBe('Buy milk');
  });
});
