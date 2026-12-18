// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlugin } from '../src/host/lifecycle.js';
import { N8nRestClient } from '../src/host/n8n-client.js';

describe('N8nRestClient.getWorkflowDependencies chunking', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('chunks workflow IDs in batches of <=100 and merges all dependency entries', async () => {
    const batchSizes: number[] = [];
    const urls: string[] = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(String(input));
      const body = JSON.parse(String(init?.body ?? '{}')) as { resourceIds?: string[] };
      const ids = body.resourceIds ?? [];
      batchSizes.push(ids.length);
      const data: Record<string, { dependencies: Array<{ id: string; type: string }> }> = {};
      for (const id of ids) {
        data[id] = { dependencies: [{ id: `callee-${id}`, type: 'workflowCall' }] };
      }
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const client = new N8nRestClient('rest');
    const ids = Array.from({ length: 450 }, (_, i) => `wf-${i}`);
    const merged = await client.getWorkflowDependencies(ids);

    expect(urls).toEqual([
      '/rest/workflow-dependencies/details',
      '/rest/workflow-dependencies/details',
      '/rest/workflow-dependencies/details',
      '/rest/workflow-dependencies/details',
      '/rest/workflow-dependencies/details',
    ]);
    expect(batchSizes).toEqual([100, 100, 100, 100, 50]);
    expect(Object.keys(merged)).toHaveLength(450);
    expect(merged['wf-0']?.dependencies).toEqual([{ id: 'callee-wf-0', type: 'workflowCall' }]);
    expect(merged['wf-449']?.dependencies).toEqual([
      { id: 'callee-wf-449', type: 'workflowCall' },
    ]);
  });
});

describe('startPlugin lazy data fetching', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/home/workflows');
    const store = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        get length() {
          return store.size;
        },
        clear: () => store.clear(),
        getItem: (k: string) => store.get(k) ?? null,
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        removeItem: (k: string) => store.delete(k),
        setItem: (k: string, v: string) => store.set(k, String(v)),
      },
    });
    delete (window as { n8nExternalHooks?: unknown }).n8nExternalHooks;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete (window as { n8nExternalHooks?: unknown }).n8nExternalHooks;
    vi.restoreAllMocks();
  });

  it('defers folder/workflow/dependency API fetches until the Folder Modal opens', async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === '/_folder-manager/api/v1/bootstrap') {
        return new Response(
          JSON.stringify({
            user: { id: 'u1' },
            folders: [],
            assignments: [],
            pins: [],
            smartGroups: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/rest/tags') {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/rest/workflows')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'wf-1', name: 'Flow 1', active: false, isArchived: false, tags: [] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/rest/workflow-dependencies/details') {
        return new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const controller = startPlugin();
    try {
      const routeHooks = (
        window as unknown as { n8nExternalHooks?: { main?: { routeChange?: Array<() => void> } } }
      ).n8nExternalHooks?.main?.routeChange;
      expect(routeHooks).toHaveLength(1);
      routeHooks?.forEach((fn) => fn());
      await new Promise((r) => setTimeout(r, 20));

      expect(requestedUrls).toEqual([]);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', altKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 40));

      expect(requestedUrls).toContain('/_folder-manager/api/v1/bootstrap');
      expect(requestedUrls).toContain('/rest/tags');
      expect(requestedUrls.some((u) => u.startsWith('/rest/workflows'))).toBe(true);
      expect(requestedUrls).toContain('/rest/workflow-dependencies/details');
    } finally {
      controller.destroy();
      expect(
        (window as unknown as { n8nExternalHooks?: { main?: { routeChange?: Array<() => void> } } })
          .n8nExternalHooks?.main?.routeChange,
      ).toHaveLength(0);
    }
  });
});
