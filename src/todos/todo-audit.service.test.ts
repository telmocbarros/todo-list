import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError, ValidationError } from '../errors.js';
import { createTestDependencies } from '../test/dependencies.js';
import { createTestUser } from '../test/users.js';
import { TodoAuditService } from './todo-audit.service.js';
import { TodoService } from './todo.service.js';

describe('todo audit trail', () => {
  let service: TodoService;
  let audit: TodoAuditService;
  let ada: string;
  let bob: string;
  let closeDatabase: () => void;
  let now: Date;

  beforeEach(async () => {
    const { todoRepository, todoEventRepository, labelRepository, userRepository, close } =
      await createTestDependencies();
    closeDatabase = close;
    now = new Date('2030-01-01T00:00:00.000Z');
    audit = new TodoAuditService(todoEventRepository, todoRepository);
    service = new TodoService(todoRepository, labelRepository, audit, { now: () => now });
    ada = await createTestUser(userRepository, 'ada');
    bob = await createTestUser(userRepository, 'bob');
  });

  afterEach(() => closeDatabase());

  const trail = async (id: string) => (await audit.list(ada, id, { limit: 100 })).items;
  const types = async (id: string) => (await trail(id)).map((event) => event.type);

  it('records a creation with a snapshot and the time of the change', async () => {
    const todo = await service.create(ada, { title: 'Buy milk' });

    expect(await trail(todo.id)).toEqual([
      {
        id: expect.any(String),
        todoId: todo.id,
        type: 'created',
        payload: { todo },
        createdAt: '2030-01-01T00:00:00.000Z',
      },
    ]);
  });

  it('records updates, completing and reopening, each with the resulting todo', async () => {
    const { id } = await service.create(ada, { title: 'a' });
    await service.update(ada, id, { title: 'b' });
    await service.update(ada, id, { completed: true });
    await service.update(ada, id, { completed: false });

    const events = await trail(id);
    expect(events.map((event) => event.type)).toEqual(['created', 'updated', 'completed', 'reopened']);
    expect(events.map((event) => event.payload.todo.title)).toEqual(['a', 'b', 'b', 'b']);
    expect(events.map((event) => event.payload.todo.completed)).toEqual([false, false, true, false]);
  });

  it('records one event when a change both edits and completes', async () => {
    const { id } = await service.create(ada, { title: 'a' });
    await service.update(ada, id, { title: 'b', completed: true });

    expect(await types(id)).toEqual(['created', 'completed']);
  });

  it('records nothing for an update that changes nothing', async () => {
    const { id } = await service.create(ada, { title: 'a' });
    now = new Date('2030-01-02T00:00:00.000Z');
    await service.update(ada, id, { title: 'a', completed: false });

    expect(await types(id)).toEqual(['created']);
  });

  it('keeps the trail of a deleted todo, ending with its last state', async () => {
    const todo = await service.create(ada, { title: 'a' });
    now = new Date('2030-01-02T00:00:00.000Z');
    await service.remove(ada, todo.id);

    const events = await trail(todo.id);
    expect(events.map((event) => event.type)).toEqual(['created', 'deleted']);
    expect(events[1]).toMatchObject({ payload: { todo }, createdAt: '2030-01-02T00:00:00.000Z' });
  });

  it('is not found for an unknown todo, or one belonging to another user', async () => {
    const { id } = await service.create(ada, { title: 'a' });

    await expect(trail('nope')).rejects.toBeInstanceOf(NotFoundError);
    await expect(audit.list(bob, id, { limit: 100 })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('pages through the trail, oldest first, with an opaque cursor', async () => {
    const { id } = await service.create(ada, { title: 'a' });
    await service.update(ada, id, { title: 'b' });
    await service.update(ada, id, { title: 'c' });

    const first = await audit.list(ada, id, { limit: 2 });
    expect(first.items.map((event) => event.payload.todo.title)).toEqual(['a', 'b']);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(first.items[0]).not.toHaveProperty('position');

    const second = await audit.list(ada, id, { limit: 2, cursor: first.nextCursor ?? undefined });
    expect(second.items.map((event) => event.payload.todo.title)).toEqual(['c']);
    expect(second.nextCursor).toBeNull();
  });

  it('has no next cursor when the trail fits exactly in one page', async () => {
    const { id } = await service.create(ada, { title: 'a' });

    expect((await audit.list(ada, id, { limit: 1 })).nextCursor).toBeNull();
  });

  it('rejects a cursor it did not issue', async () => {
    const { id } = await service.create(ada, { title: 'a' });

    for (const cursor of ['nonsense', Buffer.from('-1').toString('base64url')]) {
      await expect(audit.list(ada, id, { limit: 2, cursor })).rejects.toBeInstanceOf(ValidationError);
    }
  });
});
