import type { FastifyInstance, onRequestAsyncHookHandler } from 'fastify';
import { currentUser } from '../auth/auth.controller.js';
import { LIMITS } from '../input.js';
import type { UpdateSettingsDTO } from './settings.dto.js';
import { DATE_FORMATS, LANGUAGES, TIME_FORMATS } from './settings.model.js';
import type { SettingsService } from './settings.service.js';

export const registerSettingsRoutes = (
  app: FastifyInstance,
  service: SettingsService,
  requireUser: onRequestAsyncHookHandler,
): void => {
  const signedIn = { onRequest: requireUser };

  app.get('/me/settings', signedIn, async (req) => service.get(currentUser(req).id));

  app.patch<{ Body: UpdateSettingsDTO }>(
    '/me/settings',
    {
      ...signedIn,
      schema: {
        body: {
          type: 'object',
          properties: {
            language: { type: 'string', enum: LANGUAGES },
            // Checked against the runtime's IANA database by the service
            timeZone: { type: 'string', maxLength: LIMITS.timeZoneLength },
            dateFormat: { type: 'string', enum: DATE_FORMATS },
            timeFormat: { type: 'string', enum: TIME_FORMATS },
          },
          minProperties: 1,
          additionalProperties: false,
        },
      },
    },
    async (req) => service.update(currentUser(req).id, req.body),
  );
};
