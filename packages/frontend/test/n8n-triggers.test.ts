// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowSummary } from '../src/domain/workflows.js';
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
      'versionId',
      'activeVersionId',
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
    expect(result[0]).toEqual({ workflowId: 'a', published: true, versionId: 'v1', nodes: null });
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

  it('lets the row that the nodes come from say whether they are published', async () => {
    const { calls } = stubFetch(
      [
        { id: 'a', versionId: 'v2', activeVersionId: 'v1', nodes: [schedule(10)] }, // edited after the earlier list
        { id: 'b', versionId: 'v2', activeVersionId: 'v2', nodes: [schedule(11)] }, // published after it
        { id: 'c', versionId: 'v2', activeVersionId: null, nodes: [schedule(12)] }, // switched off after it
      ],
      { a: { id: 'a', activeVersionId: 'v1', activeVersion: { nodes: [schedule(9)] } } },
    );
    const result = await new N8nRestClient().listTriggers([
      summary('a', { active: true, versionId: 'v1', activeVersionId: 'v1' }),
      summary('b', { active: true, versionId: 'v2', activeVersionId: 'v1' }),
      summary('c', { active: true, versionId: 'v2', activeVersionId: 'v1' }),
    ]);
    expect(result.map(hourOf)).toEqual([9, 11, 12]);
    expect(calls).toHaveLength(2);
  });

  it('reads a published version once, until another one runs', async () => {
    const rows: Row[] = [
      { id: 'a', versionId: 'v2', activeVersionId: 'v1', nodes: [schedule(10)] },
      { id: 'b', versionId: 'v2', activeVersionId: 'v1', nodes: [schedule(10)] },
    ];
    const details: Record<string, Row | number> = {
      a: { id: 'a', activeVersionId: 'v1', activeVersion: { nodes: [schedule(9)] } },
      b: 500,
    };
    const { calls } = stubFetch(rows, details);
    const client = new N8nRestClient();
    const list = [summary('a'), summary('b')];
    const read = async () => {
      calls.length = 0;
      const result = await client.listTriggers(list);
      return [calls.filter((c) => /workflows\/./.test(c)).map((c) => c.at(-1)), result.map((w) => w.nodes && hourOf(w))];
    };
    expect(await read()).toEqual([['a', 'b'], [9, null]]);
    expect(await read()).toEqual([['b'], [9, null]]); // a failure is not kept
    details.b = { id: 'b', activeVersionId: 'v1', activeVersion: { nodes: [schedule(7)] } };
    expect(await read()).toEqual([['b'], [9, 7]]);
    expect(await read()).toEqual([[], [9, 7]]);
    rows[0]!.activeVersionId = 'v3';
    details.a = { id: 'a', activeVersionId: 'v3', activeVersion: { nodes: [schedule(8)] } };
    expect(await read()).toEqual([['a'], [8, 7]]);
    rows[0]!.activeVersionId = 'v1'; // v1 was no longer used
    details.a = { id: 'a', activeVersionId: 'v1', activeVersion: { nodes: [schedule(9)] } };
    expect(await read()).toEqual([['a'], [9, 7]]);
  });

  it('says whether each workflow is published, as of the row that the nodes come from', async () => {
    stubFetch(
      [
        { id: 'a', versionId: 'v2', activeVersionId: 'v2', nodes: [] },
        { id: 'b', versionId: 'v2', activeVersionId: null, nodes: [] }, // switched off after the earlier list
        { id: 'c', versionId: 'v2', activeVersionId: 'v1', nodes: [] }, // switched off after this list
        { id: 'd', nodes: [] }, // an n8n that sends no versions
      ],
      { c: { id: 'c', active: false, activeVersionId: null, activeVersion: null } },
    );
    const result = await new N8nRestClient().listTriggers([
      summary('a', { activeVersionId: null }),
      summary('b', { active: true, activeVersionId: 'v1' }),
      summary('c', { active: true, activeVersionId: 'v1' }),
      summary('d', { active: true }),
    ]);
    expect(result.map((w) => w.published)).toEqual([true, false, false, true]);
  });

  it('hands over what the address of a trigger needs', async () => {
    stubFetch([
      { id: 'a', nodes: [{ id: '1', name: 'Hook', type: 'n8n-nodes-base.webhook', typeVersion: 2.1, webhookId: 'h1', parameters: {} }] },
    ]);
    const [w] = await new N8nRestClient().listTriggers([summary('a')]);
    expect(w.nodes![0].webhookId).toBe('h1');
    expect(w.nodes![0].typeVersion).toBe(2.1);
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

describe('a workflow list that changes between two pages', () => {
  /** The rows move by one after the first page, `times` times, as a save does in a list sorted by date. */
  const shifting = (times: number) => {
    let order = Array.from({ length: 150 }, (_, i) => ({ id: `w${i}`, name: `w${i}`, nodes: [] }));
    const skips: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const skip = Number(new URL(url, 'http://x').searchParams.get('skip'));
        skips.push(skip);
        const data = order.slice(skip, skip + 100);
        if (skip === 0 && times-- > 0) order = [order.at(-1)!, ...order.slice(0, -1)];
        return { ok: true, status: 200, json: async () => ({ count: 150, data }) } as Response;
      }),
    );
    return skips;
  };
  const unique = (list: { id: string }[]) => new Set(list.map((w) => w.id)).size;

  it('is read once more, and gives every workflow once', async () => {
    const skips = shifting(1);
    const list = await new N8nRestClient().listWorkflows();
    expect([list.length, unique(list)]).toEqual([150, 150]);
    expect(skips).toEqual([0, 100, 0, 100]);
  });

  it('is read at most twice', async () => {
    const skips = shifting(Infinity);
    const list = await new N8nRestClient().listWorkflows();
    expect(list.length).toBe(unique(list));
    expect(skips).toEqual([0, 100, 0, 100]);
  });

  it('is read once when nothing is missing', async () => {
    const skips = shifting(0);
    expect(await new N8nRestClient().listWorkflows()).toHaveLength(150);
    expect(skips).toEqual([0, 100]);
  });
});

