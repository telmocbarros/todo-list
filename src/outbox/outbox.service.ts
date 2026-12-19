import type { ITodoRepository } from '../todos/todo.repository.js';
import type { TodoAuditService } from '../todos/todo-audit.service.js';
import type { OutboxMessageModel } from './outbox.model.js';
import type { IOutboxRepository } from './outbox.repository.js';

const BATCH_SIZE = 100;

/** Does the work waiting in the outbox. */
export class OutboxService {
  private running?: Promise<number>;

  constructor(
    private readonly outbox: IOutboxRepository,
    private readonly todos: ITodoRepository,
    private readonly audit: TodoAuditService,
    private readonly onError: (error: unknown, message: OutboxMessageModel) => void,
  ) {}

  /**
   * Handles the pending messages one by one, each in its own transaction, and returns how many succeeded.
   * A failed one is reported and stays for the next run. A call during a run joins that run.
   */
  processPending(): Promise<number> {
    this.running ??= this.drain().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async drain(): Promise<number> {
    let processed = 0;
    for (const message of await this.outbox.findPending(BATCH_SIZE)) {
      try {
        const { labelId } = message.payload;
        await this.todos.detachLabel(message, (todo) => this.audit.labelRemoved(todo, labelId, message.createdAt));
        processed += 1;
      } catch (error) {
        this.onError(error, message);
      }
    }
    return processed;
  }
}
