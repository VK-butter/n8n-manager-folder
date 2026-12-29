// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { startPlugin, type HostController } from '../src/host/lifecycle.js';
import { N8nRestClient } from '../src/host/n8n-client.js';

// The real plugin on a copy of n8n's layout, with n8n and the Folder Service behind a stubbed fetch.

const PAGE = '[data-n8n-folder-portal-host]'; // the Command Hub window
const GONE = "The version that was running is no longer in n8n's history. Open the workflow to publish it.";
const CHANGED = 'It was changed in n8n a moment ago. Check it and switch it on again.';
const UNREAD = 'The schedules could not be read, so its hour may be old. Choose Try again first.';
const CONFLICT = 'Workflow was changed by someone else';
const HOST = `
  <div id="n8n-app"><main id="content"><div class="app-grid">
    <aside id="sidebar"><div id="side-menu">
      <div class="head"><a id="logo" href="/">n8n</a><button id="collapse" type="button"><svg></svg></button></div>
      <div class="scroll"><div><div data-test-id="project-home-menu-item"><a id="home" role="menuitem" href="/home/workflows"><span>Overview</span></a></div></div></div>
      <div class="bottom" role="menu"><div data-test-id="help"><div id="help" role="menuitem">Help</div></div></div>
    </div></aside>
    <main id="content"><div data-test-id="canvas-wrapper"><div id="node" tabindex="0"></div></div><input id="field"></main>
  </div></main></div>
  <div id="toast"><button id="undo" type="button">Undo</button><input id="free"></div>
  <div class="el-overlay" style="display: none"><div class="el-drawer" role="dialog" style="display: flex"></div></div>
  <div id="overlay" class="el-overlay" style="display: none"><div class="el-drawer" role="dialog" style="display: flex"><button id="in-dialog" type="button">OK</button><input id="tiny" type="checkbox"></div></div>
  <div id="popup" style="display: none"><div role="menu"><div id="in-menu" role="menuitem" tabindex="-1">Sign out</div></div></div>`;

type Nodes = unknown[];
interface Flow {
  id: string;
  name: string;
  versionId: string;
  activeVersionId: string | null;
  versions: Record<string, Nodes>;
}
const at = (hour: number): Nodes => [
  {
    id: `n${hour}`,
    name: 'Trigger',
    type: 'n8n-nodes-base.scheduleTrigger',
    parameters: { rule: { interval: [{ field: 'days', triggerAtHour: hour }] } },
  },
];
/** Published v1 runs at 09:00, the newer draft v2 would run at 10:00. */
const edited = (id = 'a', name = 'Report'): Flow => ({
  id,
  name,
  versionId: 'v2',
  activeVersionId: 'v1',
  versions: { v1: at(9), v2: at(10) },
});
const NINE = new Date('2026-12-17T09:05:00Z'); // a Thursday
const TEN = new Date('2026-12-17T10:05:00Z');

let flows: Flow[];
let calls: string[]; // 'POST /rest/workflows/a/activate {"versionId":"v1"}'
let zone: unknown; // what n8n answers as its time zone
let hasChecksum: boolean; // an older n8n sends none
let before: (call: string) => Promise<void> | void; // runs before the server answers; may wait or throw a status

async function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), 'http://n8n.test');
  const path = url.pathname;
  const note = url.searchParams.has('select') ? ' nodes' : path.includes('activate') ? ` ${String(init?.body)}` : '';
  const call = `${init?.method ?? 'GET'} ${path}${note}`;
  calls.push(call);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const read = () => {
    const [, , , id, action] = path.split('/');
    if (path.endsWith('/bootstrap')) {
      return json({ user: { id: 'u' }, folders: [], assignments: [], pins: [], smartGroups: [] });
    }
    if (path === '/rest/tags') return json({ data: [] });
    if (path === '/rest/module-settings') return json({ data: { mcp: { mcpAccessEnabled: true } } });
    if (path === '/rest/settings') return json({ data: { timezone: zone } });
    if (path === '/rest/workflows') {
      const data = flows.map(({ versions, ...f }) =>
        url.searchParams.has('select')
          ? { id: f.id, versionId: f.versionId, activeVersionId: f.activeVersionId, nodes: versions[f.versionId] }
          : f,
      );
      return json({ data, count: data.length });
    }
    const flow = flows.find((f) => f.id === id);
    if (!flow) return json({ data: {} });
    const checksum = hasChecksum ? `${flow.versionId}:${flow.activeVersionId}` : undefined; // only a single workflow comes with one
    const expected = init?.body && (JSON.parse(String(init.body)) as { expectedChecksum?: string }).expectedChecksum;
    if (expected && expected !== checksum) return json({ message: CONFLICT }, 409);
    if (action === 'activate') {
      const { versionId } = JSON.parse(String(init!.body)) as { versionId: string };
      if (!flow.versions[versionId]) return json({ message: 'Version not found' }, 404);
      flow.activeVersionId = versionId;
    } else if (action === 'deactivate') {
      flow.activeVersionId = null;
    }
    const nodes = flow.activeVersionId && flow.versions[flow.activeVersionId];
    return json({ data: { ...flow, checksum, activeVersion: nodes ? { nodes } : null } });
  };
  // Reads see the state at the moment they arrive, so one that is held back answers with the older state.
  const answer = init?.method ? null : read();
  try {
    await before(call);
  } catch (status) {
    if (status instanceof Error) throw status; // the connection broke
    return json({ message: `Refused with ${status}` }, status as number);
  }
  return answer ?? read();
}
const refuse = (part: string, status: number) => (call: string) => {
  if (call.includes(part)) throw status;
};

let plugin: HostController;
let warn: ReturnType<typeof vi.spyOn>;
let stray: [string, EventListener, boolean][] = [];

const settle = async () => {
  for (let i = 0; i < 25; i += 1) await new Promise((r) => setImmediate(r));
};
const shadow = () => document.querySelector<HTMLElement>(PAGE)!.shadowRoot!;
/** The Schedule tab while it is in front; null while the window is closed or shows another tab. */
const page = () => {
  const found = document.querySelector(PAGE)?.shadowRoot?.querySelector<HTMLElement>('[data-testid="fm-schedule-page"]');
  return found && !found.hidden ? found : null;
};
const root = () => page()!;
const pickedTab = () => shadow().querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
const text = () => root().querySelector('.ch-root')!.textContent!.replace(/\s+/g, ' ');
const row = (name = 'Report') =>
  [...root().querySelectorAll('li.ch-lane')].find((li) => li.querySelector('strong')!.textContent === name);
const isOff = () => row()!.classList.contains('is-off');
const toggle = (name = 'Report') => row(name)!.querySelector<HTMLElement>('[role="switch"]')!;
const checked = (name?: string) => toggle(name).getAttribute('aria-checked');
const alerts = () => [...root().querySelectorAll('[role="alert"]')].map((e) => e.textContent);
const tryAgain = () => [...root().querySelectorAll('button')].find((b) => b.textContent === 'Try again')!;
const reads = () => calls.filter((c) => c === 'GET /rest/workflows nodes').length;
const posts = () => calls.filter((c) => c.startsWith('POST') && c.includes('activate'));
const press = (init: KeyboardEventInit, target: EventTarget = document.body, type = 'keydown') => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, composed: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const altS = (init: KeyboardEventInit = {}, target?: EventTarget) =>
  press({ key: 's', code: 'KeyS', altKey: true, ...init }, target);
const altA = () => press({ key: 'a', code: 'KeyA', altKey: true });
const hubWindow = () =>
  document
    .querySelector('[data-n8n-folder-portal-host]')
    ?.shadowRoot?.querySelector('[data-testid="fm-hub-modal"]') ?? null;
type Hooks = Record<string, Record<string, Array<(store?: unknown, payload?: unknown) => void>>>;
const page_ = window as unknown as { n8nExternalHooks?: Hooks };
const runHook = (group: string, name: string, payload?: unknown) =>
  page_.n8nExternalHooks![group]![name]!.forEach((fn) => fn({}, payload));
