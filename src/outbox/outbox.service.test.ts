import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { LabelService } from '../labels/label.service.js';
import { createTestDependencies } from '../test/dependencies.js';
import { createTestUser } from '../test/users.js';
import { TodoService } from '../todos/todo.service.js';
import { TodoAuditService } from '../todos/todo-audit.service.js';
import type { OutboxMessageModel } from './outbox.model.js';
import { OutboxService } from './outbox.service.js';

describe('OutboxService: deleted labels', () => {
  const color = '#000000';
  let dependencies: Awaited<ReturnType<typeof createTestDependencies>>;
  let labels: LabelService;
  let todos: TodoService;
  let audit: TodoAuditService;
  let outbox: OutboxService;
  let onError: Mock<(error: unknown, message: OutboxMessageModel) => void>;
  let ada: string;
  let now: Date;

  beforeEach(async () => {
    dependencies = await createTestDependencies();
    const { todoRepository, todoEventRepository, labelRepository, outboxRepository, userRepository } = dependencies;
    now = new Date('2030-01-01T00:00:00.000Z');
    const clock = { now: () => now };
    audit = new TodoAuditService(todoEventRepository, todoRepository);
    labels = new LabelService(labelRepository, clock);
    todos = new TodoService(todoRepository, labelRepository, audit, clock);
    onError = vi.fn<(error: unknown, message: OutboxMessageModel) => void>();
    outbox = new OutboxService(outboxRepository, todoRepository, audit, onError);
    ada = await createTestUser(userRepository, 'ada');
  });

  afterEach(() => dependencies.close());

  const trail = async (id: string) => (await audit.list(ada, id, { limit: 10 })).items;
  const pending = () => dependencies.outboxRepository.findPending(10);
  const addLabel = (name: string) => labels.create(ada, { name, color });

  it('hides the label at once, and records nothing until the message is processed', async () => {
    const a = await addLabel('a');
    const todo = await todos.create(ada, { title: 't', labelIds: [a.id] });

    await labels.remove(ada, a.id);

    expect((await todos.get(ada, todo.id)).labelIds).toEqual([]);
    expect(await trail(todo.id)).toHaveLength(1);
    expect(await pending()).toHaveLength(1);
  });

  it('records an update on each todo that had the label, dated at the deletion, then drops the message', async () => {
    const a = await addLabel('a');
    const b = await addLabel('b');
    const open = await todos.create(ada, { title: 'open', labelIds: [a.id, b.id] });
    const done = await todos.create(ada, { title: 'done', labelIds: [a.id] });
    await todos.update(ada, done.id, { completed: true });
    const other = await todos.create(ada, { title: 'other', labelIds: [b.id] });
    now = new Date('2030-01-02T00:00:00.000Z');
    await labels.remove(ada, a.id);

    expect(await outbox.processPending()).toBe(1);

    for (const id of [open.id, done.id]) {
      expect((await trail(id)).at(-1)).toMatchObject({
        type: 'updated',
        createdAt: '2030-01-02T00:00:00.000Z',
        payload: { todo: await todos.get(ada, id) },
      });
    }
    expect(await trail(other.id)).toHaveLength(1);
    expect(await pending()).toEqual([]);
  });

  it('records each removal once, however often it runs, even at the same time', async () => {
    const a = await addLabel('a');
    const todo = await todos.create(ada, { title: 't', labelIds: [a.id] });
    await labels.remove(ada, a.id);

    await Promise.all([outbox.processPending(), outbox.processPending()]);
    await outbox.processPending();

    expect(await trail(todo.id)).toHaveLength(2);
  });

  it('still records the removal on a todo edited while the message was waiting', async () => {
    const a = await addLabel('a');
    const todo = await todos.create(ada, { title: 't', labelIds: [a.id] });
    await labels.remove(ada, a.id);
    await todos.update(ada, todo.id, { title: 'edited', labelIds: [] });

    await outbox.processPending();

    expect((await trail(todo.id)).map((e) => [e.type, e.payload.todo.title])).toEqual([
      ['created', 't'],
      ['updated', 'edited'],
      ['updated', 'edited'],
    ]);
  });

  it('keeps a failing message for the next run, reports it, and carries on with the others', async () => {
    const a = await addLabel('a');
    const b = await addLabel('b');
    const first = await todos.create(ada, { title: 'first', labelIds: [a.id] });
    const second = await todos.create(ada, { title: 'second', labelIds: [b.id] });
    await labels.remove(ada, a.id);
    now = new Date('2030-01-02T00:00:00.000Z');
    await labels.remove(ada, b.id);
    const failure = new Error('disk full');
    vi.spyOn(audit, 'labelRemoved').mockImplementationOnce(() => {
      throw failure;
    });

    expect(await outbox.processPending()).toBe(1);

    expect(onError).toHaveBeenCalledWith(failure, expect.objectContaining({ payload: { labelId: a.id } }));
    expect(await trail(first.id)).toHaveLength(1);
    expect(await trail(second.id)).toHaveLength(2);
    expect(await pending()).toHaveLength(1);

    await outbox.processPending();
    expect(await trail(first.id)).toHaveLength(2);
    expect(await pending()).toEqual([]);
  });
});
