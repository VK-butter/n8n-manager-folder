// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlugin, type HostController } from '../src/host/lifecycle.js';

// The real plugin with n8n and the Folder Service behind a stubbed fetch. Keys are pressed one at a time, where focus is.

const FOLDER = { id: 'f1', name: 'Finance', parentId: null, sortOrder: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
const WORKFLOWS = [
  { id: 'a', name: 'Report', active: false, isArchived: false, versionId: 'v1', activeVersionId: null, tags: [], updatedAt: '2026-12-01' },
  { id: 'b', name: 'Old', active: false, isArchived: true, versionId: 'v1', activeVersionId: null, tags: [], updatedAt: '2026-12-01' },
];
let folders: (typeof FOLDER)[];

async function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), 'http://n8n.test');
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const path = url.pathname;
  if (path.endsWith('/bootstrap')) {
    return json({ user: { id: 'u' }, folders, assignments: [], pins: [], smartGroups: [] });
  }
  if (path.includes('/folders/') && init?.method === 'DELETE') {
    folders = [];
    return json({ deletedFolderId: 'f1', promotedFolderIds: [], promotedWorkflowIds: [] });
  }
  if (path === '/rest/workflows') return json({ data: WORKFLOWS, count: WORKFLOWS.length });
  if (path === '/rest/tags' || path === '/rest/credentials') return json({ data: [] });
  return json({ data: {} });
}

let plugin: HostController;
const settle = async () => {
  for (let i = 0; i < 25; i += 1) await new Promise((r) => setImmediate(r));
};
const root = () => document.querySelector('[data-n8n-folder-portal-host]')!.shadowRoot!;
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root().querySelector<T>(selector);
const byLabel = (label: string) => $(`[aria-label="${label}"]`)!;
const windowOpen = () => $('[data-testid="fm-hub-modal"]') !== null;
/** The element that has focus, inside our Shadow Root. */
const focused = () => (document.activeElement === root().host ? root().activeElement : document.activeElement);
const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...init });
  (focused() ?? document.body).dispatchEvent(event);
  return event;
};
async function escape() {
  press('Escape');
  await settle();
}
async function click(el: HTMLElement) {
  el.focus();
  el.click();
  await settle();
}
async function openWindow() {
  press('f', { code: 'KeyF', altKey: true });
  await settle();
  expect(windowOpen()).toBe(true);
}

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  window.history.replaceState(null, '', '/home/workflows');
  for (const name of ['localStorage', 'sessionStorage']) {
    const store = new Map<string, string>();
    const value = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    Object.defineProperty(window, name, { configurable: true, value });
  }
  folders = [FOLDER];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(server));
  plugin = startPlugin();
  await openWindow();
});

afterEach(async () => {
  plugin.destroy();
  await settle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Escape closes one thing at a time', () => {
  it('closes the workflow menu, gives focus back to its button, then closes the window', async () => {
    const button = $('[data-testid="fm-wf-menu-btn-Report"]')!;
    await click(button);
    expect(focused()?.getAttribute('role')).toBe('menuitem');
    await escape();
    expect($('[data-testid="fm-wf-action-menu"]')).toBeNull();
    expect(windowOpen()).toBe(true);
    expect(focused()).toBe(button);
    await escape();
    expect(windowOpen()).toBe(false);
  });

  it.each<[string, () => HTMLElement, string]>([
    ['New Smart Group', () => byLabel('New Smart Group'), 'fm-smart-group-modal'],
    ['Bulk', () => $('[data-testid="fm-open-bulk-organizer"]')!, 'fm-bulk-modal'],
    ['Delete folder', () => $('[data-testid="fm-delete-folder-Finance"]')!, 'fm-delete-folder-modal'],
    ['Edit tags', () => byLabel('Edit tags for Report'), 'fm-tags-modal'],
  ])('closes the dialog of %s, gives focus back to its opener, then closes the window', async (_name, opener, id) => {
    const button = opener();
    await click(button);
    const dialog = $(`[data-testid="${id}"]`)!;
    expect(dialog).not.toBeNull();
    expect(dialog.contains(focused())).toBe(true);
    await escape();
    expect($(`[data-testid="${id}"]`)).toBeNull();
    expect(windowOpen()).toBe(true);
    expect(focused()).toBe(button);
    await escape();
    expect(windowOpen()).toBe(false);
  });

  it('gives focus to the menu button when a dialog that a menu item opened closes', async () => {
    const button = $('[data-testid="fm-wf-menu-btn-Report"]')!;
    await click(button);
    await click($('[data-testid="fm-wf-menu-tags"]')!);
    expect($('[data-testid="fm-tags-modal"]')!.contains(focused())).toBe(true);
    await escape();
    expect(focused()).toBe(button);
    expect(windowOpen()).toBe(true);
  });

  it.each<[string, () => HTMLElement]>([
    ['renaming a folder', () => byLabel('Rename Finance')],
    ['renaming a workflow', () => $('[data-testid="fm-rename-wf-btn-Report"]')!],
    ['a new root folder', () => $('[data-testid="fm-add-root-folder"]')!],
    ['a new subfolder', () => $('[data-testid="fm-add-subfolder-Finance"]')!],
  ])('closes the field for %s, then the window', async (_name, opener) => {
    const inputs = () => [...root().querySelectorAll<HTMLInputElement>('input')];
    const earlier = inputs();
    await click(opener());
    const field = inputs().find((i) => !earlier.includes(i));
    expect(field).toBeDefined();
    field!.focus(); // happy-dom does not apply autoFocus
    await escape();
    expect(field!.isConnected).toBe(false);
    expect(windowOpen()).toBe(true);
    expect(root().contains(focused())).toBe(true);
    await escape();
    expect(windowOpen()).toBe(false);
  });

  it('closes an open field first while focus is somewhere else in the window', async () => {
    await click(byLabel('Rename Finance'));
    const count = root().querySelectorAll('input').length;
    $('[data-testid="fm-search-input"]')!.focus();
    await escape();
    expect(root().querySelectorAll('input').length).toBe(count - 1);
    expect(windowOpen()).toBe(true);
  });
});

describe('focus in dialogs', () => {
  it('keeps Tab and Shift+Tab inside the dialog', async () => {
    await click($('[data-testid="fm-delete-folder-Finance"]')!);
    const dialog = $('[data-testid="fm-delete-folder-modal"]')!;
    const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea')];
    controls.at(-1)!.focus();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(focused()).toBe(controls[0]);
    press('Tab', { shiftKey: true });
    expect(focused()).toBe(controls.at(-1));
  });

  it('starts on a control that does not delete anything', async () => {
    await click($('[data-testid="fm-delete-folder-Finance"]')!);
    expect(focused()?.textContent).toBe('Cancel');
  });

  it('stays in the window when the control that opened the dialog is gone', async () => {
    await click($('[data-testid="fm-delete-folder-Finance"]')!);
    await click($('[data-testid="fm-confirm-delete-folder"]')!);
    expect($('[data-testid="fm-delete-folder-modal"]')).toBeNull();
    expect($('[data-testid="fm-delete-folder-Finance"]')).toBeNull();
    expect(document.activeElement).toBe(root().host);
    expect($('[data-testid="fm-hub-modal"]')!.contains(root().activeElement)).toBe(true);
  });
});