const navigate = () => runHook('main', 'routeChange');
const saved = () => runHook('workflow', 'afterUpdate');
async function open() {
  altS();
  await settle();
}
async function click(el: HTMLElement) {
  el.click();
  await settle();
}
function gate() {
  let release!: () => void;
  const closed = new Promise<void>((r) => (release = r));
  return { closed, release };
}
/** Listens the way n8n does, which uses both phases. */
function onDocument(types: string[]): string[] {
  const heard: string[] = [];
  for (const type of types) {
    for (const capture of [true, false]) {
      const listener = (e: Event) =>
        void heard.push(`${type}${capture ? ' in capture' : ''} ${(e as KeyboardEvent).key ?? ''}`);
      document.addEventListener(type, listener, capture);
      stray.push([type, listener, capture]);
    }
  }
  return heard;
}
function storage(name: 'localStorage' | 'sessionStorage', extra: Partial<Storage> = {}) {
  const store = new Map<string, string>();
  const value = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    ...extra,
  };
  Object.defineProperty(window, name, { configurable: true, value });
}
const TOP_DOWN = ['#toast', '#overlay [role="dialog"]', '#popup [role="menu"]', PAGE, '#sidebar', '#n8n-app', 'body'];
let topDown: string[];
/**
 * happy-dom has no layout. The sidebar is on the left, and a toast, dialog or menu is above everything. Our page covers the rest.
 * A test moves an element by giving it a getBoundingClientRect of its own.
 */
function layout() {
  topDown = TOP_DOWN;
  const isHidden = (el: Element | null): boolean =>
    el !== null && ((el as HTMLElement).style?.display === 'none' || isHidden(el.parentElement));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (isHidden(this)) return new DOMRect();
    if (this.matches(PAGE)) {
      const isOpen = (this as HTMLElement).shadowRoot?.querySelector('[data-testid="fm-hub-modal"]');
      return isOpen ? new DOMRect(0, 0, window.innerWidth, window.innerHeight) : new DOMRect();
    }
    if (this.closest('#sidebar')) return new DOMRect(0, 0, 200, window.innerHeight);
    if (this.closest('#toast')) return new DOMRect(800, 10, 200, 40);
    if (this.closest('#overlay, #popup')) return new DOMRect(400, 200, 300, 200);
    return new DOMRect(200, 0, window.innerWidth - 200, window.innerHeight);
  });
  document.elementsFromPoint = (x, y) => {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return [];
    return topDown.flatMap((selector) => {
      const el = document.querySelector(selector);
      const box = el?.getBoundingClientRect();
      return el && box && x >= box.left && x < box.right && y >= box.top && y < box.bottom ? [el] : [];
    });
  };
}
const show = (id: string, on = true) => void (document.getElementById(id)!.style.display = on ? '' : 'none');
function start() {
  delete page_.n8nExternalHooks;
  plugin = startPlugin();
}
/** What a page reload does to the plugin: everything in memory is gone. */
function reload() {
  plugin.destroy();
  start();
  warn.mockClear();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NINE });
  document.head.innerHTML = '';
  document.body.innerHTML = HOST;
  // Vue Router does this too
  document.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
  window.history.replaceState(null, '', '/home/workflows');
  storage('localStorage');
  storage('sessionStorage');
  layout();
  flows = [edited()];
  zone = 'UTC';
  hasChecksum = true;
  calls = [];
  before = () => {};
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(server));
  start();
});

