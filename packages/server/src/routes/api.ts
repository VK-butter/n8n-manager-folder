import type { FastifyInstance } from 'fastify';
import {
  assignWorkflowSchema,
  bulkAssignSchema,
  createFolderSchema,
  createPinSchema,
  createSmartGroupSchema,
  reconcileAssignmentsSchema,
  reorderFoldersSchema,
  reorderPinsSchema,
  updateFolderSchema,
  updateSmartGroupSchema,
  type ApiErrorEnvelope,
  type AuthenticatedUser,
  type BootstrapResponse,
} from '@n8n-fm/shared';
import { ZodError, type ZodTypeAny } from 'zod';
import type { N8nGateway } from '../n8n/n8n-gateway.js';
import { StoreError, type FolderStore, type StoreErrorCode } from '../store/folder-store.js';

declare module 'fastify' {
  interface FastifyRequest {
    fmUser?: AuthenticatedUser;
  }
}

export interface ApiDependencies {
  store: FolderStore;
  gateway: N8nGateway;
  storageDriver: 'sqlite' | 'postgres';
  version: string;
}

function mapStoreErrorToStatus(code: StoreErrorCode): number {
  switch (code) {
    case 'FOLDER_NOT_FOUND':
    case 'PARENT_NOT_FOUND':
    case 'SMART_GROUP_NOT_FOUND':
      return 404;
    case 'CYCLE_DETECTED':
    case 'MAX_DEPTH_EXCEEDED':
      return 400;
    case 'POSTGRES_NOT_IMPLEMENTED':
      return 501;
    case 'STORE_NOT_INITIALIZED':
    case 'INVALID_CONFIG':
    default:
      return 500;
  }
}