describe('a workflow that is deleted between two pages', () => {
  /** After each of the first `times` first pages, somebody deletes the oldest id that is left. */
  const deleting = (times: number) => {
    let rows = Array.from({ length: 150 }, (_, i) => ({ id: `w${i}`, name: `w${i}`, nodes: [] }));
    const skips: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const skip = Number(new URL(url, 'http://x').searchParams.get('skip'));
        skips.push(skip);
        const body = { count: rows.length, data: rows.slice(skip, skip + 100) };
        if (skip === 0 && times-- > 0) rows = rows.slice(1);
        return { ok: true, status: 200, json: async () => body } as Response;
      }),
    );
    return { skips, left: () => rows.map((r) => r.id).sort() };
  };

  it('hides no other one, and is gone itself', async () => {
    const { skips, left } = deleting(1);
    const list = await new N8nRestClient().listWorkflows();
    expect(list.map((w) => w.id).sort()).toEqual(left());
    expect(skips).toEqual([0, 100, 0, 100]);
  });

  it('hides no other one from the schedules', async () => {
    const all = Array.from({ length: 150 }, (_, i) => summary(`w${i}`));
    const { left } = deleting(1);
    const read = await new N8nRestClient().listTriggers(all);
    expect(read.filter((t) => t.nodes).map((t) => t.workflowId).sort()).toEqual(left());
  });

  it('ends when the list keeps changing, and still hides no one that is left', async () => {
    const { skips, left } = deleting(Infinity);
    const ids = (await new N8nRestClient().listWorkflows()).map((w) => w.id);
    expect(ids).toEqual(expect.arrayContaining(left()));
    expect(skips).toEqual([0, 100, 0, 100]);
  });
});

describe('a long workflow list', () => {
  it('asks for the pages after the first at the same time, not one after another', async () => {
    // Production had 768 workflows: one page after another cost 8 round trips before anything showed.
    const rows = Array.from({ length: 800 }, (_, i) => ({ id: `w${i}`, name: `w${i}` }));
    let inFlight = 0;
    let most = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(url, 'http://x');
        const skip = Number(u.searchParams.get('skip'));
        const take = Number(u.searchParams.get('take'));
        most = Math.max(most, ++inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight -= 1;
        return { ok: true, status: 200, json: async () => ({ count: 800, data: rows.slice(skip, skip + take) }) } as Response;
      }),
    );
    const list = await new N8nRestClient().listWorkflows();
    expect(new Set(list.map((w) => w.id)).size).toBe(800);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(8);
    expect(most).toBeGreaterThanOrEqual(4);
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

  it('rejects when n8n does not answer or names no zone', async () => {
    settings({ ok: false, status: 502, json: async () => ({}) });
    await expect(new N8nRestClient().getInstanceTimezone()).rejects.toThrow('502');
    settings({ ok: true, status: 200, json: async () => ({ data: {} }) });
    await expect(new N8nRestClient().getInstanceTimezone()).rejects.toThrow('time zone');
  });

  it('gives a zone as n8n names it, also one that this browser cannot use', async () => {
    settings({ ok: true, status: 200, json: async () => ({ data: { timezone: 'Mars/Olympus' } }) });
    expect(await new N8nRestClient().getInstanceTimezone()).toBe('Mars/Olympus');
  });
});
