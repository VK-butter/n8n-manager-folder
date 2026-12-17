import { afterEach, describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';

interface MockState {
  loginStatus: number;
  loginCalls: number;
  lastLoginBrowserId?: string;
  lastExistsBrowserId?: string;
  existsMap: Record<string, boolean | 'legacy-404' | 'error-500'>;
  workflowGetStatus: Record<string, number>;
  failNetwork?: boolean;
}

function createMockFetch(state: MockState): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (state.failNetwork) {
      throw new Error('ECONNREFUSED');
    }

    const url = new URL(String(input));
    const urlPath = url.pathname;
    const headers = new Headers(init?.headers);

    if (urlPath === '/rest/login') {
      state.loginCalls += 1;
      state.lastLoginBrowserId = headers.get('browser-id') ?? undefined;
      if (state.loginStatus !== 200) {
        return new Response(JSON.stringify({ status: 'error', message: 'Unauthorized' }), {
          status: state.loginStatus,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const cookie = headers.get('cookie') ?? '';
      const userId = cookie.includes('user-b') ? 'user-b' : 'user-a';
      return new Response(
        JSON.stringify({ data: { id: userId, email: `${userId}@example.local`, role: 'global:owner' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const existsMatch = urlPath.match(/^\/rest\/workflows\/([^/]+)\/exists$/);
    if (existsMatch) {
      state.lastExistsBrowserId = headers.get('browser-id') ?? undefined;
      const wfId = decodeURIComponent(existsMatch[1]);
      const mode = state.existsMap[wfId];
      if (mode === 'error-500') {
        return new Response('Internal Server Error', { status: 500 });
      }
      if (mode === 'legacy-404') {
        return new Response(`<pre>Cannot GET ${urlPath}</pre>`, {
          status: 404,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ data: { exists: mode !== false } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const wfMatch = urlPath.match(/^\/rest\/workflows\/([^/]+)$/);
    if (wfMatch) {
      const wfId = decodeURIComponent(wfMatch[1]);
      const status = state.workflowGetStatus[wfId] ?? 200;
      return new Response(
        JSON.stringify(status === 200 ? { data: { id: wfId } } : { message: 'Not found' }),
        { status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(null, { status: 404 });
  }) as typeof fetch;
}

describe('Folder Service API & Auth', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('authenticates via GET /rest/login with TTL cache, rejects 401, and fails closed 503', async () => {
    const state: MockState = { loginStatus: 200, loginCalls: 0, existsMap: {}, workflowGetStatus: {} };
    let currentNow = 1_000_000;

    const { app, store } = await createServer({
      sqlitePath: ':memory:',
      authMode: 'n8n-cookie',
      n8nInternalUrl: 'http://n8n.local:5678',
      fetchImpl: createMockFetch(state),
      now: () => currentNow,
    });
    cleanups.push(async () => {
      await app.close();
      await store.close();
    });

    // Health stays unauthenticated
    const health = await app.inject({ method: 'GET', url: '/_folder-manager/api/health' });
    expect(health.statusCode).toBe(200);

    // Missing cookie -> 401
    const unauth = await app.inject({ method: 'GET', url: '/_folder-manager/api/v1/bootstrap' });
    expect(unauth.statusCode).toBe(401);

    // Valid cookie + browser-id -> 200 and cached across consecutive calls
    const ok1 = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers: { cookie: 'n8n-auth=token-a', 'browser-id': 'bid-123' },
    });
    expect(ok1.statusCode).toBe(200);
    expect(ok1.json().user.id).toBe('user-a');
    expect(state.lastLoginBrowserId).toBe('bid-123');

    const ok2 = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers: { cookie: 'n8n-auth=token-a', 'browser-id': 'bid-123' },
    });
    expect(ok2.statusCode).toBe(200);
    expect(state.loginCalls).toBe(1);

    // Advance clock past 30s TTL + 401 from n8n -> cache expires, rejected 401
    currentNow += 31_000;
    state.loginStatus = 401;
    const rejected = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers: { cookie: 'n8n-auth=token-a', 'browser-id': 'bid-123' },
    });
    expect(rejected.statusCode).toBe(401);
    expect(state.loginCalls).toBe(2);

    // n8n internal 500 -> fail-closed 503
    state.loginStatus = 500;
    const down = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers: { cookie: 'n8n-auth=token-a' },
    });
    expect(down.statusCode).toBe(503);
  });

  it('reconciles only workflows positively confirmed missing by n8n (including 2.0.x fallback and dryRun)', async () => {
    const state: MockState = {
      loginStatus: 200,
      loginCalls: 0,
      existsMap: {
        'wf-keep': true,
        'wf-gone': false,
        'wf-legacy-gone': 'legacy-404',
        'wf-transient-err': 'error-500',
      },
      workflowGetStatus: {
        'wf-legacy-gone': 404,
      },
    };

    const { app, store } = await createServer({
      sqlitePath: ':memory:',
      authMode: 'n8n-cookie',
      n8nInternalUrl: 'http://n8n.local:5678',
      fetchImpl: createMockFetch(state),
    });
    cleanups.push(async () => {
      await app.close();
      await store.close();
    });

    const headers = { cookie: 'n8n-auth=token-a' };
    const fRes = await app.inject({
      method: 'POST',
      url: '/_folder-manager/api/v1/folders',
      headers,
      payload: { name: 'Prod' },
    });
    const folderId = fRes.json().id;

    await app.inject({
      method: 'POST',
      url: '/_folder-manager/api/v1/assignments/bulk',
      headers,
      payload: {
        workflowIds: ['wf-keep', 'wf-gone', 'wf-legacy-gone', 'wf-transient-err'],
        folderId,
      },
    });

    const dry = await app.inject({
      method: 'POST',
      url: '/_folder-manager/api/v1/assignments/reconcile',
      headers: { ...headers, 'browser-id': 'bid-rec' },
      payload: { dryRun: true },
    });
    expect(dry.statusCode).toBe(200);
    expect(dry.json().checkedCount).toBe(4);
    expect(dry.json().removedWorkflowIds.sort()).toEqual(['wf-gone', 'wf-legacy-gone']);

    // dryRun left all 4 assignments untouched
    const beforeReal = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers,
    });
    expect(beforeReal.json().assignments).toHaveLength(4);

    const rec = await app.inject({
      method: 'POST',
      url: '/_folder-manager/api/v1/assignments/reconcile',
      headers: { ...headers, 'browser-id': 'bid-rec' },
      payload: { candidateWorkflowIds: ['wf-keep', 'wf-gone', 'wf-legacy-gone', 'wf-transient-err'] },
    });

    expect(rec.statusCode).toBe(200);
    expect(state.lastExistsBrowserId).toBe('bid-rec');
    expect(rec.json().removedWorkflowIds.sort()).toEqual(['wf-gone', 'wf-legacy-gone']);

    const bootstrap = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers,
    });
    expect(
      bootstrap
        .json()
        .assignments.map((a: { workflowId: string }) => a.workflowId)
        .sort()
    ).toEqual(['wf-keep', 'wf-transient-err']);
  });

  it('serves uniform error envelopes, full CRUD + pins/reorder, and omits redundant GET routes', async () => {
    const { app, store } = await createServer({
      sqlitePath: ':memory:',
      authMode: 'none',
    });
    cleanups.push(async () => {
      await app.close();
      await store.close();
    });

    // Removed redundant GET routes return 404
    for (const removed of ['/folders', '/pins', '/smart-groups']) {
      const res = await app.inject({ method: 'GET', url: `/_folder-manager/api/v1${removed}` });
      expect(res.statusCode).toBe(404);
    }

    // Validation error envelope
    const badFolder = await app.inject({
      method: 'POST',
      url: '/_folder-manager/api/v1/folders',
      payload: { name: '   ' },
    });
    expect(badFolder.statusCode).toBe(400);
    expect(badFolder.json().error.code).toBe('VALIDATION_ERROR');

    // Malformed JSON preserves Fastify 400 status with uniform error envelope
    const badJson = await app.inject({
      method: 'POST',
      url: '/_folder-manager/api/v1/folders',
      headers: { 'content-type': 'application/json' },
      payload: '{bad-json',
    });
    expect(badJson.statusCode).toBe(400);
    expect(badJson.json().error).toMatchObject({
      code: expect.any(String),
      message: expect.any(String),
    });

    // Create + cycle detection + delete
    const root = (
      await app.inject({
        method: 'POST',
        url: '/_folder-manager/api/v1/folders',
        payload: { name: 'Root' },
      })
    ).json();
    const child = (
      await app.inject({
        method: 'POST',
        url: '/_folder-manager/api/v1/folders',
        payload: { name: 'Child', parentId: root.id },
      })
    ).json();

    const cycle = await app.inject({
      method: 'PATCH',
      url: `/_folder-manager/api/v1/folders/${root.id}`,
      payload: { parentId: child.id },
    });
    expect(cycle.statusCode).toBe(400);
    expect(cycle.json().error.code).toBe('CYCLE_DETECTED');

    const missingFolder = await app.inject({
      method: 'DELETE',
      url: '/_folder-manager/api/v1/folders/does-not-exist',
    });
    expect(missingFolder.statusCode).toBe(404);
    expect(missingFolder.json().error.code).toBe('FOLDER_NOT_FOUND');

    // Pins create + reorder + delete
    const p1 = (
      await app.inject({
        method: 'POST',
        url: '/_folder-manager/api/v1/pins',
        payload: { targetType: 'folder', targetId: root.id },
      })
    ).json();
    const p2 = (
      await app.inject({
        method: 'POST',
        url: '/_folder-manager/api/v1/pins',
        payload: { targetType: 'workflow', targetId: 'wf-1' },
      })
    ).json();

    const reordered = await app.inject({
      method: 'PATCH',
      url: '/_folder-manager/api/v1/pins/reorder',
      payload: { orderedIds: [p2.id, p1.id] },
    });
    expect(reordered.statusCode).toBe(200);
    expect(reordered.json().map((p: { id: string }) => p.id)).toEqual([p2.id, p1.id]);

    // Folder reorder & reparent route
    const sibling = (
      await app.inject({
        method: 'POST',
        url: '/_folder-manager/api/v1/folders',
        payload: { name: 'Sibling' },
      })
    ).json();

    const reorderedFolders = await app.inject({
      method: 'PATCH',
      url: '/_folder-manager/api/v1/folders/reorder',
      payload: {
        folderId: sibling.id,
        targetParentId: null,
        orderedSiblingIds: [sibling.id, root.id],
      },
    });
    expect(reorderedFolders.statusCode).toBe(200);
    expect(
      reorderedFolders
        .json()
        .filter((f: { parentId: string | null }) => f.parentId === null)
        .map((f: { id: string; sortOrder: number }) => ({ id: f.id, sortOrder: f.sortOrder }))
    ).toEqual([
      { id: sibling.id, sortOrder: 0 },
      { id: root.id, sortOrder: 1 },
    ]);

    const invalidReorder = await app.inject({
      method: 'PATCH',
      url: '/_folder-manager/api/v1/folders/reorder',
      payload: {
        folderId: sibling.id,
        targetParentId: null,
        orderedSiblingIds: [root.id],
      },
    });
    expect(invalidReorder.statusCode).toBe(400);
    expect(invalidReorder.json().error.code).toBe('VALIDATION_ERROR');

    const cycleReorder = await app.inject({
      method: 'PATCH',
      url: '/_folder-manager/api/v1/folders/reorder',
      payload: {
        folderId: root.id,
        targetParentId: child.id,
        orderedSiblingIds: [root.id],
      },
    });
    expect(cycleReorder.statusCode).toBe(400);
    expect(cycleReorder.json().error.code).toBe('CYCLE_DETECTED');

    const missingReorder = await app.inject({
      method: 'PATCH',
      url: '/_folder-manager/api/v1/folders/reorder',
      payload: {
        folderId: 'missing-folder',
        targetParentId: null,
        orderedSiblingIds: ['missing-folder'],
      },
    });
    expect(missingReorder.statusCode).toBe(404);
    expect(missingReorder.json().error.code).toBe('FOLDER_NOT_FOUND');
  });

  it('supports trusted-proxy and none auth modes and validates AUTH_MODE', async () => {
    const { app: proxyApp, store: proxyStore } = await createServer({
      sqlitePath: ':memory:',
      authMode: 'trusted-proxy',
    });
    cleanups.push(async () => {
      await proxyApp.close();
      await proxyStore.close();
    });

    const noHdr = await proxyApp.inject({ method: 'GET', url: '/_folder-manager/api/v1/bootstrap' });
    expect(noHdr.statusCode).toBe(401);

    const withHdr = await proxyApp.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers: { 'remote-user': 'alice' },
    });
    expect(withHdr.statusCode).toBe(200);
    expect(withHdr.json().user.id).toBe('alice');

    const { app: noneApp, store: noneStore } = await createServer({
      sqlitePath: ':memory:',
      authMode: 'none',
    });
    cleanups.push(async () => {
      await noneApp.close();
      await noneStore.close();
    });

    const noneRes = await noneApp.inject({ method: 'GET', url: '/_folder-manager/api/v1/bootstrap' });
    expect(noneRes.statusCode).toBe(200);
    expect(noneRes.json().user.id).toBe('default');

    await expect(
      createServer({ sqlitePath: ':memory:', authMode: 'typo' as 'none' })
    ).rejects.toThrow(/Invalid AUTH_MODE/);
  });
});
