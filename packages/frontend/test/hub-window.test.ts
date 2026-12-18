// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlugin, type HostController } from '../src/host/lifecycle.js';

// Switches that break one part of the window on purpose
const breaks = vi.hoisted(() => ({ workflowPage: false, closeIcon: false, mascot: false }));
vi.mock('../src/ui/EmbeddedFolderView.js', async (original) => {
  const real = await original<typeof import('../src/ui/EmbeddedFolderView.js')>();
  return {
    ...real,
    EmbeddedFolderView: (props: Parameters<typeof real.EmbeddedFolderView>[0]) => {
      if (breaks.workflowPage) throw new Error('broken page');
      return real.EmbeddedFolderView(props);
    },
  };
});
vi.mock('../src/ui/Icons.js', async (original) => {
  const real = await original<typeof import('../src/ui/Icons.js')>();
  return {
    ...real,
    X: (props: Parameters<typeof real.X>[0]) => {
      if (breaks.closeIcon) throw new Error('broken frame');
      return real.X(props);
    },
  };
});
vi.mock('@n8n-fm/mascot', async (original) => {
  const real = await original<typeof import('@n8n-fm/mascot')>();
  return {
    ...real,
    mountActopusMascot: (options: Parameters<typeof real.mountActopusMascot>[0]) => {
      if (breaks.mascot) throw new Error('broken mascot');
      return real.mountActopusMascot(options);
    },
  };
});

// The Command Hub window: the real plugin on a copy of n8n's page, n8n and the Folder Service behind a stubbed fetch.

const PORTAL = '[data-n8n-folder-portal-host]';
const SCHEDULE = '[data-n8n-command-hub-host]';
const HOST = `
  <div id="n8n-app"><main id="content"><div class="app-grid">
    <aside id="sidebar"><div id="side-menu">
      <div class="head"><a id="logo" href="/">n8n</a><button id="collapse" type="button"><svg></svg></button></div>
      <div class="scroll"><div><div data-test-id="project-home-menu-item"><a id="home" role="menuitem" href="/home/workflows"><span>Overview</span></a></div></div></div>
    </div></aside>
    <main id="content"><div data-test-id="canvas-wrapper"><div id="node" tabindex="0"></div></div><input id="field"></main>
  </div></main></div>
  <div id="toast"><button id="undo" type="button">Undo</button><input id="free"></div>
  <div id="overlay" class="el-overlay" style="display: none"><div class="el-drawer" role="dialog" style="display: flex"><button id="in-dialog" type="button">OK</button></div></div>`;
const FOLDER = { id: 'f1', name: 'Finance', parentId: null, sortOrder: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
const WORKFLOWS = [
  { id: 'a', name: 'Report', active: false, isArchived: false, versionId: 'v1', activeVersionId: null, tags: [], updatedAt: '2026-12-01' },
];

async function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), 'http://n8n.test');
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const path = url.pathname;
  if (path.endsWith('/bootstrap')) return json({ user: { id: 'u' }, folders: [FOLDER], assignments: [], pins: [], smartGroups: [] });
  if (path === '/rest/workflows') return json({ data: WORKFLOWS, count: WORKFLOWS.length });
  if (path === '/rest/tags' || path === '/rest/credentials') return json({ data: [] });
  if (path === '/rest/settings') return json({ data: { timezone: 'UTC' } });
  if (path.endsWith('/folders') && init?.method === 'POST') return new Response(JSON.stringify({ message: 'A folder with that name exists.' }), { status: 409 });
  return json({ data: {} });
}

