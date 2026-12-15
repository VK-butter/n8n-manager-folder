import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';

interface MockState {
  loginStatus: number;
  loginCalls: number;
  lastLoginBrowserId?: string;
  lastExistsBrowserId?: string;
  existsMap: Record<string, boolean | 'legacy-404'>;
  workflowGetStatus: Record<string, number>;
}

async function startMockN8n(state: MockState): Promise<{ url: string; close: () => Promise<void> }> {
  const srv = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/rest/login') {
      state.loginCalls += 1;
      state.lastLoginBrowserId = req.headers['browser-id'] as string | undefined;
      if (state.loginStatus !== 200) {
        res.writeHead(state.loginStatus, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: 'Unauthorized' }));
        return;
      }
      const cookie = req.headers.cookie || '';
      const userId = cookie.includes('user-b') ? 'user-b' : 'user-a';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { id: userId, email: `${userId}@example.local`, role: 'global:owner' } }));
      return;
    }

    const existsMatch = urlPath.match(/^\/rest\/workflows\/([^/]+)\/exists$/);
    if (existsMatch) {
      state.lastExistsBrowserId = req.headers['browser-id'] as string | undefined;
      const wfId = decodeURIComponent(existsMatch[1]);
      const mode = state.existsMap[wfId];
      if (mode === 'legacy-404') {
        res.writeHead(404, { 'Content-Type': 'text/html' });
        res.end(`<pre>Cannot GET ${urlPath}</pre>`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { exists: mode !== false } }));
      return;
    }

    const wfMatch = urlPath.match(/^\/rest\/workflows\/([^/]+)$/);
    if (wfMatch) {
      const wfId = decodeURIComponent(wfMatch[1]);
      const status = state.workflowGetStatus[wfId] ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status === 200 ? { data: { id: wfId } } : { message: 'Not found' }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind mock server');
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        srv.closeAllConnections?.();
        srv.close(() => resolve());
      }),
  };
}

describe('Folder Service API & Auth', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('authenticates via GET /rest/login with 30s cache, rejects 401, and fails closed 503', async () => {
    const state: MockState = { loginStatus: 200, loginCalls: 0, existsMap: {}, workflowGetStatus: {} };
    const mock = await startMockN8n(state);
    cleanups.push(mock.close);

    const { app, store, authenticator } = await createServer({
      sqlitePath: ':memory:',
      authMode: 'n8n-cookie',
      n8nInternalUrl: mock.url,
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

    // Cache clear + 401 from n8n -> 401
    authenticator.clearCache();
    state.loginStatus = 401;
    const rejected = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers: { cookie: 'n8n-auth=token-a' },
    });
    expect(rejected.statusCode).toBe(401);

    // n8n internal 500 -> fail-closed 503
    state.loginStatus = 500;
    const down = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers: { cookie: 'n8n-auth=token-a' },
    });
    expect(down.statusCode).toBe(503);
  });

  it('reconciles only workflows positively confirmed missing by n8n (including 2.0.x fallback)', async () => {
    const state: MockState = {
      loginStatus: 200,
      loginCalls: 0,
      existsMap: {
        'wf-keep': true,
        'wf-gone': false,
        'wf-legacy-gone': 'legacy-404',
      },
      workflowGetStatus: {
        'wf-legacy-gone': 404,
      },
    };
    const mock = await startMockN8n(state);
    cleanups.push(mock.close);

    const { app, store } = await createServer({
      sqlitePath: ':memory:',
      authMode: 'n8n-cookie',
      n8nInternalUrl: mock.url,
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
      payload: { workflowIds: ['wf-keep', 'wf-gone', 'wf-legacy-gone'], folderId },
    });

    const rec = await app.inject({
      method: 'POST',
      url: '/_folder-manager/api/v1/assignments/reconcile',
      headers: { ...headers, 'browser-id': 'bid-rec' },
      payload: { candidateWorkflowIds: ['wf-keep', 'wf-gone', 'wf-legacy-gone'] },
    });

    expect(rec.statusCode).toBe(200);
    expect(state.lastExistsBrowserId).toBe('bid-rec');
    expect(rec.json().removedWorkflowIds.sort()).toEqual(['wf-gone', 'wf-legacy-gone']);

    const bootstrap = await app.inject({
      method: 'GET',
      url: '/_folder-manager/api/v1/bootstrap',
      headers,
    });
    expect(bootstrap.json().assignments.map((a: { workflowId: string }) => a.workflowId)).toEqual([
      'wf-keep',
    ]);
  });

  it('supports trusted-proxy and none auth modes', async () => {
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
  });
});
