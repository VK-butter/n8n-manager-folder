// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlugin, type HostController } from '../src/host/lifecycle.js';

// The Folder Scope on the Schedule tab: the real plugin on a copy of n8n's page, n8n and the Folder Service behind a stubbed fetch.

const PORTAL = '[data-n8n-folder-portal-host]';
const HOST = `<div id="n8n-app"><main id="content"><div data-test-id="canvas-wrapper"></div></main></div>`;
const NINE = new Date('2026-12-17T09:05:00Z'); // a Thursday

const daily = (hour: number) => ({ rule: { interval: [{ field: 'days', triggerAtHour: hour }] } });
const always = { rule: { interval: [{ field: 'minutes', minutesInterval: 5 }] } };
interface Flow {
  id: string;
  name: string;
  on: boolean;
  archived?: boolean;
  tags?: string[];
  trigger: unknown; // the parameters of its Schedule Trigger
}
const folder = (id: string, name: string, parentId: string | null = null) => ({
  id,
  name,
  parentId,
  sortOrder: 0,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
});

let flows: Flow[];
let folders: ReturnType<typeof folder>[];
let assignments: { workflowId: string; folderId: string; assignedAt: string }[];
let smartGroups: unknown[];
let calls: string[];

async function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), 'http://n8n.test');
  const path = url.pathname;
  const method = init?.method ?? 'GET';
  calls.push(`${method} ${path}${url.searchParams.has('select') ? ' nodes' : ''}`);
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  if (path.endsWith('/bootstrap')) return json({ user: { id: 'u' }, folders, assignments, pins: [], smartGroups });
  if (path.endsWith('/folders') && method === 'POST') {
    const created = folder(`f-${String(body.name)}`, String(body.name), (body.parentId as string | null) ?? null);
    folders = [...folders, created];
    return json(created);
  }
  const folderId = /\/folders\/([^/]+)$/.exec(path)?.[1];
  if (folderId && method === 'PATCH') {
    folders = folders.map((f) => (f.id === folderId ? { ...f, name: String(body.name) } : f));
    return json(folders.find((f) => f.id === folderId));
  }
  if (folderId && method === 'DELETE') {
    const gone = folders.find((f) => f.id === folderId)!;
    folders = folders.filter((f) => f.id !== folderId).map((f) => (f.parentId === folderId ? { ...f, parentId: gone.parentId } : f));
    assignments = assignments.flatMap((a) => (a.folderId !== folderId ? [a] : gone.parentId ? [{ ...a, folderId: gone.parentId }] : []));
    return json({ deletedId: folderId });
  }
  const workflowId = /\/assignments\/([^/]+)$/.exec(path)?.[1];
  if (workflowId && method === 'PUT') {
    const assignment = { workflowId, folderId: String(body.folderId), assignedAt: '2026-12-01' };
    assignments = [...assignments.filter((a) => a.workflowId !== workflowId), assignment];
    return json({ assignment });
  }
  if (path === '/rest/workflows') {
    const data = flows.map((f) =>
      url.searchParams.has('select')
        ? {
            id: f.id,
            versionId: 'v1',
            activeVersionId: f.on ? 'v1' : null,
            nodes: [{ id: 'n', name: 'Trigger', type: 'n8n-nodes-base.scheduleTrigger', parameters: f.trigger }],
          }
        : {
            id: f.id,
            name: f.name,
            versionId: 'v1',
            activeVersionId: f.on ? 'v1' : null,
            isArchived: Boolean(f.archived),
            tags: (f.tags ?? []).map((name) => ({ id: name, name })),
            updatedAt: '2026-12-01',
          },
    );
    return json({ data, count: data.length });
  }
  if (path === '/rest/tags' || path === '/rest/credentials') return json({ data: [] });
  if (path === '/rest/settings') return json({ data: { timezone: 'UTC' } });
  return json({ data: {} });
}

