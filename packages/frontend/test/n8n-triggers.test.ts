// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowSummary } from '@n8n-fm/shared';
import { N8nRestClient } from '../src/host/n8n-client.js';

type Row = Record<string, unknown>;

const schedule = (hour: number, type = 'n8n-nodes-base.scheduleTrigger') => ({
  id: `n${hour}`,
  name: 'Trigger',
  type,
  parameters: { rule: { interval: [{ field: 'days', triggerAtHour: hour }] } },
});
const hourOf = (w: { nodes: Array<{ parameters: any }> | null }) =>
  w.nodes![0].parameters.rule.interval[0].triggerAtHour;
const summary = (id: string, extra: Partial<WorkflowSummary> = {}): WorkflowSummary => ({
  id,
  name: `wf ${id}`,
  active: false,
  isArchived: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
  tags: [],
  ...extra,
});

/** Stubs fetch: list pages answer from `rows`, detail requests from `details`. */
function stubFetch(rows: Row[], details: Record<string, Row | number> = {}, extra: Record<string, unknown> = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      const u = new URL(url, 'http://x');
      const json = (body: unknown, status = 200) =>
        ({ ok: status < 400, status, json: async () => body }) as Response;
      if (u.pathname === '/rest/workflows') {
        const take = Number(u.searchParams.get('take'));
        const skip = Number(u.searchParams.get('skip'));
        return json({ count: rows.length, data: rows.slice(skip, skip + take) });
      }
      const id = u.pathname.split('/')[3];
      const d = details[id];
      if (typeof d === 'number') return json({ message: 'boom' }, d);
      if (d) return json({ data: d });
      return json({ message: 'unexpected' }, 500);
    })
  );
  return { calls, ...extra };
}

afterEach(() => vi.unstubAllGlobals());

describe('N8nRestClient.listTriggers', () => {
  it('asks for nodes 100 at a time and never once per workflow', async () => {
    const rows = Array.from({ length: 150 }, (_, i) => ({ id: `w${i}`, nodes: [schedule(9)] }));
    const { calls } = stubFetch(rows);
    const result = await new N8nRestClient().listTriggers(rows.map((r) => summary(r.id as string)));
    expect(calls).toHaveLength(2);
    expect(JSON.parse(new URL(calls[0].split(' ')[1], 'http://x').searchParams.get('select')!)).toEqual([
      'id',
      'nodes',
    ]);
    expect(result).toHaveLength(150);
    expect(hourOf(result[149])).toBe(9);
  });

  it('uses the published nodes when the draft differs', async () => {
    const { calls } = stubFetch([{ id: 'a', nodes: [schedule(10)] }], {
      a: { id: 'a', activeVersion: { nodes: [schedule(9)] } },
    });
    const result = await new N8nRestClient().listTriggers([
      summary('a', { active: true, versionId: 'v2', activeVersionId: 'v1' }),
    ]);
    expect(hourOf(result[0])).toBe(9);
    expect(calls.some((c) => c.includes('/rest/workflows/a'))).toBe(true);
  });

  it('uses the draft of a switched off workflow without a second request', async () => {
    const { calls } = stubFetch([{ id: 'a', nodes: [schedule(10)] }]);
    const result = await new N8nRestClient().listTriggers([
      summary('a', { versionId: 'v2', activeVersionId: null }),
    ]);
    expect(hourOf(result[0])).toBe(10);
    expect(calls).toHaveLength(1);
  });

  it('uses the draft when it equals the published version', async () => {
    const { calls } = stubFetch([{ id: 'a', nodes: [schedule(10)] }]);
    await new N8nRestClient().listTriggers([
      summary('a', { active: true, versionId: 'v1', activeVersionId: 'v1' }),
    ]);
    expect(calls).toHaveLength(1);
  });

  it('returns nodes: null when the published version cannot be loaded', async () => {
    stubFetch(
      [
        { id: 'a', nodes: [schedule(10)] },
        { id: 'b', nodes: [schedule(7)] },
      ],
      { a: 500 }
    );
    const result = await new N8nRestClient().listTriggers([
      summary('a', { active: true, versionId: 'v2', activeVersionId: 'v1' }),
      summary('b'),
    ]);
    expect(result[0]).toEqual({ workflowId: 'a', nodes: null });
    expect(hourOf(result[1])).toBe(7);
  });

  it('rejects when a list request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    await expect(new N8nRestClient().listTriggers([summary('a')])).rejects.toThrow();
  });

  it('gives null to a workflow missing from the list or without nodes', async () => {
    stubFetch([
      { id: 'a', nodes: [schedule(9)] },
      { id: 'b' },
    ]);
    const result = await new N8nRestClient().listTriggers([summary('a'), summary('b'), summary('c')]);
    expect(hourOf(result[0])).toBe(9);
    expect(result[1].nodes).toBeNull();
    expect(result[2].nodes).toBeNull();
  });

  it('throws when the list has no nodes field', async () => {
    stubFetch([{ id: 'a' }, { id: 'b' }]);
    await expect(new N8nRestClient().listTriggers([summary('a'), summary('b')])).rejects.toThrow(/nodes/);
  });

  it('skips archived workflows', async () => {
    stubFetch([
      { id: 'a', nodes: [schedule(9)] },
      { id: 'b', nodes: [schedule(9)] },
    ]);
    const result = await new N8nRestClient().listTriggers([summary('a', { isArchived: true }), summary('b')]);
    expect(result.map((r) => r.workflowId)).toEqual(['b']);
  });

  it('keeps only trigger nodes', async () => {
    stubFetch([
      {
        id: 'a',
        nodes: [
          { id: '1', name: 'Set', type: 'n8n-nodes-base.set', parameters: {} },
          { id: '2', name: 'Old', type: 'n8n-nodes-base.cron', parameters: {} },
          { id: '3', name: 'Every', type: 'n8n-nodes-base.interval', parameters: {} },
          { id: '4', name: 'Hook', type: 'n8n-nodes-base.webhook', parameters: {} },
          schedule(9, 'n8n-nodes-base.ScheduleTrigger'),
        ],
      },
    ]);
    const [w] = await new N8nRestClient().listTriggers([summary('a')]);
    expect(w.nodes!.map((n) => n.id)).toEqual(['2', '3', '4', 'n9']);
  });

  it('loads published versions at most 5 at a time', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, nodes: [] }));
    let running = 0;
    let peak = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(url, 'http://x');
        const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
        if (u.pathname === '/rest/workflows') return json({ count: 12, data: rows });
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 5));
        running -= 1;
        return json({ data: { activeVersion: { nodes: [] } } });
      })
    );
    await new N8nRestClient().listTriggers(
      rows.map((r) => summary(r.id, { active: true, versionId: 'v2', activeVersionId: 'v1' }))
    );
    expect(peak).toBe(5);
  });
});

