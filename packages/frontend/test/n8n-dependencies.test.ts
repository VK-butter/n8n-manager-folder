// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { N8nRestClient } from '../src/host/n8n-client.js';

describe('N8nRestClient.getWorkflowDependencies', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns {} immediately without calling fetch when workflowIds is empty', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const client = new N8nRestClient('rest');
    const result = await client.getWorkflowDependencies([]);

    expect(result).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('chunks >100 workflow IDs (250 -> [100, 100, 50]) and merges dependency maps', async () => {
    const batchSizes: number[] = [];
    const requests: Array<{ url: string; method?: string; resourceType?: string }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          resourceIds?: string[];
          resourceType?: string;
        };
        const ids = body.resourceIds ?? [];
        batchSizes.push(ids.length);
        requests.push({
          url: String(input),
          method: init?.method,
          resourceType: body.resourceType,
        });

        const data: Record<string, { dependencies: Array<{ id: string; type: string }> }> = {};
        for (const id of ids) {
          data[id] = { dependencies: [{ id: `callee-${id}`, type: 'workflowCall' }] };
        }
        return new Response(JSON.stringify({ data }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const client = new N8nRestClient('rest');
    const ids = Array.from({ length: 250 }, (_, i) => `wf-${i}`);
    const merged = await client.getWorkflowDependencies(ids);

    expect(batchSizes).toEqual([100, 100, 50]);
    expect(requests).toEqual([
      { url: '/rest/workflow-dependencies/details', method: 'POST', resourceType: 'workflow' },
      { url: '/rest/workflow-dependencies/details', method: 'POST', resourceType: 'workflow' },
      { url: '/rest/workflow-dependencies/details', method: 'POST', resourceType: 'workflow' },
    ]);
    expect(Object.keys(merged)).toHaveLength(250);
    expect(merged['wf-0']?.dependencies).toEqual([{ id: 'callee-wf-0', type: 'workflowCall' }]);
    expect(merged['wf-249']?.dependencies).toEqual([
      { id: 'callee-wf-249', type: 'workflowCall' },
    ]);
  });

  it('bounds concurrent chunk requests to at most 4', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const batchSizes: number[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const body = JSON.parse(String(init?.body ?? '{}')) as { resourceIds?: string[] };
        const ids = body.resourceIds ?? [];
        batchSizes.push(ids.length);

        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight -= 1;

        const data: Record<string, { dependencies: Array<{ id: string; type: string }> }> = {};
        for (const id of ids) {
          data[id] = { dependencies: [{ id: `cred-${id}`, type: 'credentialId' }] };
        }
        return new Response(JSON.stringify({ data }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const client = new N8nRestClient('rest');
    const ids = Array.from({ length: 550 }, (_, i) => `wf-${i}`);
    const merged = await client.getWorkflowDependencies(ids);

    expect(batchSizes).toEqual([100, 100, 100, 100, 100, 50]);
    expect(maxInFlight).toBeGreaterThanOrEqual(2);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    expect(Object.keys(merged)).toHaveLength(550);
  });

  it('degrades gracefully to {} on HTTP 404 (older n8n without dependency index)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ message: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const client = new N8nRestClient('rest');
    await expect(client.getWorkflowDependencies(['wf-1', 'wf-2'])).resolves.toEqual({});
  });

  it.each([400, 403, 500])(
    'surfaces HTTP %s error instead of returning {}',
    async (status) => {
      const errorMessage =
        status === 400
          ? 'resourceIds must contain no more than 100 elements'
          : `Request failed (${status})`;

      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify({ message: errorMessage }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      const client = new N8nRestClient('rest');
      await expect(client.getWorkflowDependencies(['wf-1'])).rejects.toMatchObject({
        status,
        message: errorMessage,
      });
    },
  );
});