function parseBody<T extends ZodTypeAny>(schema: T, body: unknown): ReturnType<T['parse']> {
  return schema.parse(body ?? {});
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function registerApiRoutes(app: FastifyInstance, deps: ApiDependencies): void {
  app.get('/_folder-manager/api/health', async () => {
    return {
      status: 'ok',
      service: 'n8n-manager-folder',
      version: deps.version,
      storage: deps.storageDriver,
    };
  });

  app.register(
    async (v1) => {
      v1.setErrorHandler((err, _req, reply) => {
        if (err instanceof ZodError) {
          const envelope: ApiErrorEnvelope = {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid request body',
              details: err.flatten(),
            },
          };
          return reply.code(400).send(envelope);
        }

        if (err instanceof StoreError) {
          const envelope: ApiErrorEnvelope = {
            error: { code: err.code, message: err.message },
          };
          return reply.code(mapStoreErrorToStatus(err.code)).send(envelope);
        }

        const fastifyErr = err as { statusCode?: number; code?: string };
        if (
          typeof fastifyErr?.statusCode === 'number' &&
          fastifyErr.statusCode >= 400 &&
          fastifyErr.statusCode < 500
        ) {
          const envelope: ApiErrorEnvelope = {
            error: {
              code: fastifyErr.code || 'BAD_REQUEST',
              message: err instanceof Error ? err.message : 'Bad request',
            },
          };
          return reply.code(fastifyErr.statusCode).send(envelope);
        }

        const message = err instanceof Error ? err.message : 'Unexpected server error';
        const envelope: ApiErrorEnvelope = {
          error: { code: 'INTERNAL_ERROR', message },
        };
        return reply.code(500).send(envelope);
      });

      v1.addHook('preHandler', async (req, reply) => {
        const result = await deps.gateway.authenticateSession({
          cookieHeader: req.headers.cookie,
          browserId: singleHeader(req.headers['browser-id']),
          trustedProxyUser: singleHeader(req.headers[deps.gateway.trustedProxyHeaderName]),
        });
        if (!result.ok) {
          const status = result.code === 'UNAUTHORIZED' ? 401 : 503;
          const envelope: ApiErrorEnvelope = {
            error: { code: result.code, message: result.message },
          };
          return reply.code(status).send(envelope);
        }
        req.fmUser = result.user;
      });

      v1.get('/bootstrap', async (req): Promise<BootstrapResponse> => {
        const user = req.fmUser!;
        const [folders, deletedFolders, assignments, pins, smartGroups] = await Promise.all([
          deps.store.listFolders(),
          deps.store.listDeletedFolders(),
          deps.store.listAssignments(),
          deps.store.listPins(user.id),
          deps.store.listSmartGroups(),
        ]);
        return { user, folders, deletedFolders, assignments, pins, smartGroups };
      });

      v1.post('/folders', async (req, reply) => {
        const data = parseBody(createFolderSchema, req.body);
        const folder = await deps.store.createFolder(data);
        return reply.code(201).send(folder);
      });

      v1.patch('/folders/reorder', async (req) => {
        const data = parseBody(reorderFoldersSchema, req.body);
        return deps.store.reorderFolders(data);
      });

      v1.patch<{ Params: { id: string } }>('/folders/:id', async (req) => {
        const data = parseBody(updateFolderSchema, req.body);
        return deps.store.updateFolder(req.params.id, data);
      });

      v1.delete<{ Params: { id: string } }>('/folders/:id', async (req) => {
        const user = req.fmUser!;
        return deps.store.deleteFolder(req.params.id, user.email ?? user.id);
      });

      v1.post<{ Params: { id: string } }>('/folders/:id/restore', async (req) => {
        return deps.store.restoreFolder(req.params.id);
      });

      v1.put<{ Params: { workflowId: string } }>('/assignments/:workflowId', async (req) => {
        const data = parseBody(assignWorkflowSchema, req.body);
        const assignment = await deps.store.assignWorkflow(req.params.workflowId, data.folderId);
        return { assignment };
      });

      v1.delete<{ Params: { workflowId: string } }>('/assignments/:workflowId', async (req) => {
        const removedWorkflowIds = await deps.store.removeMissingWorkflows([req.params.workflowId]);
        return { removedWorkflowIds };
      });

      v1.post('/assignments/bulk', async (req) => {
        const data = parseBody(bulkAssignSchema, req.body);
        const assignments = await deps.store.bulkAssignWorkflows(data);
        return { assignments };
      });

      v1.post('/assignments/reconcile', async (req) => {
        const data = parseBody(reconcileAssignmentsSchema, req.body);
        return deps.gateway.reconcileWorkflows(deps.store, {
          candidateWorkflowIds: data.candidateWorkflowIds,
          dryRun: data.dryRun,
          cookieHeader: req.headers.cookie,
          browserId: singleHeader(req.headers['browser-id']),
        });
      });

      v1.post('/pins', async (req, reply) => {
        const data = parseBody(createPinSchema, req.body);
        const pin = await deps.store.createPin(req.fmUser!.id, data);
        return reply.code(201).send(pin);
      });

      v1.delete<{ Params: { id: string } }>('/pins/:id', async (req, reply) => {
        const deleted = await deps.store.deletePin(req.fmUser!.id, req.params.id);
        if (!deleted) {
          const envelope: ApiErrorEnvelope = {
            error: { code: 'PIN_NOT_FOUND', message: `Pin ${req.params.id} not found` },
          };
          return reply.code(404).send(envelope);
        }
        return { deletedId: req.params.id };
      });

      v1.patch('/pins/reorder', async (req) => {
        const data = parseBody(reorderPinsSchema, req.body);
        return deps.store.reorderPins(req.fmUser!.id, data.orderedIds);
      });

      v1.post('/smart-groups', async (req, reply) => {
        const data = parseBody(createSmartGroupSchema, req.body);
        const group = await deps.store.createSmartGroup(data);
        return reply.code(201).send(group);
      });

      v1.patch<{ Params: { id: string } }>('/smart-groups/:id', async (req) => {
        const data = parseBody(updateSmartGroupSchema, req.body);
        return deps.store.updateSmartGroup(req.params.id, data);
      });

      v1.delete<{ Params: { id: string } }>('/smart-groups/:id', async (req, reply) => {
        const deleted = await deps.store.deleteSmartGroup(req.params.id);
        if (!deleted) {
          const envelope: ApiErrorEnvelope = {
            error: {
              code: 'SMART_GROUP_NOT_FOUND',
              message: `Smart Group ${req.params.id} not found`,
            },
          };
          return reply.code(404).send(envelope);
        }
        return { deletedId: req.params.id };
      });
    },
    { prefix: '/_folder-manager/api/v1' }
  );
}