describe('N8nRestClient.listWorkflows', () => {
  it('reads the workflow time zone and treats DEFAULT as none', async () => {
    stubFetch([
      { id: 'a', name: 'a', activeVersionId: 'v1', settings: { timezone: 'Asia/Tokyo' } },
      { id: 'b', name: 'b', settings: { timezone: 'DEFAULT' } },
      { id: 'c', name: 'c' },
    ]);
    const list = await new N8nRestClient().listWorkflows();
    expect(list.map((w) => w.timezone)).toEqual(['Asia/Tokyo', undefined, undefined]);
    expect(list[0].activeVersionId).toBe('v1');
  });
});

describe('N8nRestClient.activateVersion', () => {
  it('activates exactly the version it was given, and fails when n8n answers 404', async () => {
    const { calls } = stubFetch([], { a: { ok: 1 } });
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    await new N8nRestClient().activateVersion('a', 'v1');
    expect(calls).toEqual(['POST /rest/workflows/a/activate']);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ versionId: 'v1' });

    stubFetch([], { a: 404 });
    await expect(new N8nRestClient().activateVersion('a', 'v1')).rejects.toThrow();
    const methods = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[1]?.method);
    expect(methods).toEqual(['POST']);
  });
});

describe('N8nRestClient.getInstanceTimezone', () => {
  const settings = (res: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async () => res as Response));

  it('reads the instance zone', async () => {
    settings({ ok: true, status: 200, json: async () => ({ data: { timezone: 'Europe/Berlin' } }) });
    expect(await new N8nRestClient().getInstanceTimezone()).toBe('Europe/Berlin');
  });

  it('falls back to the browser zone on failure or a missing value', async () => {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    settings({ ok: false, status: 401, json: async () => ({}) });
    expect(await new N8nRestClient().getInstanceTimezone()).toBe(browser);
    settings({ ok: true, status: 200, json: async () => ({ data: {} }) });
    expect(await new N8nRestClient().getInstanceTimezone()).toBe(browser);
  });

  it('falls back to the browser zone on a value that Intl cannot use', async () => {
    settings({ ok: true, status: 200, json: async () => ({ data: { timezone: 'Mars/Olympus' } }) });
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(await new N8nRestClient().getInstanceTimezone()).toBe(browser);
  });
});