let plugin: HostController;
const settle = async () => {
  for (let round = 0; round < 3; round += 1) {
    for (let i = 0; i < 25; i += 1) await new Promise((r) => setImmediate(r));
    // Preact runs effects in a timeout after the next frame
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => setTimeout(r, 5));
  }
};
const root = () => document.querySelector<HTMLElement>(PORTAL)!.shadowRoot!;
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root().querySelector<T>(selector);
const page = () => $('[data-testid="fm-schedule-page"]')!;
const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const press = (init: KeyboardEventInit) =>
  document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, ...init }));
async function key(code: 'KeyA' | 'KeyS') {
  press({ key: code.slice(3).toLowerCase(), code, altKey: true });
  await settle();
}
async function click(el: HTMLElement | null) {
  el!.click();
  await settle();
}
async function type(input: HTMLInputElement | null, value: string) {
  input!.value = value;
  input!.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}
const pick = (testid: string) => click($(`[data-testid="${testid}"]`));
/** The workflows in the list Around the clock. */
const listed = () => [...page().querySelectorAll('#ch-tab-panel .ch-link')].map((b) => b.textContent);
const scope = () => words(page().querySelector('.ch-scope'));
const status = () => words(page().querySelector('[role="status"]'));
const pickedHour = () => [...page().querySelectorAll('h2, h3')].map(words).find((t) => /^\w+day \d\d:00/.test(t)) ?? '';
async function clear() {
  const button = [...page().querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Clear')!;
  button.focus();
  await click(button);
}
const reads = () => calls.filter((c) => c === 'GET /rest/workflows nodes').length;
const activeRow = () => words($('[data-testid="fm-sidebar-tree"] .fm-tree-row.is-active .fm-row-label'));
function drop(target: HTMLElement | null, workflowId: string) {
  // Preact listens for "Drop" where the element has no ondrop, as in happy-dom
  const event = new Event('ondrop' in target! ? 'drop' : 'Drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['application/x-n8n-fm-workflow'], getData: (t: string) => (t === 'application/x-n8n-fm-workflow' ? workflowId : '') },
  });
  target!.dispatchEvent(event);
}
function storage(name: 'localStorage' | 'sessionStorage') {
  const store = new Map<string, string>();
  const value = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  Object.defineProperty(window, name, { configurable: true, value });
}
function start() {
  delete (window as unknown as { n8nExternalHooks?: unknown }).n8nExternalHooks;
  plugin = startPlugin();
}
const refresh = async () => {
  (window as unknown as { n8nExternalHooks: Record<string, Record<string, Array<() => void>>> }).n8nExternalHooks.workflow!.afterUpdate!.forEach((fn) => fn());
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NINE });
  document.head.innerHTML = '';
  document.body.innerHTML = HOST;
  window.history.replaceState(null, '', '/home/workflows');
  storage('localStorage');
  storage('sessionStorage');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(server));
  folders = [folder('ops', 'Ops'), folder('day', 'Daily', 'ops'), folder('sales', 'Sales')];
  assignments = [
    { workflowId: 'root', folderId: 'ops', assignedAt: '2026-12-01' },
    { workflowId: 'nested', folderId: 'day', assignedAt: '2026-12-01' },
    { workflowId: 'quiet', folderId: 'sales', assignedAt: '2026-12-01' },
    { workflowId: 'old', folderId: 'sales', assignedAt: '2026-12-01' },
  ];
  smartGroups = [
    { id: 'sg-billing', name: 'Billing', icon: 'tag', rule: { status: 'any', tagsAny: ['billing'] }, sortOrder: 0, createdAt: '', updatedAt: '', isBuiltin: false },
  ];
  flows = [
    { id: 'root', name: 'Root job', on: true, trigger: always, tags: ['billing'] },
    { id: 'nested', name: 'Nested job', on: true, trigger: always },
    { id: 'loose', name: 'Loose job', on: true, trigger: always },
    { id: 'quiet', name: 'Quiet job', on: false, trigger: always },
    { id: 'old', name: 'Old job', on: false, archived: true, trigger: always },
  ];
  calls = [];
  start();
});