let plugin: HostController;
let stray: [string, EventListener, boolean][] = [];
const settle = async () => {
  for (let i = 0; i < 25; i += 1) await new Promise((r) => setImmediate(r));
};
const portal = () => document.querySelector<HTMLElement>(PORTAL)!;
const root = () => portal().shadowRoot!;
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root().querySelector<T>(selector);
const hub = () => $('[data-testid="fm-hub-modal"]');
const isOpen = () => hub() !== null;
const tabs = () => [...root().querySelectorAll<HTMLElement>('[role="tab"]')];
const el = (id: string) => document.getElementById(id)!;
const focused = () => (document.activeElement === portal() ? root().activeElement : document.activeElement);
const press = (init: KeyboardEventInit, target: EventTarget = focused() ?? document.body, type = 'keydown') => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, composed: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const altA = (init: KeyboardEventInit = {}, target?: EventTarget) => press({ key: 'a', code: 'KeyA', altKey: true, ...init }, target);
const show = (id: string, on = true) => void (el(id).style.display = on ? '' : 'none');
async function open() {
  altA();
  await settle();
  expect(isOpen()).toBe(true);
}
function onDocument(types: string[]): string[] {
  const heard: string[] = [];
  for (const type of types) {
    for (const capture of [true, false]) {
      const listener = (e: Event) => void heard.push(`${type}${capture ? ' in capture' : ''} ${(e as KeyboardEvent).key ?? ''}`);
      document.addEventListener(type, listener, capture);
      stray.push([type, listener, capture]);
    }
  }
  return heard;
}
/** happy-dom has no layout. A toast and n8n's dialog lie above the window, which covers all the rest, n8n's sidebar too. */
function layout() {
  const isHidden = (e: Element | null): boolean =>
    e !== null && ((e as HTMLElement).style?.display === 'none' || isHidden(e.parentElement));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (isHidden(this)) return new DOMRect();
    if (this.matches(PORTAL)) return isOpen() ? new DOMRect(0, 0, window.innerWidth, window.innerHeight) : new DOMRect();
    if (this.closest('#sidebar')) return new DOMRect(0, 0, 200, window.innerHeight);
    if (this.closest('#toast')) return new DOMRect(800, 10, 200, 40);
    if (this.closest('#overlay')) return new DOMRect(400, 200, 300, 200);
    return new DOMRect(200, 0, window.innerWidth - 200, window.innerHeight);
  });
  document.elementsFromPoint = (x, y) =>
    ['#toast', '#overlay [role="dialog"]', PORTAL, '#sidebar', '#n8n-app', 'body'].flatMap((selector) => {
      const e = document.querySelector(selector);
      const box = e?.getBoundingClientRect();
      return e && box && x >= box.left && x < box.right && y >= box.top && y < box.bottom ? [e] : [];
    });
}
function storage(name: 'localStorage' | 'sessionStorage') {
  const store = new Map<string, string>();
  const value = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  Object.defineProperty(window, name, { configurable: true, value });
}

beforeEach(() => {
  Object.assign(breaks, { workflowPage: false, closeIcon: false, mascot: false });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  document.head.innerHTML = '';
  document.body.innerHTML = HOST;
  document.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
  window.history.replaceState(null, '', '/home/workflows');
  storage('localStorage');
  storage('sessionStorage');
  layout();
  delete (window as unknown as { n8nExternalHooks?: unknown }).n8nExternalHooks;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(server));
  plugin = startPlugin();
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
  it('opens with the Mascot and closes with Alt+A', async () => {
    const mascot = document.querySelector('[data-n8n-mascot-host]')!.shadowRoot!.querySelector<HTMLElement>('#body')!;
    expect(mascot.getAttribute('aria-label')).toBe('Open the Command Hub');
    expect(mascot.title).toBe('Command Hub (Alt+A)');
    mascot.click();
    await settle();
    expect(isOpen()).toBe(true);
    altA();
    await settle();
    expect(isOpen()).toBe(false);
  });

  it('opens with Alt+A on a Thai layout, and Alt+F does nothing', async () => {
    press({ key: 'ฟ', code: 'KeyA', altKey: true });
    await settle();
    expect(isOpen()).toBe(true);
    press({ key: 'f', code: 'KeyF', altKey: true });
    await settle();
    expect(isOpen()).toBe(true);
    press({ key: 'Escape' });
    press({ key: 'f', code: 'KeyF', altKey: true });
    await settle();
    expect(isOpen()).toBe(false);
  });

  it.each<[string, () => void]>([
    ['while typing', () => altA({}, el('field'))],
    ['on a held key', () => altA({ repeat: true })],
    ['with Ctrl', () => altA({ ctrlKey: true })],
    ['with Meta', () => altA({ metaKey: true })],
    ['with Shift', () => altA({ shiftKey: true })],
    ['on the sign-in page', () => {
      window.history.replaceState(null, '', '/signin');
      altA();
    }],
    ["while a dialog of n8n's is open", () => {
      show('overlay');
      altA();
    }],
  ])('does not open %s', async (_name, act) => {
    act();
    await settle();
    expect(isOpen()).toBe(false);
  });

  it('does not close with Alt+A while a dialog of ours is open', async () => {
    await open();
    $('[data-testid="fm-open-bulk-organizer"]')!.click();
    await settle();
    altA();
    await settle();
    expect($('[data-testid="fm-bulk-modal"]')).not.toBeNull();
    expect(isOpen()).toBe(true);
  });
});

