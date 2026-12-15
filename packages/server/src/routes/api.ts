import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  assignWorkflowSchema,
  bulkAssignSchema,
  createFolderSchema,
  createPinSchema,
  createSmartGroupSchema,
  reconcileAssignmentsSchema,
  reorderPinsSchema,
  updateFolderSchema,
  updateSmartGroupSchema,
  type BootstrapResponse,
} from '@n8n-fm/shared';
import type { ZodTypeAny } from 'zod';
import type { N8nSessionAuthenticator } from '../auth/n8n-session-auth.js';
import { StoreError, type FolderStore } from '../store/folder-store.js';

export interface ApiDependencies {
  store: FolderStore;
  authenticator: N8nSessionAuthenticator;
  n8nInternalUrl: string;
  storageDriver: 'sqlite' | 'postgres';
  version: string;
  fetchImpl?: typeof fetch;
}

function sendZodOrStoreError(reply: FastifyReply, err: unknown): void {
  if (err instanceof StoreError) {
    reply.code(err.statusCode).send({
      error: { code: err.code, message: err.message },
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message } });
}

function parseBody<T extends ZodTypeAny>(
  schema: T,
  body: unknown,
  reply: FastifyReply
): ReturnType<T['parse']> | null {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    reply.code(400).send({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: parsed.error.flatten(),
      },
    });
    return null;
  }
  return parsed.data;
}