afterEach(async () => {
  plugin.destroy();
  await settle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the Folder Scope on Schedule', () => {
  it('follows the Folder Panel by the same rule as Workflow: a parent folder, Unassigned and Smart Groups', async () => {
    await key('KeyS');
    expect(scope()).toBe('All folders');
    expect(listed()).toEqual(['Loose job', 'Nested job', 'Quiet job', 'Root job']);
    await pick('fm-folder-item-Ops');
    expect(scope()).toContain('Ops');
    expect(listed()).toEqual(['Nested job', 'Root job']); // with its subfolder
    await pick('fm-view-unassigned');
    expect(scope()).toContain('Unassigned');
    expect(listed()).toEqual(['Loose job']);
    await pick('fm-smart-group-Published');
    expect(scope()).toContain('Published');
    expect(listed()).toEqual(['Loose job', 'Nested job', 'Root job']);
    await pick('fm-smart-group-Drafts');
    expect(listed()).toEqual(['Quiet job']);
    await pick('fm-smart-group-Billing');
    expect(listed()).toEqual(['Root job']);
    expect(reads()).toBe(1);
  });

  it('shows nothing archived, so the Archived group is empty and says why', async () => {
    flows = flows.filter((f) => !f.archived); // says so also when nothing is archived
    await key('KeyS');
    await pick('fm-smart-group-Archived');
    expect(listed()).toEqual([]);
    expect(status()).toBe('No schedule in Archived. Archived workflows are not shown here.');
  });

  it('is not changed by the search or the Archived option of Workflow, and each page keeps its own search', async () => {
    await key('KeyA');
    await type($<HTMLInputElement>('[data-testid="fm-search-input"]'), 'Root');
    await click([...root().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((c) => c.parentElement!.textContent!.includes('Archived'))!);
    await key('KeyS');
    expect(listed()).toEqual(['Loose job', 'Nested job', 'Quiet job', 'Root job']);
    await type(page().querySelector<HTMLInputElement>('input[type="search"]'), 'loose');
    expect(listed()).toEqual(['Loose job']);
    await key('KeyA');
    expect($<HTMLInputElement>('[data-testid="fm-search-input"]')!.value).toBe('Root');
  });

  it('clears the scope from Schedule, also in the Folder Panel', async () => {
    await key('KeyS');
    await pick('fm-folder-item-Ops');
    expect(activeRow()).toBe('Ops');
    await clear();
    expect(scope()).toBe('All folders');
    expect(activeRow()).toBe('All Workflows');
    expect(root().activeElement).toBe($('[role="tab"][aria-selected="true"]')); // not lost with the button
    expect(listed()).toHaveLength(4);
    expect([...page().querySelectorAll('button')].some((b) => b.textContent === 'Clear')).toBe(false);
  });

  it('keeps the scope after closing the window, and is back at all workflows after a page reload', async () => {
    await key('KeyA');
    await pick('fm-view-unassigned');
    await key('KeyA');
    await key('KeyS');
    expect(scope()).toContain('Unassigned');
    expect(listed()).toEqual(['Loose job']);
    plugin.destroy();
    start();
    await key('KeyS');
    expect(scope()).toBe('All folders');
  });
});

describe('the picked hour', () => {
  beforeEach(() => {
    flows = [
      { id: 'root', name: 'Root job', on: true, trigger: daily(9) },
      { id: 'loose', name: 'Loose job', on: true, trigger: daily(14) },
      { id: 'quiet', name: 'Quiet job', on: false, trigger: daily(16) },
    ];
  });

  it('moves with a change of scope and back when it is cleared', async () => {
    await key('KeyS');
    expect(pickedHour()).toContain('Thursday 09:00');
    await pick('fm-view-unassigned');
    expect(pickedHour()).toContain('Thursday 14:00');
    await pick('fm-folder-item-Sales');
    expect(pickedHour()).toContain('Thursday 16:00'); // nothing runs, so the next switched off hour
    await clear();
    expect(pickedHour()).toContain('Thursday 09:00');
  });

  it('moves when Schedule opens with a scope', async () => {
    await key('KeyA');
    await pick('fm-view-unassigned');
    await key('KeyS');
    expect(pickedHour()).toContain('Thursday 14:00');
  });

  it('does not move when a workflow enters the scope after a refresh', async () => {
    await key('KeyS');
    await pick('fm-view-unassigned');
    expect(pickedHour()).toContain('Thursday 14:00');
    assignments = assignments.filter((a) => a.workflowId !== 'root'); // Root job runs in the hour of the user
    await refresh();
    expect(reads()).toBe(2);
    expect(pickedHour()).toContain('Thursday 14:00');
  });

  it('moves back when the folder in scope is gone after a refresh', async () => {
    await key('KeyS');
    await pick('fm-folder-item-Sales');
    folders = folders.filter((f) => f.id !== 'sales'); // a colleague deleted it
    await refresh();
    expect(scope()).toBe('All folders');
    expect(activeRow()).toBe('All Workflows');
    expect(pickedHour()).toContain('Thursday 09:00');
  });
});

describe('an empty week', () => {
  it('says that all schedules in scope are switched off, counted without the search, and still shows them', async () => {
    flows = [
      { id: 'quiet', name: 'Quiet job', on: false, trigger: daily(16) },
      { id: 'still', name: 'Still job', on: false, trigger: daily(17) },
      { id: 'loose', name: 'Loose job', on: true, trigger: daily(14) },
    ];
    assignments = [...assignments, { workflowId: 'still', folderId: 'sales', assignedAt: '2026-12-01' }];
    await key('KeyS');
    await pick('fm-folder-item-Sales');
    expect(status()).toBe('All 2 schedules in Sales are switched off.');
    await type(page().querySelector<HTMLInputElement>('input[type="search"]'), 'still');
    expect(status()).toBe('All 2 schedules in Sales are switched off.');
    expect(pickedHour()).toContain('Thursday 17:00');
    expect(page().querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
  });

  it('says that the scope holds no schedule, and apart from that that the search matches nothing', async () => {
    await key('KeyS');
    await type(page().querySelector<HTMLInputElement>('input[type="search"]'), 'nothing like this');
    expect(status()).toBe('No schedule matches this search.');
    await pick('fm-view-unassigned');
    await type(page().querySelector<HTMLInputElement>('input[type="search"]'), '');
    flows = flows.filter((f) => f.id !== 'loose');
    await refresh();
    expect(status()).toBe('No schedule in Unassigned.');
  });
});

describe('changes in the Folder Panel', () => {
  it('show on Schedule at once and read no triggers', async () => {
    await key('KeyS');
    await pick('fm-folder-item-Ops');
    const before = reads();

    await click($('[aria-label="Rename Ops"]'));
    const field = $<HTMLInputElement>('[data-testid="fm-sidebar-tree"] .fm-inline-form input')!;
    await type(field, 'Operations');
    await click([...root().querySelectorAll<HTMLElement>('.fm-inline-form button')].find((b) => b.textContent === 'Save')!);
    expect(scope()).toContain('Operations');

    drop($('[data-testid="fm-folder-item-Operations"]'), 'loose');
    await settle();
    expect(listed()).toEqual(['Loose job', 'Nested job', 'Root job']);

    await click($('[data-testid="fm-add-root-folder"]'));
    await type($<HTMLInputElement>('[data-testid="fm-new-folder-input"]'), 'Empty');
    await pick('fm-new-folder-submit');
    await pick('fm-folder-item-Empty');
    expect(status()).toBe('No schedule in Empty.');

    await click($('[data-testid="fm-delete-folder-Empty"]'));
    await pick('fm-confirm-delete-folder');
    expect(scope()).toBe('All folders');
    expect(reads()).toBe(before);
  });
});