afterEach(async () => {
  plugin.destroy();
  await settle();
  for (const [type, listener, capture] of stray) document.removeEventListener(type, listener, capture);
  stray = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('opening and closing', () => {
  it('opens with Alt+S on a Thai layout, but not while typing in a field', async () => {
    altS({}, document.getElementById('field')!);
    await settle();
    expect(page()).toBeNull();
    altS({ key: 'ห' });
    await settle();
    expect(page()).not.toBeNull();
    altS({}, root().querySelector('input')!);
    expect(page()).not.toBeNull();
    altS({ key: 'ห' });
    expect(page()).toBeNull();
  });

  it('does nothing on /signin', async () => {
    window.history.replaceState(null, '', '/signin');
    const event = altS();
    await settle();
    expect(event.defaultPrevented).toBe(false);
    expect(page()).toBeNull();
    expect(calls).toEqual([]);
  });

  it('closes on Escape and on a route change', async () => {
    const ways: Record<string, () => void> = {
      escape: () => press({ key: 'Escape' }),
      'escape in the search field': () => press({ key: 'Escape' }, root().querySelector('input')!),
      'route change': navigate,
    };
    for (const [name, close] of Object.entries(ways)) {
      await open();
      expect(page(), name).not.toBeNull();
      close();
      expect(page(), name).toBeNull();
    }
  });

  it('stays open on Escape in an n8n dialog or field above it', async () => {
    await open();
    press({ key: 'Escape' }, document.getElementById('free')!); // above the page
    show('overlay');
    press({ key: 'Escape' }, document.getElementById('in-dialog')!);
    expect(page()).not.toBeNull();
  });

  it.each(['overlay', 'popup'])('leaves Escape to n8n while its %s is visible, wherever focus is', async (id) => {
    await open();
    const layer = document.getElementById(id)!;
    layer.style.display = '';
    const heard = onDocument(['keydown']);
    press({ key: 'Escape' });
    press({ key: 'Escape' }, pickedTab()!);
    press({ key: 'Escape' }, document.getElementById('collapse')!);
    expect(heard).toHaveLength(6);
    expect(page()).not.toBeNull();
    layer.style.display = 'none'; // n8n keeps it in the page
    press({ key: 'Escape' });
    expect(page()).toBeNull();
    expect(heard).toHaveLength(6);
  });

  it.each<[string, DOMRect | null, boolean]>([
    ['is behind the page', null, true],
    ['is outside the window', new DOMRect(400, -900, 300, 200), true],
    ['has no size', new DOMRect(400, 200, 0, 0), true],
    ['has its centre outside the window', new DOMRect(400, 700, 300, 2000), false],
  ])('looks at the visible part of a dialog: one that %s', async (_name, box, closes) => {
    await open();
    show('overlay');
    if (box) for (const el of document.querySelectorAll('#overlay, #overlay *')) el.getBoundingClientRect = () => box;
    else topDown = [PAGE, ...TOP_DOWN];
    press({ key: 'Escape' });
    expect(page() === null).toBe(closes);
  });

  it('ignores Alt+S that repeats because the key is held down', async () => {
    altS();
    const heard = onDocument(['keydown']);
    for (let i = 0; i < 3; i += 1) expect(altS({ repeat: true }).defaultPrevented).toBe(true);
    expect(page()).not.toBeNull();
    altS();
    for (let i = 0; i < 2; i += 1) altS({ repeat: true });
    expect(page()).toBeNull();
    expect(heard).toEqual([]);
    await settle();
  });

  it('leaves Alt+A alone while typing in its search', async () => {
    await open();
    const event = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', altKey: true, bubbles: true, cancelable: true, composed: true });
    Object.defineProperty(event, 'target', { value: document.querySelector(PAGE) }); // what a browser shows outside the Shadow Root; happy-dom does not
    root().querySelector('input')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(page()).not.toBeNull();
  });

  it('moves focus to the picked tab and gives it back', async () => {
    const node = document.getElementById('node')!;
    node.focus();
    await open();
    expect(document.activeElement).toBe(document.querySelector(PAGE));
    expect(shadow().activeElement).toBe(pickedTab());
    press({ key: 'Escape' });
    expect(document.activeElement).toBe(node);
  });

  it('closes before it opens a workflow', async () => {
    const push = vi.fn();
    const app = Object.assign(document.createElement('div'), {
      id: 'app',
      __vue_app__: { config: { globalProperties: { $router: { push } } } },
    });
    document.body.append(app);
    await open();
    row()!.querySelector<HTMLElement>('button.ch-btn')!.click();
    expect(page()).toBeNull();
    expect(push).toHaveBeenCalledWith('/workflow/a');
  });
});

describe('loading', () => {
  it('loads triggers on opening, not before', async () => {
    navigate();
    vi.advanceTimersByTime(5000);
    await settle();
    expect(calls).toEqual([]);
    await open();
    expect(reads()).toBe(1);
    expect(text()).toContain('Times in UTC');
  });

  it('refreshes once and reads triggers once per opening', async () => {
    for (let i = 1; i <= 2; i += 1) {
      await open();
      expect(calls.filter((c) => c.endsWith('/bootstrap'))).toHaveLength(i);
      expect(reads()).toBe(i);
      // the time zone at every opening, and at the first also the MCP setting of Workflow, which n8n keeps elsewhere
      expect(calls.filter((c) => c.endsWith('/settings'))).toHaveLength(i);
      expect(calls.filter((c) => c.endsWith('/module-settings'))).toHaveLength(1);
      altS();
    }
  });

  it('reads triggers once when it opens during a running refresh', async () => {
    altA();
    await open();
    expect(reads()).toBe(1);
    expect(row()).toBeDefined();
  });

  it('reads triggers once more after one later shared change', async () => {
    await open();
    flows[0]!.name = 'Renamed';
    saved();
    await settle();
    expect(reads()).toBe(2);
    expect(row('Renamed')).toBeDefined();
  });

  it('ignores a load that finishes after closing', async () => {
    const { closed, release } = gate();
    before = (call) => (call.endsWith('nodes') ? closed : undefined);
    await open();
    altS();
    release();
    await settle();
    expect(page()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('ignores an answer that arrives after a newer one', async () => {
    const { closed, release } = gate();
    let first = true;
    before = (call) => {
      if (!call.endsWith('nodes') || !first) return undefined;
      first = false;
      return closed;
    };
    flows[0] = { ...edited(), versionId: 'v1', versions: { v1: at(10) } };
    await open(); // its answer, 10:00, is held back
    altS();
    flows[0] = { ...edited(), versionId: 'v1', versions: { v1: at(9) } };
    await open();
    release();
    await settle();
    expect(reads()).toBe(2);
    expect(row()).toBeDefined();
  });

  it('shows why loading failed, and Try again loads', async () => {
    before = refuse('/bootstrap', 500);
    await open();
    expect(alerts()[0]).toContain('500');
    expect(reads()).toBe(0);
    before = () => {};
    await click(tryAgain());
    expect(alerts()).toEqual([]);
    expect(row()).toBeDefined();
    expect(reads()).toBe(1);
  });

  it('does not say there are no schedules when the session has ended', async () => {
    before = refuse('/bootstrap', 401);
    await open();
    expect(text()).not.toContain('No schedules yet');
    expect(alerts()).toHaveLength(1);
  });
});

describe('the time zone of n8n', () => {
  it('shows the error when it cannot be read, and not the zone of the browser', async () => {
    before = refuse('/settings', 502);
    await open();
    expect(alerts()[0]).toContain('502');
    expect(text()).not.toContain('times in');
    before = () => {};
    await click(tryAgain());
    expect(text()).toContain('Schedules Times in UTC');
    expect(row()).toBeDefined();
  });

  it('keeps the zone that is known when it cannot be read again', async () => {
    zone = 'Asia/Tokyo';
    await open();
    altS();
    before = refuse('/settings', 502);
    await open();
    expect(text()).toContain('Schedules Times in Asia/Tokyo');
    expect(alerts()).toEqual([]);
  });

  it('says so when this browser does not know the zone', async () => {
    zone = 'Europe/Nowhere';
    await open();
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(text()).toContain(`Schedules Times in ${own}. This browser does not know Europe/Nowhere.`);
    expect(alerts()).toEqual([]);
  });
});

describe('a refresh that is asked for during another', () => {
  it('runs once more for any number of calls, and shows the last answer', async () => {
    const first = gate();
    let lists = 0;
    before = (call) => (call === 'GET /rest/workflows' && (lists += 1) === 1 ? first.closed : undefined);
    altA();
    await settle();
    flows[0]!.name = 'Renamed';
    saved();
    saved();
    await settle();
    expect(lists).toBe(1);
    first.release();
    await settle();
    expect(lists).toBe(2);
    expect(hubWindow()!.textContent).toContain('Renamed');
  });
});

describe('a server that never answers', () => {
  let late: Array<() => void>;
  /** The time limit of every request that still waits runs out. */
  const giveUp = async () => {
    late.splice(0).forEach((fn) => fn());
    await settle();
  };
  const never = new Promise<void>(() => {});
  const LATE = 'no answer within 30 seconds';

  beforeEach(() => {
    late = [];
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) =>
      ms === 30_000 ? late.push(fn) : real(fn, ms, ...rest)) as typeof setTimeout);
  });

  it.each(['GET /rest/workflows', 'GET /_folder-manager/api/v1/bootstrap', 'GET /rest/workflows nodes', 'GET /rest/settings'])(
    'shows on Schedule that %s hangs, and Try again loads',
    async (hanging) => {
      before = (call) => (call === hanging ? never : undefined);
      await open();
      expect(alerts()).toEqual([]);
      await giveUp();
      expect(alerts()[0]).toContain(LATE);
      before = () => {};
      await click(tryAgain());
      expect(alerts()).toEqual([]);
      expect(row()).toBeDefined();
    },
  );

  it('shows on Workflow that the list hangs, and Try again loads', async () => {
    before = (call) => (call === 'GET /rest/workflows' ? never : undefined);
    altA();
    await settle();
    await giveUp();
    const banner = () => shadow().querySelector('#fm-page-workflow [data-testid="fm-error-banner"]');
    expect(banner()!.textContent).toContain(LATE);
    before = () => {};
    await click([...banner()!.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!);
    expect(banner()).toBeNull();
    expect(hubWindow()!.textContent).toContain('Report');
  });

  it('gives up on the published versions together, not one after another', async () => {
    flows = Array.from({ length: 12 }, (_, i) => edited(`w${i}`, `Report ${i}`));
    before = (call) => (/workflows\/w\d+$/.test(call) ? never : undefined);
    await open();
    await giveUp();
    expect(alerts()[0]).toContain(LATE);
    expect(calls.filter((c) => /workflows\/w\d+$/.test(c))).toHaveLength(5);
  });

  it.each([true, false])('lets the list decide after a switch without an answer (n8n did it: %s)', async (done) => {
    await open();
    before = (call) => {
      if (!call.includes('deactivate')) return undefined;
      if (done) flows[0]!.activeVersionId = null;
      return never;
    };
    await click(toggle());
    expect(toggle().getAttribute('aria-disabled')).toBe('true');
    await giveUp();
    expect(alerts()[0]).toContain(LATE);
    expect(alerts()[0]).toContain('may have been made');
    expect(checked()).toBe(String(!done));
    before = () => {};
    if (!done) await click(toggle());
    expect(isOff()).toBe(true); // at 09:00, so the version is remembered
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v1"');
  });

  it('refuses a switch when n8n hangs before it', async () => {
    flows[0]!.versionId = 'v1'; // so that only a switch reads it
    await open();
    before = (call) => (call === 'GET /rest/workflows/a' ? never : undefined);
    await click(toggle());
    await giveUp();
    expect(alerts()[0]).toContain(LATE);
    expect(posts()).toEqual([]);
    expect(checked()).toBe('true');
  });
});

describe('switching', () => {
  it('ends no switch before the refresh that started after it', async () => {
    flows = [edited('a', 'One'), edited('b', 'Two')];
    await open();
    const gates = [gate(), gate()];
    let lists = 0;
    before = (call) => (call === 'GET /rest/workflows' ? gates[lists++]!.closed : undefined);
    const busy = () => ['One', 'Two'].map((name) => toggle(name).getAttribute('aria-disabled') === 'true');
    await click(toggle('One')); // starts a refresh
    await click(toggle('Two')); // is saved during it, and asks for another
    expect(lists).toBe(1);
    expect(busy()).toEqual([true, true]);
    gates[0]!.release();
    await settle();
    expect(lists).toBe(2);
    expect(busy()).toEqual([true, true]);
    gates[1]!.release();
    await settle();
    expect(lists).toBe(2);
    expect(busy()).toEqual([false, false]);
    expect([checked('One'), checked('Two')]).toEqual(['false', 'false']);
  });

  it('switches the version that ran before back on, not the newer draft', async () => {
    await open();
    expect(checked()).toBe('true');
    await click(toggle());
    expect(flows[0]!.activeVersionId).toBeNull();
    expect(isOff()).toBe(true); // still at 09:00, not at the draft's 10:00
    expect(checked()).toBe('false');
    await click(toggle());
    expect(posts()).toEqual([
      'POST /rest/workflows/a/deactivate {"expectedChecksum":"v2:v1"}',
      'POST /rest/workflows/a/activate {"versionId":"v1","expectedChecksum":"v2:null"}',
    ]);
    expect(checked()).toBe('true');
    expect(alerts()).toEqual([]);
  });

  it('leaves the triggers that the tabs share as n8n sent them', async () => {
    flows[0]!.versions.v1!.push({ id: 'h', name: 'Hook', type: 'n8n-nodes-base.webhook', webhookId: 'h1', parameters: {} });
    const list = vi.spyOn(N8nRestClient.prototype, 'listTriggers');
    onTestFinished(() => list.mockRestore());
    await open();
    await click(toggle());
    const shared = await list.mock.results.at(-1)!.value;
    const sent = structuredClone(shared);
    const { closed, release } = gate();
    before = (call) => (call === 'GET /rest/workflows' ? closed : undefined); // so that Schedule shows its own copy
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
    expect(shared).toEqual(sent);
    release();
    await settle();
    const read = await list.mock.results.at(-1)!.value;
    expect(read[0].nodes.map((n: { id: string }) => n.id)).toEqual(['n9', 'h']); // Schedule remembers only n9
  });

  it('remembers the version over a page reload', async () => {
    await open();
    await click(toggle());
    reload();
    await open();
    expect(isOff()).toBe(true);
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('remembers the version when the page is reloaded before the refresh ends', async () => {
    await open();
    const { closed, release } = gate();
    before = (call) => (call.startsWith('GET') && call !== 'GET /rest/workflows/a' ? closed : undefined);
    await click(toggle());
    expect(posts()).toHaveLength(1);
    before = () => {};
    reload();
    release();
    await open();
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });

  const fail = (why: string) => () => {
    throw new Error(why);
  };
  it.each<[string, () => void]>([
    ['blocked', () => Object.defineProperty(window, 'localStorage', { configurable: true, get: fail('blocked') })],
    ['full', () => storage('localStorage', { setItem: fail('full') })],
    ...['{', 'null', '[1]', '"text"', '{"a":null}', '{"a":{"versionId":1,"nodes":[]}}', '{"a":{"versionId":"v2","nodes":5}}'].map(
      (junk): [string, () => void] => [`holding ${junk}`, () => storage('localStorage', { getItem: () => junk })],
    ),
  ])('works from memory with a localStorage that is %s', async (_name, spoil) => {
    spoil();
    reload();
    await open();
    await click(toggle());
    expect(isOff()).toBe(true);
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
    expect(warn).not.toHaveBeenCalled();
  });

  it('shows and publishes the draft of a workflow that was switched off elsewhere', async () => {
    await open();
    altS();
    flows[0]!.activeVersionId = null;
    vi.setSystemTime(TEN);
    await open();
    expect(isOff()).toBe(true); // at the draft's 10:00
    await click(toggle());
    expect(posts()).toEqual(['POST /rest/workflows/a/activate {"versionId":"v2","expectedChecksum":"v2:null"}']);
  });

  it('forgets the version once the workflow was seen switched on, even with the page closed', async () => {
    await open();
    await click(toggle());
    altS();
    flows[0]!.activeVersionId = 'v2'; // published in the editor
    altA(); // the Workflow tab, whose opening reads the list
    await settle();
    altA();
    flows[0]!.activeVersionId = null; // and switched off there
    flows[0]!.versionId = 'v3';
    flows[0]!.versions.v3 = at(9);
    await open();
    await click(toggle());
    expect(posts().at(-1)).toContain('"v3"');
  });

  it('says why switching off failed, and keeps the version in case n8n did it all the same', async () => {
    await open();
    before = refuse('deactivate', 403);
    await click(toggle());
    expect(alerts()[0]).toContain('Refused with 403');
    expect(checked()).toBe('true');
    before = () => {};
    flows[0]!.activeVersionId = null; // later
    reload();
    await open();
    expect(isOff()).toBe(true); // at 09:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('changes nothing when n8n no longer has the version', async () => {
    await open();
    await click(toggle());
    delete flows[0]!.versions.v1;
    for (let i = 1; i <= 2; i += 1) {
      await click(toggle());
      expect(alerts()[0]).toContain(GONE);
      expect(posts()).toHaveLength(1 + i);
      expect(posts().at(-1)).toContain('"v1"'); // never a publish of the draft
      expect(flows[0]!.activeVersionId).toBeNull();
      expect(checked()).toBe('false');
    }
  });

  it("keeps n8n's own message for other errors", async () => {
    await open();
    await click(toggle());
    before = refuse('/activate', 400);
    await click(toggle());
    expect(alerts()[0]).toContain('Refused with 400');
    before = () => {};
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
    expect(checked()).toBe('true');
  });

  it('shows the new state when a switch is saved during an older refresh', async () => {
    await open();
    const old = gate();
    let held = false;
    before = (call) => {
      if (call !== 'GET /rest/workflows' || held) return undefined;
      held = true;
      return old.closed;
    };
    saved();
    await settle();
    await click(toggle()); // done now, while the older refresh still says it is on
    old.release();
    await settle();
    expect(checked()).toBe('false');
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('keeps the version when an older refresh ends before the switch is saved', async () => {
    await open();
    const { closed, release } = gate();
    before = (call) => (call.includes('deactivate') ? closed : undefined);
    await click(toggle());
    saved();
    await settle(); // this refresh says it is on, because it still is
    release();
    await settle();
    expect(checked()).toBe('false');
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('leaves a workflow in its hour while the triggers are read again', async () => {
    await open();
    await click(toggle());
    before = refuse(' nodes', 500);
    await click(toggle());
    expect(checked()).toBe('true'); // still at 09:00
  });

  const publishV3 = () => {
    flows[0]!.versions.v3 = at(9);
    flows[0]!.activeVersionId = flows[0]!.versionId = 'v3';
  };

  it('brings back the version that a colleague published while the page was open', async () => {
    await open();
    publishV3();
    flows[0]!.versionId = 'v2';
    await click(toggle());
    expect(isOff()).toBe(true);
    expect(posts()).toEqual(['POST /rest/workflows/a/deactivate {"expectedChecksum":"v2:v3"}']);
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v3"');
  });

  it('never replaces the version that a colleague switched on in the meantime', async () => {
    await open();
    await click(toggle());
    publishV3();
    await click(toggle());
    expect(posts()).toHaveLength(1); // the switch-off
    expect(flows[0]!.activeVersionId).toBe('v3');
    expect(checked()).toBe('true');
    expect(alerts()).toEqual([]);
  });

  it('sends nothing when a colleague switched it off in the meantime', async () => {
    flows[0]!.versions.v2 = at(9);
    await open();
    flows[0]!.activeVersionId = null;
    await click(toggle());
    expect(posts()).toEqual([]);
    expect(checked()).toBe('false');
    expect(alerts()).toEqual([]);
    await click(toggle());
    expect(posts().at(-1)).toContain('"v2"'); // not switched off here, so its draft
  });

  it('shows the new state when a colleague is faster than the request', async () => {
    await open();
    before = (call) => {
      if (call.includes('deactivate')) publishV3();
    };
    await click(toggle());
    expect(alerts()[0]).toContain(CONFLICT);
    expect(flows[0]!.activeVersionId).toBe('v3');
    expect(checked()).toBe('true');
    expect(reads()).toBe(2);

    before = () => {};
    await click(toggle());
    before = (call) => {
      if (call.includes('/activate')) publishV3();
    };
    flows[0]!.versionId = 'v2';
    await click(toggle());
    expect(alerts()[0]).toContain(CONFLICT);
    expect(checked()).toBe('true');
  });

  it('does not switch when the workflow cannot be read first', async () => {
    flows[0]!.versionId = 'v1'; // so that only a switch reads it
    await open();
    before = (call) => {
      if (call === 'GET /rest/workflows/a') throw 403;
    };
    await click(toggle());
    expect(alerts()[0]).toContain('Refused with 403');
    expect(posts()).toEqual([]);
    expect(checked()).toBe('true');
  });

  it('keeps the version while a refused switch-off shows that the same one runs', async () => {
    await open();
    before = refuse('/bootstrap', 500);
    await click(toggle()); // done, but the page still shows it on
    expect(checked()).toBe('true');
    flows[0]!.activeVersionId = 'v1'; // on again elsewhere
    before = refuse('/deactivate', 403);
    await click(toggle());
    expect(alerts().join()).toContain('Refused with 403');
    flows[0]!.activeVersionId = null;
    before = () => {};
    altS();
    await open();
    expect(isOff()).toBe(true); // at 09:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('keeps the version when a switch-off takes effect after its error and after the refresh', async () => {
    await open();
    before = refuse('deactivate', 504);
    await click(toggle());
    expect(checked()).toBe('true');
    before = () => {};
    flows[0]!.activeVersionId = null;
    saved();
    await settle();
    expect(isOff()).toBe(true); // at 09:00, not at the draft's 10:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v1"');
  });

  it('keeps the version after the tab and the browser are closed', async () => {
    await open();
    await click(toggle());
    altS();
    storage('sessionStorage');
    reload();
    await open();
    expect(isOff()).toBe(true); // at 09:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v1"');
    expect(flows[0]!.activeVersionId).toBe('v1');
  });

  const KEY = 'n8n-fm:hub:switched-off:v1';
  const stored = () => JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Record<string, { versionId: string }>;
  const ids = () => Object.entries(stored()).map(([id, v]) => `${id} ${v.versionId}`);

  it('switches on the version that another tab switched off', async () => {
    await open();
    await click(toggle());
    const other = window.localStorage.getItem(KEY)!; // what that tab stored
    window.localStorage.removeItem(KEY);
    reload(); // this tab started before that
    window.localStorage.setItem(KEY, other);
    await open();
    expect(isOff()).toBe(true); // at 09:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v1"');
    expect(ids()).toEqual([]);
  });

  it('stores no trigger but the schedules, as the address of a webhook can be a secret', async () => {
    const hook = { id: 'h', name: 'Hook', type: 'n8n-nodes-base.webhook', parameters: { path: 'secret-path' } };
    flows[0]!.versions.v1 = [...at(9), hook];
    await open();
    await click(toggle());
    expect(isOff()).toBe(true);
    expect(ids()).toEqual(['a v1']);
    expect(window.localStorage.getItem(KEY)).not.toContain('secret-path');
  });

  it('leaves the versions of another tab alone when it writes and removes its own', async () => {
    flows = [edited('a', 'One'), edited('b', 'Two'), edited('c', 'Three')];
    await open();
    await click(toggle('One'));
    const { a } = stored();
    window.localStorage.setItem(KEY, JSON.stringify({ a, b: a }));
    await click(toggle('Three'));
    expect(ids()).toEqual(['a v1', 'b v1', 'c v1']);
    window.localStorage.setItem(KEY, JSON.stringify({ b: a, c: stored().c })); // that tab switched One on
    await click(toggle('Three'));
    expect(ids()).toEqual(['b v1']);
  });

  it('forgets the version after switching it on, so that a later draft is published as it is', async () => {
    await open();
    await click(toggle());
    expect(ids()).toEqual(['a v1']);
    await click(toggle());
    expect(ids()).toEqual([]);
    flows[0]!.activeVersionId = null; // elsewhere
    flows[0]!.versionId = 'v3';
    flows[0]!.versions.v3 = at(10);
    vi.setSystemTime(TEN);
    altS();
    await open();
    expect(isOff()).toBe(true); // at the draft's 10:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v3"');
  });

  it('keeps the version when the answer to switching it on is lost', async () => {
    await open();
    await click(toggle());
    before = (call) => {
      if (!call.includes('/activate')) return;
      flows[0]!.activeVersionId = 'v1';
      throw new TypeError('Failed to fetch');
    };
    await click(toggle());
    expect(checked()).toBe('true');
    expect(ids()).toEqual(['a v1']);
  });

  it('keeps a version that another tab stored after this older list was asked for', async () => {
    const { closed, release } = gate();
    let held = false;
    before = (call) => {
      if (call !== 'GET /rest/workflows' || held) return undefined;
      held = true;
      return closed;
    };
    await open(); // its list still says that v1 runs
    vi.setSystemTime(new Date(+NINE + 60_000));
    flows[0]!.versions.v3 = at(9);
    flows[0]!.versionId = 'v4'; // v3 was published, and switched off in the other tab
    flows[0]!.versions.v4 = at(9);
    flows[0]!.activeVersionId = null;
    window.localStorage.setItem(KEY, JSON.stringify({ a: { versionId: 'v3', nodes: at(9), at: Date.now() } }));
    release();
    await settle();
    expect(ids()).toEqual(['a v3']);
    await click(toggle()); // the list is old, so this only refreshes
    await click(toggle());
    expect(posts()).toEqual(['POST /rest/workflows/a/activate {"versionId":"v3","expectedChecksum":"v4:null"}']);
  });

  it('keeps the version that another tab stored again before the answer to switching it on', async () => {
    await open();
    await click(toggle());
    before = (call) => {
      if (!call.includes('/activate')) return;
      const { a } = stored();
      window.localStorage.setItem(KEY, JSON.stringify({ a: { ...a, at: Date.now() + 1000 } }));
    };
    await click(toggle());
    expect(posts()).toHaveLength(2);
    expect(ids()).toEqual(['a v1']);
  });

  it('never publishes the draft when somebody publishes during a switch-off and n8n sends no checksum', async () => {
    hasChecksum = false;
    await open();
    const { closed, release } = gate();
    before = (call) => (call.includes('deactivate') ? closed : undefined);
    await click(toggle());
    flows[0]!.versions.v3 = at(9);
    flows[0]!.activeVersionId = 'v3';
    saved();
    await settle(); // this refresh sees v3 running
    release();
    await settle();
    expect(flows[0]!.activeVersionId).toBeNull();
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v1"');
  });

  /** The page still shows the version that ran, at 09:00. The first click explains, and the next one knows the draft. */
  const expectDraftOnlyAfterShowingIt = async () => {
    const sent = posts().length;
    expect(isOff()).toBe(true);
    await click(toggle());
    expect(posts()).toHaveLength(sent);
    expect(alerts()[0]).toContain(CHANGED);
    expect(row()).toBeUndefined();
    await click(root().querySelector<HTMLElement>('[data-cell="3-10"]')!);
    expect(isOff()).toBe(true); // at the draft's 10:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"versionId":"v2"');
  };

  it('does not publish a draft when another tab switched the version on and it was switched off elsewhere', async () => {
    const other = startPlugin(); // the other tab, on the same localStorage
    onTestFinished(() => other.destroy());
    await open(); // in both tabs
    await click(toggle());
    saved(); // the other tab sees it off
    await settle();
    const theirs = document.querySelectorAll(PAGE)[1]!.shadowRoot!;
    await click(theirs.querySelector<HTMLElement>('[data-testid="fm-schedule-page"] li.ch-lane [role="switch"]')!);
    expect(posts().at(-1)).toContain('"versionId":"v1"');
    expect(ids()).toEqual([]);
    flows[0]!.activeVersionId = null; // in the editor of n8n
    await expectDraftOnlyAfterShowingIt();
  });

  it('does not publish a draft when the storage is cleared while the page is open', async () => {
    await open();
    await click(toggle());
    window.localStorage.removeItem(KEY);
    await expectDraftOnlyAfterShowingIt();
  });

  it.each(['fails', 'is still running'])('does not publish a draft whose hour was not shown, when the trigger read %s', async (how) => {
    await open();
    const { closed, release } = gate();
    before = how === 'fails' ? refuse(' nodes', 500) : (call) => (call.endsWith(' nodes') ? closed : undefined);
    flows[0]!.activeVersionId = null; // in the editor of n8n
    saved();
    await settle();
    expect(isOff()).toBe(true); // still at 09:00, where v1 ran
    const readsBefore = reads();
    await click(toggle());
    expect(posts()).toEqual([]);
    expect(alerts().join()).toContain(how === 'fails' ? UNREAD : CHANGED);
    expect(reads()).toBe(readsBefore); // a refused click starts no other read
    before = () => {};
    release();
    if (how === 'fails') await click(tryAgain());
    await settle();
    expect(row()).toBeUndefined();
    await click(root().querySelector<HTMLElement>('[data-cell="3-10"]')!);
    expect(isOff()).toBe(true); // at the draft's 10:00
    await click(toggle());
    expect(posts()).toEqual(['POST /rest/workflows/a/activate {"versionId":"v2","expectedChecksum":"v2:null"}']);
  });

  it('switches a remembered version on and off while the triggers cannot be read', async () => {
    await open();
    before = refuse(' nodes', 500);
    for (const state of ['false', 'true', 'false']) {
      await click(toggle());
      expect(checked()).toBe(state);
    }
    expect(posts()[1]).toContain('"versionId":"v1"');
    expect(alerts().join()).not.toContain(UNREAD);
  });

  it('forgets a replaced version that was stored before the clock was set back', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ a: { versionId: 'v0', nodes: at(9), at: +NINE + 86_400_000 } }));
    await open(); // v1 runs
    expect(ids()).toEqual([]);
  });

  it('asks again when another tab changes what is remembered during the switch', async () => {
    await open();
    await click(toggle());
    before = (call) => {
      if (call === 'GET /rest/workflows/a') window.localStorage.removeItem(KEY);
    };
    await click(toggle());
    expect(posts()).toHaveLength(1); // the switch-off; the draft is not published
    expect(alerts()[0]).toContain(CHANGED);
  });

  it('says that the list is old when a switch and the refresh after it both fail', async () => {
    await open();
    before = (call) => {
      refuse('deactivate', 403)(call);
      refuse('/bootstrap', 500)(call);
    };
    await click(toggle());
    expect(alerts()).toHaveLength(2);
    expect(alerts()[0]).toContain('500');
    expect(alerts()[1]).toContain('Refused with 403');
    before = () => {};
    await click(tryAgain());
    expect(alerts().join()).not.toContain('500');
  });

  /** n8n switches it off, but the answer is an error. */
  const offWithout = (id: string, answer: unknown) => (call: string) => {
    if (call !== `POST /rest/workflows/${id}/deactivate {"expectedChecksum":"v2:v1"}`) return;
    flows.find((f) => f.id === id)!.activeVersionId = null;
    throw answer;
  };

  it.each<[string, unknown, boolean]>([
    ['Refused with 504', 504, false],
    ['Refused with 504', 504, true],
    ['Failed to fetch', new TypeError('Failed to fetch'), false],
    ['Failed to fetch', new TypeError('Failed to fetch'), true],
  ])('keeps the version when a switch-off works but answers "%s" (%s, page reloaded: %s)', async (message, answer, again) => {
    await open();
    before = offWithout('a', answer);
    await click(toggle());
    expect(alerts()[0]).toContain(message);
    expect(isOff()).toBe(true); // the refresh shows what really happened, still at 09:00
    if (again) {
      reload();
      await open();
    }
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('keeps the version when neither the switch-off nor the refresh after it has an answer', async () => {
    await open();
    before = (call) => {
      offWithout('a', 504)(call);
      refuse('/bootstrap', 504)(call);
    };
    await click(toggle());
    expect(checked()).toBe('true'); // nothing newer is known
    before = () => {};
    await click(toggle()); // only refreshes
    expect(isOff()).toBe(true);
    await click(toggle());
    expect(posts()).toHaveLength(2);
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('keeps the version when the answer is lost during an older refresh', async () => {
    flows = [edited('a', 'One'), edited('b', 'Two')];
    await open();
    const old = gate();
    let lists = 0;
    before = (call) => {
      offWithout('b', new TypeError('Failed to fetch'))(call);
      return call === 'GET /rest/workflows' && (lists += 1) === 1 ? old.closed : undefined;
    };
    await click(toggle('One')); // its refresh has read the list, with Two still on
    await click(toggle('Two'));
    expect(alerts()).toEqual([]); // waits for a refresh of its own
    old.release();
    await settle();
    expect(lists).toBe(2);
    expect(alerts()[0]).toContain('Failed to fetch');
    expect([checked('One'), checked('Two')]).toEqual(['false', 'false']);
    await click(toggle('Two'));
    expect(posts().at(-1)).toBe('POST /rest/workflows/b/activate {"versionId":"v1","expectedChecksum":"v2:null"}');
  });

  it('keeps the version when a refresh sees it on while it is being switched on', async () => {
    await open();
    await click(toggle());
    const { closed, release } = gate();
    let held = false;
    before = (call) => {
      if (call !== 'GET /rest/workflows/a' || held) return undefined;
      held = true;
      return closed;
    };
    await click(toggle());
    flows[0]!.activeVersionId = 'v1';
    saved();
    await settle();
    flows[0]!.activeVersionId = null;
    release();
    await settle();
    expect(posts().at(-1)).toContain('"v1"');
  });

  it('does not publish a draft that is no longer the one on screen', async () => {
    flows[0]!.activeVersionId = null;
    vi.setSystemTime(TEN);
    await open();
    flows[0]!.versions.v3 = at(10);
    flows[0]!.versionId = 'v3'; // a colleague saves
    await click(toggle());
    expect(posts()).toEqual([]);
    expect(alerts()[0]).toContain(CHANGED);
    expect(checked()).toBe('false');
    await click(toggle());
    expect(posts()).toEqual(['POST /rest/workflows/a/activate {"versionId":"v3","expectedChecksum":"v3:null"}']);
    expect(checked()).toBe('true');
  });

  it('forgets the version when the workflow is published in the editor', async () => {
    await open();
    await click(toggle());
    altS();
    for (const odd of [undefined, null, 'a', {}, { workflowId: 5 }, { workflowId: 'other' }]) runHook('workflow', 'published', odd);
    runHook('workflow', 'published', { workflowId: 'a', versionId: 'v3' });
    runHook('workflow', 'unpublished', { workflowId: 'a' });
    reload();
    vi.setSystemTime(TEN);
    await open();
    expect(isOff()).toBe(true); // at the draft's 10:00
    await click(toggle());
    expect(posts().at(-1)).toContain('"v2"');
    expect(warn).not.toHaveBeenCalled();
  });

  it('is not confused by a publish hook with an odd payload', async () => {
    await open();
    await click(toggle());
    for (const odd of [undefined, null, 'a', {}, { workflowId: 5 }, { workflowId: 'other' }]) runHook('workflow', 'published', odd);
    await settle();
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
    expect(warn).not.toHaveBeenCalled();
  });

  it("keeps n8n's own message for a 404 that is not about the version", async () => {
    await open();
    await click(toggle());
    before = refuse('/activate', 404);
    await click(toggle());
    expect(alerts()[0]).toContain('Refused with 404');
    expect(alerts()[0]).not.toContain(GONE);
    expect(posts()).toHaveLength(2);
  });

  it.each([false, true])('leaves one warning when a switch fails after the page was closed (opened again: %s)', async (again) => {
    await open();
    const { closed, release } = gate();
    before = async (call) => {
      if (!call.includes('deactivate')) return;
      await closed;
      throw 403;
    };
    await click(toggle());
    altS();
    if (again) await open();
    expect(warn).not.toHaveBeenCalled();
    release();
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('ends two quick switches on the real state', async () => {
    flows = [edited('a', 'One'), edited('b', 'Two')];
    await open();
    toggle('One').click();
    toggle('Two').click();
    await settle();
    expect(flows.map((f) => f.activeVersionId)).toEqual([null, null]);
    expect([checked('One'), checked('Two')]).toEqual(['false', 'false']);
    toggle('One').click();
    toggle('Two').click();
    await settle();
    expect(flows.map((f) => f.activeVersionId)).toEqual(['v1', 'v1']);
    expect([checked('One'), checked('Two')]).toEqual(['true', 'true']);
  });

  const drafts = (count: number) =>
    Array.from({ length: count }, (_, i): Flow => ({ id: `w${i}`, name: `Report ${i}`, versionId: 'v1', activeVersionId: null, versions: { v1: at(9) } }));

  it('switches on five in a row with one click each, while the schedules are read again', async () => {
    flows = drafts(5);
    await open();
    const { closed, release } = gate();
    before = (call) => (call.endsWith(' nodes') ? closed : undefined);
    for (const { name } of flows) await click(toggle(name));
    expect(flows.map((f) => f.activeVersionId)).toEqual(Array(5).fill('v1'));
    expect(posts()).toHaveLength(5);
    release();
    await settle();
    expect(alerts()).toEqual([]);
    expect(flows.map((f) => checked(f.name))).toEqual(Array(5).fill('true'));
  });

  it('shows each of five as being saved until its own switch is done', async () => {
    flows = drafts(5);
    await open();
    const gates = flows.map(() => gate());
    before = (call) => gates[Number(/w(\d)\/activate/.exec(call)?.[1] ?? NaN)]?.closed;
    const busy = () => flows.map((f) => toggle(f.name).getAttribute('aria-disabled') === 'true');
    for (const { name } of flows) toggle(name).click();
    await settle();
    expect(busy()).toEqual(Array(5).fill(true));
    gates[2]!.release();
    await settle();
    expect(busy()).toEqual([true, true, false, true, true]);
    gates.forEach((g) => g.release());
    await settle();
    expect(busy()).toEqual(Array(5).fill(false));
    expect(alerts()).toEqual([]);
  });

  it('publishes no draft whose hour was not on screen, after two quick saves elsewhere with a click between', async () => {
    flows = drafts(1);
    await open();
    const { closed, release } = gate();
    before = (call) => (call.endsWith(' nodes') ? closed : undefined);
    const save = async (version: string, hour: number) => {
      flows[0]!.versions[version] = at(hour);
      flows[0]!.versionId = version;
      saved();
      await settle();
    };
    await save('v2', 10); // the list knows it, the hour on screen is still 09:00
    await click(toggle('Report 0'));
    await save('v3', 11);
    expect(alerts()[0]).toContain(CHANGED);
    release();
    await settle();
    expect(posts()).toEqual([]);
    await click(root().querySelector<HTMLElement>('[data-cell="3-11"]')!);
    await click(toggle('Report 0'));
    expect(posts()).toEqual(['POST /rest/workflows/w0/activate {"versionId":"v3","expectedChecksum":"v3:null"}']);
  });

  it('publishes the draft on screen when the list is older than the schedules', async () => {
    flows = drafts(1);
    before = (call) => {
      if (call !== 'GET /rest/workflows') return;
      flows[0]!.versions.v2 = at(9); // saved between the list and the schedules
      flows[0]!.versionId = 'v2';
    };
    await open();
    await click(toggle('Report 0'));
    expect(posts()).toEqual(['POST /rest/workflows/w0/activate {"versionId":"v2","expectedChecksum":"v2:null"}']);
  });

  it('shows a saved switch when the triggers cannot be read again', async () => {
    await open();
    before = refuse(' nodes', 500);
    await click(toggle());
    expect(checked()).toBe('false');
    expect(alerts()).toHaveLength(1);
  });

  it('says so when the list cannot be read again after a switch', async () => {
    await open();
    before = refuse('/bootstrap', 500);
    await click(toggle());
    expect(alerts()[0]).toContain('500');
    before = () => {};
    await click(tryAgain());
    expect(checked()).toBe('false');
    await click(toggle());
    expect(posts().at(-1)).toContain('"v1"');
  });
});

describe('keys', () => {
  const TYPES = ['keydown', 'keyup', 'copy', 'cut', 'paste'];
  /** 5 key events and 3 clipboard events, which a page without the hub hears twice each. */
  const all = (target: EventTarget) => {
    for (const key of ['Backspace', 'd', 'ArrowDown']) press({ key }, target);
    press({ key: 'k', ctrlKey: true }, target);
    press({ key: 'd' }, target, 'keyup');
    return ['copy', 'cut', 'paste'].map((type) => {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
      target.dispatchEvent(event);
      return event;
    });
  };

  it('lets no key or paste inside the hub reach a listener on document', async () => {
    await open();
    const heard = onDocument(TYPES);
    const targets = [root().querySelector('input')!, pickedTab()!, document.querySelector<HTMLElement>(PAGE)!, document.body];
    const events = targets.flatMap(all);
    expect(heard).toEqual([]);
    expect(events.some((e) => e.defaultPrevented)).toBe(false);
    // Focus can also be behind the page, or on a part of n8n that is neither a field nor a dialog
    show('popup');
    for (const id of ['node', 'field', 'collapse', 'home', 'in-menu']) {
      const events = all(document.getElementById(id)!);
      expect(events.some((e) => e.defaultPrevented), id).toBe(false);
    }
    show('popup', false);
    // ArrowDown is for menus, and all() presses it on the menu item above the window. n8n's sidebar is covered.
    expect(heard).toEqual(['keydown in capture ArrowDown', 'keydown ArrowDown']);
    heard.length = 0;
    press({ key: 'Escape' }); // the key that closes it is not for n8n either
    expect(page()).toBeNull();
    expect(heard).toEqual([]);
    press({ key: 'd' });
    expect(heard).toEqual(['keydown in capture d', 'keydown d']);
  });

  it('marks the page the way n8n marks places without canvas shortcuts', async () => {
    await open();
    expect(document.querySelector(PAGE)!.classList.contains('ignore-key-press-canvas')).toBe(true);
  });

  it('keeps its own keys working', async () => {
    await open();
    expect(press({ key: 'Backspace' }, root().querySelector('input')!).defaultPrevented).toBe(false);
    const picked = () => root().querySelector<HTMLElement>('[role="gridcell"][aria-selected="true"]')!;
    expect(picked().dataset.cell).toBe('3-9');
    const moved = press({ key: 'ArrowRight' }, picked());
    await settle();
    expect(moved.defaultPrevented).toBe(true);
    expect(picked().dataset.cell).toBe('3-10');
  });

  it("lets n8n's own synthetic Cmd+K through, which opens its command bar", async () => {
    await open();
    const heard = onDocument(['keydown']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: true, bubbles: true, cancelable: true }));
    expect(heard).toEqual(['keydown in capture k', 'keydown k']);
    press({ key: 'k', code: 'KeyK', metaKey: true }); // by a person
    expect(heard).toHaveLength(2);
  });

  it('lets only the keys of a menu through to a menu', async () => {
    await open();
    show('popup');
    const heard = onDocument(['keydown', 'keyup']);
    const item = document.getElementById('in-menu')!;
    const through = ['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'];
    for (const key of through) {
      expect(press({ key }, item).defaultPrevented).toBe(false);
      press({ key }, item, 'keyup');
    }
    press({ key: 'Tab', shiftKey: true }, item);
    expect(heard).toHaveLength(4 * through.length + 2);
    heard.length = 0;
    press({ key: 'Enter', ctrlKey: true }, item); // runs the workflow on the canvas
    press({ key: 'Delete' }, item);
    for (const key of ['Enter', ' ']) expect(press({ key }, document.getElementById('collapse')!).defaultPrevented).toBe(false);
    expect(heard).toEqual([]);
  });

  it("leaves n8n's own dialogs and fields alone", async () => {
    document.getElementById('overlay')!.style.display = '';
    await open();
    const heard = onDocument(TYPES);
    all(document.getElementById('in-dialog')!);
    expect(heard).toHaveLength(16);
    all(document.getElementById('free')!);
    expect(heard).toHaveLength(32);
  });

  it('gives n8n the release of a key that it saw go down before the page opened', async () => {
    const heard = onDocument(['keydown', 'keyup']);
    const control = { key: 'Control', code: 'ControlLeft' };
    const space = { key: ' ', code: 'Space' };
    press(control);
    press(space);
    await open();
    heard.length = 0;
    press(control, pickedTab()!, 'keyup');
    press(space, document.body, 'keyup');
    expect(heard).toEqual(['keyup in capture Control', 'keyup Control', 'keyup in capture  ', 'keyup  ']);
    heard.length = 0;
    for (const type of ['keydown', 'keyup']) press(control, document.body, type);
    expect(heard).toEqual([]);
  });
});

describe('a key that is held down while the page opens', () => {
  it.each([
    ['Control', 'ControlLeft'],
    [' ', 'Space'],
  ])('is released for n8n, which hears no repeats of it: "%s"', async (key, code) => {
    const heard = onDocument(['keydown', 'keyup']);
    press({ key, code });
    await open();
    heard.length = 0;
    const title = pickedTab()!;
    for (let i = 0; i < 2; i += 1) press({ key, code, repeat: true }, title);
    press({ key, code }, title, 'keyup');
    expect(heard).toEqual([`keyup in capture ${key}`, `keyup ${key}`]);
  });
});

describe('keyboard focus', () => {
  const el = (id: string) => document.getElementById(id)!;
  const inPage = () => (document.activeElement === document.querySelector(PAGE) ? shadow().activeElement : null);
  const search = () => root().querySelector<HTMLElement>('input')!;
  /** What the browser does with Tab: the key goes down, focus moves, the key comes up. */
  const tab = (to: HTMLElement, shiftKey = false) => {
    const from = (document.activeElement === document.querySelector(PAGE) && shadow().activeElement) || document.activeElement!;
    if (!press({ key: 'Tab', code: 'Tab', shiftKey }, from).defaultPrevented) to.focus();
    press({ key: 'Tab', code: 'Tab', shiftKey }, document.activeElement!, 'keyup');
  };

  it.each([false, true])('returns to where it was when n8n moves it by script (a dialog is open: %s)', async (isOpen) => {
    await open();
    show('overlay', isOpen); // above both the page and the field
    search().focus();
    press({ key: 'x' }, search());
    el('field').focus();
    expect(inPage()).toBe(search());
    (document.activeElement as HTMLElement).blur();
    el('node').focus();
    expect(inPage()).toBe(search());
  });

  it('goes from n8n\'s sidebar back into the window', async () => {
    await open();
    search().focus();
    el('home').focus();
    expect(inPage()).toBe(search());
  });

  it('goes to the picked tab when the place where it was is gone', async () => {
    await open();
    toggle().focus();
    flows = [];
    saved();
    await settle();
    el('node').focus();
    expect(inPage()).toBe(pickedTab());
  });

  it("stays in n8n's toasts, open dialogs and menus", async () => {
    await open();
    el('tiny').getBoundingClientRect = () => new DOMRect(); // a checkbox that n8n draws itself
    show('overlay');
    for (const id of ['undo', 'free', 'in-dialog', 'tiny']) {
      for (const move of [() => el(id).focus(), () => tab(el(id)), () => tab(el(id), true)]) {
        search().focus();
        move();
        expect(document.activeElement, id).toBe(el(id));
      }
    }
    show('overlay', false);
    show('popup');
    el('in-menu').focus();
    expect(document.activeElement).toBe(el('in-menu'));
  });

  it('leaves focus in a menu that n8n has not put in its place yet', async () => {
    await open();
    show('popup');
    for (const e of document.querySelectorAll('#popup *')) e.getBoundingClientRect = () => new DOMRect(0, -400, 300, 200);
    el('in-menu').focus();
    expect(document.activeElement).toBe(el('in-menu'));
  });

  it.each([
    ['an open dialog', 'in-dialog'],
    ['something behind the page', 'node'],
  ])('does not fight with a focus trap of n8n in %s', async (_name, id) => {
    await open();
    if (id === 'in-dialog') show('overlay');
    let pulls = 0;
    const trap = (e: Event) => {
      if (e.target === el(id)) return;
      pulls += 1;
      el(id).focus();
    };
    document.addEventListener('focusin', trap);
    stray.push(['focusin', trap, false]);
    el(id).focus();
    el('field').focus();
    expect(document.activeElement).toBe(el(id));
    expect(pulls).toBeLessThan(5);
  });

  it('gives n8n no key from a field behind the page, and Escape and Alt+S still work there', async () => {
    const heard = onDocument(['keydown', 'keyup']);
    for (const close of [() => press({ key: 'Escape' }, el('field')), () => altS({}, el('field'))]) {
      await open();
      press({ key: 'x' }, el('field'));
      press({ key: 'x' }, el('field'), 'keyup');
      close();
      expect(page()).toBeNull();
    }
    expect(heard).toEqual([]);
  });

  it('is left alone while the page is closed', async () => {
    await open();
    altS();
    tab(el('node'));
    expect(document.activeElement).toBe(el('node'));
  });
});

describe('what surrounds the page', () => {
  it('follows the theme of n8n, in the window and on the Schedule page', async () => {
    // The one of happy-dom stops when its callback is garbage collected, so it would fail now and then
    const watched: { observer: object; node: Node; filter?: string[]; run: () => void }[] = [];
    vi.stubGlobal('MutationObserver', class {
      constructor(private readonly run: () => void) {}
      observe = (node: Node, options: MutationObserverInit) =>
        void watched.push({ observer: this, node, filter: options.attributeFilter, run: this.run });
      disconnect = () => void watched.splice(0, watched.length, ...watched.filter((w) => w.observer !== this));
    });
    reload();
    const setTheme = async (theme: string) => {
      document.body.setAttribute('data-theme', theme);
      for (const w of [...watched]) if (w.node === document.body && w.filter?.includes('data-theme')) w.run();
      await settle();
    };
    const themes = () => [
      document.querySelector('[data-n8n-folder-portal-host]')!.getAttribute('data-theme'),
      page()?.querySelector('.ch-root')!.getAttribute('data-theme'),
    ];
    await setTheme('dark');
    expect(themes()).toEqual(['dark', undefined]);
    await setTheme('light');
    expect(themes()).toEqual(['light', undefined]);
    await open();
    expect(themes()).toEqual(['light', 'light']);
    await setTheme('dark');
    expect(themes()).toEqual(['dark', 'dark']);
    await setTheme('light');
    expect(themes()).toEqual(['light', 'light']);
    document.body.removeAttribute('data-theme');
    altS();
    plugin.destroy();
    expect(watched).toEqual([]);
  });

  it('hides the Mascot while it is open', async () => {
    const mascot = () => document.querySelector<HTMLElement>('[data-n8n-mascot-host]')!;
    altS();
    expect(mascot().hasAttribute('data-away')).toBe(true);
    altS();
    expect(mascot().hasAttribute('data-away')).toBe(false);
  });
});

describe('when something breaks', () => {
  it('keeps the window open and shows Try again on its tab when the page throws', async () => {
    const broken = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(() => {
      throw new Error('broken');
    });
    await open();
    expect(page()).not.toBeNull();
    expect(page()!.textContent).toContain('This page stopped after an error.');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).not.toContain('Graceful Fallback');
    altA();
    await settle();
    expect(hubWindow()).not.toBeNull();
    expect(shadow().querySelector('[data-testid="fm-embedded-view"]')).not.toBeNull();
    broken.mockRestore();
    altS();
    await settle();
    [...page()!.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!.click();
    await settle();
    expect(row()).toBeDefined();
  });

  it('leaves no hub element behind after the Graceful Fallback', async () => {
    await open();
    plugin.triggerFallback('test');
    vi.advanceTimersByTime(5000);
    altS();
    await settle();
    expect(document.querySelector(PAGE)).toBeNull();
    const heard = onDocument(['keydown']);
    press({ key: 'd' });
    expect(heard).toHaveLength(2);
  });
});
