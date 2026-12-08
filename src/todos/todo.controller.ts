import type { FastifyInstance, onRequestAsyncHookHandler } from 'fastify';
import { currentUser } from '../auth/auth.controller.js';
import { idParams, type IIdParams } from '../http.js';
import { LIMITS, MULTI_LINE_TEXT, SINGLE_LINE_TEXT, TOKEN } from '../input.js';
import { PRIORITIES } from './priority.js';
import type { ITodoEventPageQuery, TodoAuditService } from './todo-audit.service.js';
import type { CreateTodoDTO, UpdateTodoDTO } from './todo.dto.js';
import type { IHistoryQuery, TodoService } from './todo.service.js';

const dueDate = { type: ['string', 'null'], format: 'date-time' } as const;

const createProperties = {
  title: { type: 'string', maxLength: LIMITS.titleLength, pattern: SINGLE_LINE_TEXT },
  description: { type: 'string', maxLength: LIMITS.descriptionLength, pattern: MULTI_LINE_TEXT },
  priority: { type: 'string', enum: PRIORITIES.map((p) => p.level) },
  labelIds: {
    type: 'array',
    maxItems: LIMITS.labelsPerTodo,
    items: { type: 'string', maxLength: LIMITS.idLength },
  },
  dueDate,
} as const;

// New todos always start incomplete, so `completed` can only be changed afterwards.
// `completedAt` can only be cleared; completing a todo is what sets it.
const patchProperties = {
  ...createProperties,
  completed: { type: 'boolean' },
  completedAt: { type: 'null' },
} as const;

// Shared by the paged lists: the history and a todo's events
const pageQuery = {
  type: 'object',
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: LIMITS.pageSizeMax, default: LIMITS.pageSizeDefault },
    cursor: { type: 'string', maxLength: LIMITS.cursorLength, pattern: TOKEN },
  },
  additionalProperties: false,
} as const;

export const registerTodoRoutes = (
  app: FastifyInstance,
  service: TodoService,
  audit: TodoAuditService,
  requireUser: onRequestAsyncHookHandler,
): void => {
  // Public: the fixed list holds no user data
  app.get('/priorities', async () => PRIORITIES);

  // Every todo route needs a signed-in user, checked before the body is validated
  const signedIn = { onRequest: requireUser };

  // The active list: completed todos move to the history
  app.get('/todos', signedIn, async (req) => service.list(currentUser(req).id));

  app.get<{ Querystring: IHistoryQuery }>(
    '/todos/history',
    { ...signedIn, schema: { querystring: pageQuery } },
    async (req) => service.history(currentUser(req).id, req.query),
  );

  app.get<{ Params: IIdParams }>('/todos/:id', { ...signedIn, schema: { params: idParams } }, async (req) =>
    service.get(currentUser(req).id, req.params.id),
  );

  // The audit trail, oldest first; it can still be read after the todo is deleted
  app.get<{ Params: IIdParams; Querystring: ITodoEventPageQuery }>(
    '/todos/:id/events',
    { ...signedIn, schema: { params: idParams, querystring: pageQuery } },
    async (req) => audit.list(currentUser(req).id, req.params.id, req.query),
  );

  app.post<{ Body: CreateTodoDTO }>(
    '/todos',
    {
      ...signedIn,
      schema: {
        body: {
          type: 'object',
          properties: createProperties,
          required: ['title'],
          additionalProperties: false,
        },
      },
    },
    async (req, reply) => reply.code(201).send(await service.create(currentUser(req).id, req.body)),
  );

  app.patch<{ Params: IIdParams; Body: UpdateTodoDTO }>(
    '/todos/:id',
    {
      ...signedIn,
      schema: {
        params: idParams,
        body: {
          type: 'object',
          properties: patchProperties,
          minProperties: 1,
          additionalProperties: false,
        },
      },
    },
    async (req) => service.update(currentUser(req).id, req.params.id, req.body),
  );

  app.delete<{ Params: IIdParams }>(
    '/todos/:id',
    { ...signedIn, schema: { params: idParams } },
    async (req, reply) => {
      await service.remove(currentUser(req).id, req.params.id);
      return reply.code(204).send();
    },
  );
};