describe('the frame', () => {
  it('holds the name, the close button and the Workflow and Schedule tabs', async () => {
    await open();
    expect(hub()!.getAttribute('aria-label')).toBe('Command Hub');
    expect($('[data-testid="fm-hub-frame"]')!.textContent).toContain('Command Hub');
    expect(root().querySelectorAll('[aria-label="Close Command Hub"]')).toHaveLength(1);
    expect($('[data-testid="fm-embedded-view"] [aria-label^="Close"]')).toBeNull();
    const list = $('[role="tablist"]')!;
    expect(tabs().map((t) => [t.textContent, t.title])).toEqual([
      ['Workflow', 'Workflow (Alt+A)'],
      ['Schedule', 'Schedule (Alt+S)'],
    ]);
    const [tab] = tabs();
    expect(tab!.getAttribute('aria-selected')).toBe('true');
    expect(tab!.title).toBe('Workflow (Alt+A)');
    expect(tab!.tabIndex).toBe(0);
    const panel = root().getElementById(tab!.getAttribute('aria-controls')!)!;
    expect(panel.getAttribute('role')).toBe('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(tab!.id);
    expect(list.getAttribute('aria-label')).toBe('Pages');
    await (async () => {
      $('[aria-label="Close Command Hub"]')!.click();
      await settle();
    })();
    expect(isOpen()).toBe(false);
  });

  it('names Alt+A and the Folder Panel in the panel', async () => {
    await open();
    expect($('.fm-sidebar-header .fm-kbd')!.textContent).toBe('Alt+A');
    expect($('[data-testid="fm-sidebar-tree"]')!.getAttribute('aria-label')).toBe('Folder Panel');
    expect($('[data-testid="fm-sidebar-resizer"]')!.getAttribute('aria-label')).toBe('Resize Folder Panel');
  });
});

describe('keys', () => {
  const TYPES = ['keydown', 'keyup', 'copy', 'cut', 'paste'];
  const all = (target: EventTarget) => {
    for (const key of ['Backspace', 'd', 'ArrowDown']) press({ key }, target);
    press({ key: 'd' }, target, 'keyup');
    for (const type of ['copy', 'cut', 'paste']) target.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  };

  it('lets no key or paste in the window reach n8n, from anywhere behind it, the sidebar too', async () => {
    await open();
    const heard = onDocument(TYPES);
    for (const target of [$('[data-testid="fm-search-input"]')!, tabs()[0]!, portal(), document.body, el('node'), el('field'), el('home')]) {
      all(target);
    }
    expect(heard).toEqual([]);
  });

  it('keeps its own keys working', async () => {
    await open();
    const search = $<HTMLInputElement>('[data-testid="fm-search-input"]')!;
    let heard = 0;
    search.addEventListener('keydown', () => (heard += 1));
    press({ key: 'x' }, search);
    expect(heard).toBe(1);
  });

  it("leaves n8n's dialogs above the window and its toasts their keys and Escape", async () => {
    await open();
    show('overlay');
    const heard = onDocument(['keydown']);
    press({ key: 'd' }, el('in-dialog'));
    press({ key: 'Escape' }, el('in-dialog'));
    press({ key: 'd' }, el('free'));
    expect(heard).toHaveLength(6);
    expect(isOpen()).toBe(true);
  });
});

describe('focus', () => {
  /** What the browser does with Tab: the key goes down, focus moves unless that is prevented, the key comes up. */
  const tab = (to: HTMLElement, shiftKey = false) => {
    const down = press({ key: 'Tab', code: 'Tab', shiftKey });
    if (!down.defaultPrevented) to.focus();
    press({ key: 'Tab', code: 'Tab', shiftKey }, focused()!, 'keyup');
  };
  const controls = () =>
    [...hub()!.querySelectorAll<HTMLElement>('button, input, select, [tabindex]')].filter((e) => e.tabIndex >= 0 && !(e as HTMLButtonElement).disabled);

  it('starts on the picked tab and goes back to where it was on closing', async () => {
    el('node').focus();
    await open();
    expect(focused()).toBe(tabs()[0]);
    press({ key: 'Escape' });
    await settle();
    expect(document.activeElement).toBe(el('node'));
  });

  it('goes round inside the window with Tab and Shift+Tab', async () => {
    await open();
    const list = controls();
    list.at(-1)!.focus();
    tab(el('home'));
    expect(focused()).toBe(list[0]);
    tab(el('home'), true);
    expect(focused()).toBe(list.at(-1));
  });

  it("comes back from n8n's sidebar and what lies behind, and stays in n8n's dialogs and toasts", async () => {
    await open();
    const search = $('[data-testid="fm-search-input"]')!;
    for (const id of ['home', 'collapse', 'node']) {
      search.focus();
      el(id).focus();
      expect(focused(), id).toBe(search);
    }
    show('overlay');
    for (const id of ['in-dialog', 'undo']) {
      el(id).focus();
      expect(document.activeElement, id).toBe(el(id));
    }
  });
});

describe('the Schedule tab', () => {
  const picked = () => tabs().find((t) => t.getAttribute('aria-selected') === 'true')!.textContent;
  const altS = (init: KeyboardEventInit = {}) => press({ key: 'ห', code: 'KeyS', altKey: true, ...init });

  it('opens with Alt+S, switches with Alt+A and Alt+S, and closes with the key of the tab in front', async () => {
    altS();
    await settle();
    expect(picked()).toBe('Schedule');
    expect(focused()).toBe(tabs()[1]);
    altA();
    await settle();
    expect([isOpen(), picked()]).toEqual([true, 'Workflow']);
    expect(focused()).toBe(tabs()[0]);
    altS();
    await settle();
    altS();
    await settle();
    expect(isOpen()).toBe(false);
  });

  it('opens on Workflow from the Mascot, also after Schedule was in front', async () => {
    altS();
    await settle();
    press({ key: 'Escape' });
    document.querySelector('[data-n8n-mascot-host]')!.shadowRoot!.querySelector<HTMLElement>('#body')!.click();
    await settle();
    expect(picked()).toBe('Workflow');
  });

  it('moves between the tabs with the arrow keys', async () => {
    await open();
    press({ key: 'ArrowRight' }, tabs()[0]);
    await settle();
    expect(picked()).toBe('Schedule');
    expect(focused()).toBe(tabs()[1]);
    press({ key: 'ArrowRight' }, tabs()[1]);
    await settle();
    expect(picked()).toBe('Workflow');
    press({ key: 'End' }, tabs()[0]);
    await settle();
    expect(picked()).toBe('Schedule');
  });

  it('leaves nothing of ours in the sidebar, and Alt+H does nothing', async () => {
    vi.advanceTimersByTime(3000);
    expect(el('sidebar').querySelector('[data-n8n-command-hub-entry]')).toBeNull();
    press({ key: 'h', code: 'KeyH', altKey: true });
    await settle();
    expect(isOpen()).toBe(false);
    expect(document.querySelector(SCHEDULE)).toBeNull();
  });

  it('closes an open workflow menu when the tab changes', async () => {
    await open();
    $('[data-testid="fm-wf-menu-btn-Report"]')!.click();
    await settle();
    expect($('[data-testid="fm-wf-action-menu"]')).not.toBeNull();
    tabs()[1]!.click();
    await settle();
    expect($('[data-testid="fm-wf-action-menu"]')).toBeNull();
  });

  it('keeps the search of each page through a tab change, and starts afresh after closing', async () => {
    await open();
    const search = $<HTMLInputElement>('[data-testid="fm-search-input"]')!;
    search.value = 'Rep';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    altS();
    await settle();
    const scheduleSearch = $<HTMLInputElement>('[data-testid="fm-schedule-page"] input[type="search"]')!;
    scheduleSearch.value = 'Rep';
    scheduleSearch.dispatchEvent(new Event('input', { bubbles: true }));
    altA();
    await settle();
    expect($<HTMLInputElement>('[data-testid="fm-search-input"]')!.value).toBe('Rep');
    altS();
    await settle();
    expect($<HTMLInputElement>('[data-testid="fm-schedule-page"] input[type="search"]')!.value).toBe('Rep');
    altS();
    await settle();
    altS();
    await settle();
    expect($<HTMLInputElement>('[data-testid="fm-schedule-page"] input[type="search"]')!.value).toBe('');
  });
});

describe('when something breaks', () => {
  const picked = () => tabs().find((t) => t.getAttribute('aria-selected') === 'true')!.textContent;
  const altS = () => press({ key: 's', code: 'KeyS', altKey: true });
  const page = (id: string) => $(`#fm-page-${id}`)!;
  const banner = (id: string) => page(id).querySelector<HTMLElement>('[data-testid="fm-error-banner"]');
  const fellBack = () => (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.some((c) => String(c[0]).includes('Graceful Fallback'));
  async function refuseNewFolder() {
    $('[data-testid="fm-add-root-folder"]')!.click();
    await settle();
    const input = $<HTMLInputElement>('[data-testid="fm-new-folder-input"]')!;
    input.value = 'Taxes';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    $('[data-testid="fm-new-folder-submit"]')!.click();
    await settle();
  }

  it('keeps an error of the Workflow page on its tab, with Try again', async () => {
    breaks.workflowPage = true;
    await open();
    expect(page('workflow').textContent).toContain('This page stopped after an error.');
    expect(fellBack()).toBe(false);
    altS();
    await settle();
    expect(picked()).toBe('Schedule');
    expect(page('schedule').querySelector('input[type="search"]')).not.toBeNull();
    $('[data-testid="fm-view-unassigned"]')!.click();
    await settle();
    expect(isOpen()).toBe(true);
    altA();
    await settle();
    breaks.workflowPage = false;
    [...page('workflow').querySelectorAll('button')].find((b) => b.textContent === 'Try again')!.click();
    await settle();
    expect($('[data-testid="fm-embedded-view"]')).not.toBeNull();
  });

  it('shows a refused Folder Panel action on Schedule, and it can be dismissed', async () => {
    altS();
    await settle();
    await refuseNewFolder();
    expect(banner('schedule')?.textContent).toContain('A folder with that name exists.');
    banner('schedule')!.querySelector<HTMLElement>('[aria-label="Dismiss error"]')!.click();
    await settle();
    expect(banner('schedule')).toBeNull();
    expect(page('schedule').querySelector('input[type="search"]')).not.toBeNull();
  });

  it('shows a refused Folder Panel action on a Workflow page that stopped', async () => {
    breaks.workflowPage = true;
    await open();
    await refuseNewFolder();
    expect(banner('workflow')?.textContent).toContain('A folder with that name exists.');
  });

  it('keeps an error of the Workflow page off Schedule', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('/workflow-dependencies') ? new Response('{"message":"Dependencies refused"}', { status: 500 }) : server(input, init)));
    await open();
    expect(banner('workflow')).not.toBeNull();
    altS();
    await settle();
    expect(banner('schedule')).toBeNull();
    await refuseNewFolder();
    expect(banner('schedule')?.textContent).toContain('A folder with that name exists.');
  });

  it('keeps a refused action of the Workflow page off Schedule', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('/archive') ? new Response('{"message":"Archive refused"}', { status: 500 }) : server(input, init)));
    await open();
    $('[data-testid="fm-archive-wf-btn-Report"]')!.click();
    await settle();
    expect(banner('workflow')?.textContent).toContain('Archive refused');
    altS();
    await settle();
    expect(banner('schedule')).toBeNull();
  });

  it('shows no banner on Schedule when the shared data cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('/bootstrap') ? new Response('{}', { status: 500 }) : server(input, init)));
    altS();
    await settle();
    expect(page('schedule').textContent).toContain('Try again');
    expect(banner('schedule')).toBeNull();
    altA();
    await settle();
    expect(banner('workflow')).not.toBeNull();
  });

  it('sets off the Graceful Fallback when the frame fails in a redraw of its own, and ends the timers of the pages', async () => {
    altS();
    await settle();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    breaks.closeIcon = true;
    $('[data-testid="fm-sidebar-resizer"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 300 }));
    await settle();
    expect(fellBack()).toBe(true);
    expect(document.querySelector(PORTAL)).toBeNull();
    expect(document.querySelector('[data-n8n-mascot-host]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('the launcher button that stands in for a failed Mascot', () => {
    const launcher = () => $('[data-testid="fm-static-launcher"]');
    const route = (path: string) => {
      const hooks = (window as unknown as { n8nExternalHooks: Record<string, Record<string, Array<(s: unknown, m: unknown) => void>>> }).n8nExternalHooks;
      window.history.replaceState(null, '', path);
      hooks.main!.routeChange!.forEach((fn) => fn({}, { to: { path } }));
    };
    async function restart(path: string) {
      plugin.destroy();
      await settle();
      document.querySelectorAll('[data-n8n-folder-fallback-toast]').forEach((n) => n.remove());
      delete (window as unknown as { n8nExternalHooks?: unknown }).n8nExternalHooks;
      window.history.replaceState(null, '', path);
      breaks.mascot = true;
      plugin = startPlugin();
      await settle();
    }

    it('shows in n8n and opens the window', async () => {
      await restart('/home/workflows');
      launcher()!.click();
      await settle();
      expect(isOpen()).toBe(true);
    });

    it('does not show on the sign-in and set-up pages, and shows once n8n opens', async () => {
      await restart('/signin');
      expect(launcher()).toBeNull();
      route('/setup');
      await settle();
      expect(launcher()).toBeNull();
      route('/home/workflows');
      await settle();
      expect(launcher()).not.toBeNull();
      route('/signin');
      await settle();
      expect(launcher()).toBeNull();
    });
  });
});