async function verifyWorkflowMissingInN8n(
  n8nBaseUrl: string,
  workflowId: string,
  cookieHeader: string | undefined,
  browserIdHeader: string | string[] | undefined,
  fetchImpl: typeof fetch
): Promise<boolean> {
  const base = n8nBaseUrl.replace(/\/+$/, '');
  const encodedId = encodeURIComponent(workflowId);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (cookieHeader) headers.cookie = cookieHeader;
  const browserId = Array.isArray(browserIdHeader) ? browserIdHeader[0] : browserIdHeader;
  if (browserId) headers['browser-id'] = browserId;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const existsRes = await fetchImpl(`${base}/rest/workflows/${encodedId}/exists`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (existsRes.status === 200) {
      const payload = (await existsRes.json()) as { data?: { exists?: boolean }; exists?: boolean };
      const exists = payload?.data?.exists ?? payload?.exists;
      return exists === false;
    }

    // Fallback for n8n 2.0.x where /exists does not exist (returns 404 Cannot GET)
    if (existsRes.status === 404) {
      const bodyText = await existsRes.text();
      if (bodyText.includes('Cannot GET')) {
        const wfRes = await fetchImpl(`${base}/rest/workflows/${encodedId}`, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        return wfRes.status === 404;
      }
      return true;
    }

    return false;
  } catch {
    // Fail-safe: never delete an assignment on network or transient errors
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function registerApiRoutes(app: FastifyInstance, deps: ApiDependencies): void {
  const fetchImpl = deps.fetchImpl ?? fetch;

  app.get('/_folder-manager/api/health', async () => {
    return {
      status: 'ok',
      service: 'n8n-manager-folder',
      version: deps.version,
      storage: deps.storageDriver,
    };
  });

  app.register(async (v1) => {
    v1.addHook('preHandler', async (req, reply) => {
      const ok = await deps.authenticator.authenticate(req, reply);
      if (!ok) return reply;
    });

    v1.get('/bootstrap', async (req): Promise<BootstrapResponse> => {
      const user = req.fmUser!;
      const [folders, assignments, pins, smartGroups] = await Promise.all([
        deps.store.listFolders(),
        deps.store.listAssignments(),
        deps.store.listPins(user.id),
        deps.store.listSmartGroups(),
      ]);
      return { user, folders, assignments, pins, smartGroups };
    });

    v1.get('/folders', async () => deps.store.listFolders());

    v1.post('/folders', async (req, reply) => {
      const data = parseBody(createFolderSchema, req.body, reply);
      if (!data) return;
      try {
        const folder = await deps.store.createFolder(data);
        return reply.code(201).send(folder);
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.patch<{ Params: { id: string } }>('/folders/:id', async (req, reply) => {
      const data = parseBody(updateFolderSchema, req.body, reply);
      if (!data) return;
      try {
        return await deps.store.updateFolder(req.params.id, data);
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.delete<{ Params: { id: string } }>('/folders/:id', async (req, reply) => {
      try {
        return await deps.store.deleteFolder(req.params.id);
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.put<{ Params: { workflowId: string } }>(
      '/assignments/:workflowId',
      async (req, reply) => {
        const data = parseBody(assignWorkflowSchema, req.body, reply);
        if (!data) return;
        try {
          const assignment = await deps.store.assignWorkflow(req.params.workflowId, data.folderId);
          return { assignment };
        } catch (err) {
          sendZodOrStoreError(reply, err);
        }
      }
    );

    v1.delete<{ Params: { workflowId: string } }>(
      '/assignments/:workflowId',
      async (req, reply) => {
        try {
          const removedWorkflowIds = await deps.store.removeMissingWorkflows([
            req.params.workflowId,
          ]);
          return { removedWorkflowIds };
        } catch (err) {
          sendZodOrStoreError(reply, err);
        }
      }
    );

    v1.post('/assignments/bulk', async (req, reply) => {
      const data = parseBody(bulkAssignSchema, req.body, reply);
      if (!data) return;
      try {
        const assignments = await deps.store.bulkAssignWorkflows(data);
        return { assignments };
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.post('/assignments/reconcile', async (req, reply) => {
      const data = parseBody(reconcileAssignmentsSchema, req.body, reply);
      if (!data) return;
      try {
        const allAssignments = await deps.store.listAssignments();
        const assignedIds = new Set(allAssignments.map((a) => a.workflowId));
        const candidates = data.candidateWorkflowIds
          ? Array.from(new Set(data.candidateWorkflowIds))
          : Array.from(assignedIds);

        const confirmedMissing: string[] = [];
        for (const wfId of candidates) {
          const isMissing = await verifyWorkflowMissingInN8n(
            deps.n8nInternalUrl,
            wfId,
            req.headers.cookie,
            req.headers['browser-id'],
            fetchImpl
          );
          if (isMissing) {
            confirmedMissing.push(wfId);
          }
        }

        const removedWorkflowIds = data.dryRun
          ? confirmedMissing
          : await deps.store.removeMissingWorkflows(confirmedMissing);

        return {
          checkedCount: candidates.length,
          removedWorkflowIds,
        };
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.get('/pins', async (req) => deps.store.listPins(req.fmUser!.id));

    v1.post('/pins', async (req, reply) => {
      const data = parseBody(createPinSchema, req.body, reply);
      if (!data) return;
      try {
        const pin = await deps.store.createPin(req.fmUser!.id, data);
        return reply.code(201).send(pin);
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.delete<{ Params: { id: string } }>('/pins/:id', async (req, reply) => {
      const deleted = await deps.store.deletePin(req.fmUser!.id, req.params.id);
      if (!deleted) {
        return reply.code(404).send({
          error: { code: 'PIN_NOT_FOUND', message: `Pin ${req.params.id} not found` },
        });
      }
      return { deletedId: req.params.id };
    });

    v1.patch('/pins/reorder', async (req, reply) => {
      const data = parseBody(reorderPinsSchema, req.body, reply);
      if (!data) return;
      return deps.store.reorderPins(req.fmUser!.id, data.orderedIds);
    });

    v1.get('/smart-groups', async () => deps.store.listSmartGroups());

    v1.post('/smart-groups', async (req, reply) => {
      const data = parseBody(createSmartGroupSchema, req.body, reply);
      if (!data) return;
      try {
        const group = await deps.store.createSmartGroup(data);
        return reply.code(201).send(group);
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.patch<{ Params: { id: string } }>('/smart-groups/:id', async (req, reply) => {
      const data = parseBody(updateSmartGroupSchema, req.body, reply);
      if (!data) return;
      try {
        return await deps.store.updateSmartGroup(req.params.id, data);
      } catch (err) {
        sendZodOrStoreError(reply, err);
      }
    });

    v1.delete<{ Params: { id: string } }>('/smart-groups/:id', async (req, reply) => {
      const deleted = await deps.store.deleteSmartGroup(req.params.id);
      if (!deleted) {
        return reply.code(404).send({
          error: {
            code: 'SMART_GROUP_NOT_FOUND',
            message: `Smart Group ${req.params.id} not found`,
          },
        });
      }
      return { deletedId: req.params.id };
    });
  }, { prefix: '/_folder-manager/api/v1' });
}
