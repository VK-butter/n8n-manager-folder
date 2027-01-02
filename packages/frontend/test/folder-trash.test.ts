// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlugin, type HostController } from '../src/host/lifecycle.js';

// The trash of the Folder Panel: the real plugin with n8n and the Folder Service behind a stubbed fetch.

const folder = (id: string, name: string, parentId: string | null = null) => ({ id, name, parentId, sortOrder: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
const DAY = 24 * 60 * 60 * 1000;
const deleted = (id: string, name: string, parentId: string | null, daysAgo: number, deletedBy: string) => ({
  id, name, parentId, deletedBy,
  deletedAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
  expiresAt: new Date(Date.now() + (30 - daysAgo) * DAY).toISOString(),
});
let folders: ReturnType<typeof folder>[];
let trash: ReturnType<typeof deleted>[] | undefined;
let refuse: string | null;
let down: boolean;
let workflowsHeld: Promise<void> | null;

async function server(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const path = new URL(String(input), 'http://n8n.test').pathname;
  if (path.endsWith('/bootstrap')) {
    if (down) return json({ error: { code: 'INTERNAL', message: 'The Folder Service is down' } }, 503);
    return json({ user: { id: 'u' }, folders, deletedFolders: trash, assignments: [], pins: [], smartGroups: [] });
  }
  const restore = /\/folders\/([^/]+)\/restore$/.exec(path);
  if (restore && init?.method === 'POST') {
    if (refuse) return json({ error: { code: 'FOLDER_NOT_FOUND', message: refuse } }, 404);
    const back = trash!.find((f) => f.id === restore[1])!;
    trash = trash!.filter((f) => f !== back);
    const restored = folder(back.id, back.name, back.parentId);
    folders = [...folders, restored];
    return json(restored);
  }
  if (path.includes('/folders/') && init?.method === 'DELETE') {
    trash = [deleted('f1', 'Finance', null, 0, 'ann@example.local'), ...trash!];
    folders = folders.filter((f) => f.id !== 'f1');
    return json({ deletedId: 'f1', promotedFolderCount: 0, promotedAssignmentCount: 0 });
  }
  if (path === '/rest/workflows') await workflowsHeld;
  if (path === '/rest/workflows') return json({ data: [], count: 0 });
  if (path === '/rest/tags' || path === '/rest/credentials') return json({ data: [] });
  return json({ data: {} });
}

let plugin: HostController;
const settle = async () => {
  for (let i = 0; i < 25; i += 1) await new Promise((r) => setImmediate(r));
};
const root = () => document.querySelector('[data-n8n-folder-portal-host]')!.shadowRoot!;
const $ = (testId: string) => root().querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const click = async (el: HTMLElement) => {
  el.focus();
  el.click();
  await settle();
};
const press = async (init: KeyboardEventInit) => {
  (root().activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, ...init }));
  await settle();
};
const openWindow = () => press({ key: 'a', code: 'KeyA', altKey: true });
/** The next refresh stops after it has read the folders. Returns the call that lets it finish. */
const holdRefresh = () => {
  let go!: () => void;
  workflowsHeld = new Promise<void>((resolve) => (go = resolve));
  return async () => {
    go();
    await settle();
    await settle();
  };
};
/** The Folder Service after a colleague restored Tax. */
const colleagueRestoresTax = () => {
  trash = trash!.filter((f) => f.id !== 't1');
  folders = [...folders, folder('t1', 'Tax', 'f1')];
};

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  window.history.replaceState(null, '', '/home/workflows');
  for (const name of ['localStorage', 'sessionStorage']) {
    const store = new Map<string, string>();
    const value = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    Object.defineProperty(window, name, { configurable: true, value });
  }
  folders = [folder('f1', 'Finance')];
  trash = [deleted('t1', 'Tax', 'f1', 2, 'ann@example.local'), deleted('t2', 'Payroll', 'gone', 29, 'ben@example.local')];
  refuse = null;
  down = false;
  workflowsHeld = null;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(server));
  plugin = startPlugin();
});
afterEach(async () => {
  plugin.destroy();
  await settle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Trash in the Folder Panel', () => {
  it('shows who deleted each folder, where it goes back to and how long it stays', async () => {
    await openWindow();
    expect($('fm-open-trash')!.textContent).toContain('2');
    await click($('fm-open-trash')!);
    const tax = $('fm-trash-item-Tax')!.textContent!;
    expect(tax).toContain('ann@example.local');
    expect(tax).toContain('Finance');
    expect(tax).toContain('28 days left');
    const payroll = $('fm-trash-item-Payroll')!.textContent!;
    expect(payroll).toContain('ben@example.local');
    expect(payroll).toContain('top level');
    expect(payroll).toContain('1 day left');
  });

  it('restores a folder into the open tree, keeps focus in the dialog, and Escape goes back to the row', async () => {
    await openWindow();
    await click($('fm-open-trash')!);
    await click($('fm-restore-folder-Tax')!);
    expect($('fm-trash-item-Tax')).toBeNull();
    expect($('fm-folder-item-Tax')).not.toBeNull(); // Finance was closed, and opens to show it
    expect($('fm-trash-dialog')!.contains(root().activeElement)).toBe(true);
    await click($('fm-restore-folder-Payroll')!);
    expect($('fm-trash-dialog')!.textContent).toContain('empty');
    await press({ key: 'Escape' });
    expect($('fm-trash-dialog')).toBeNull();
    expect(root().activeElement).toBe($('fm-open-trash'));
  });

  it('says in the dialog why a folder could not be restored', async () => {
    await openWindow();
    await click($('fm-open-trash')!);
    refuse = 'This folder is not in the Trash any more';
    await click($('fm-restore-folder-Tax')!);
    expect($('fm-trash-dialog')!.textContent).toContain(refuse);
    expect($('fm-trash-item-Tax')).not.toBeNull();
    expect($('fm-trash-dialog')!.contains(root().activeElement)).toBe(true);
  });

  it('shows the folder in the tree when a colleague was faster', async () => {
    await openWindow();
    await click($('fm-open-trash')!);
    colleagueRestoresTax();
    refuse = 'This folder is not in the Trash any more';
    await click($('fm-restore-folder-Tax')!);
    expect($('fm-trash-dialog')!.textContent).toContain(refuse);
    expect($('fm-trash-item-Tax')).toBeNull();
    expect($('fm-folder-item-Tax')).not.toBeNull();
    expect($('fm-open-trash')!.textContent).toContain('1');
  });

  it('opens every folder above the one that is back', async () => {
    folders = [folder('g', 'Grand'), folder('f1', 'Finance', 'g')];
    await openWindow();
    expect($('fm-folder-item-Finance')).toBeNull();
    await click($('fm-open-trash')!);
    await click($('fm-restore-folder-Tax')!);
    expect($('fm-folder-item-Tax')).not.toBeNull();
  });

  it('does not call the Trash empty before it was read', async () => {
    const finish = holdRefresh();
    await openWindow();
    expect($('fm-open-trash')!.textContent).toBe('Trash');
    await click($('fm-open-trash')!);
    expect($('fm-trash-dialog')!.textContent).toContain('Loading');
    expect($('fm-trash-dialog')!.textContent).not.toContain('empty');
    await finish();
    expect($('fm-trash-item-Tax')).not.toBeNull();
  });

  it('says why the Trash could not be read, and tries again', async () => {
    down = true;
    await openWindow();
    await click($('fm-open-trash')!);
    expect($('fm-trash-dialog')!.textContent).toContain('The Folder Service is down');
    expect($('fm-trash-dialog')!.textContent).not.toContain('empty');
    down = false;
    await click([...$('fm-trash-dialog')!.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!);
    expect($('fm-trash-item-Tax')).not.toBeNull();
    expect($('fm-trash-dialog')!.textContent).not.toContain('down');
    expect($('fm-trash-dialog')!.contains(root().activeElement)).toBe(true);
  });

  it('keeps a restore and a delete that happen while a refresh runs', async () => {
    trash![1]!.parentId = null;
    await openWindow();
    await press({ key: 'Escape' });
    const finish = holdRefresh();
    await openWindow();
    await click($('fm-open-trash')!);
    await click($('fm-restore-folder-Payroll')!);
    await press({ key: 'Escape' });
    await click($('fm-delete-folder-Finance')!);
    await click($('fm-confirm-delete-folder')!);
    await finish();
    expect($('fm-folder-item-Payroll')).not.toBeNull();
    expect($('fm-folder-item-Finance')).toBeNull();
    await click($('fm-open-trash')!);
    expect($('fm-trash-item-Payroll')).toBeNull();
    expect($('fm-trash-item-Finance')).not.toBeNull();
  });

  it('keeps focus in the dialog when a refresh takes the row with focus away', async () => {
    await openWindow();
    await press({ key: 'Escape' });
    colleagueRestoresTax();
    const finish = holdRefresh();
    await openWindow();
    await click($('fm-open-trash')!);
    expect(root().activeElement).toBe($('fm-restore-folder-Tax')); // still the list of the first opening
    await finish();
    expect($('fm-trash-item-Tax')).toBeNull();
    expect(root().activeElement).toBe($('fm-restore-folder-Payroll'));
  });

  it('leaves focus in a dialog of n8n when a refresh takes the row away', async () => {
    await openWindow();
    await press({ key: 'Escape' });
    colleagueRestoresTax();
    const finish = holdRefresh();
    await openWindow();
    await click($('fm-open-trash')!);
    expect(root().activeElement).toBe($('fm-restore-folder-Tax'));
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"><input id="n8n-field"></div>');
    const field = document.getElementById('n8n-field')!;
    field.focus();
    await finish();
    expect($('fm-trash-item-Tax')).toBeNull();
    expect(document.activeElement).toBe(field);
    $('fm-restore-folder-Payroll')!.click();
    await settle();
    expect($('fm-trash-item-Payroll')).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it('keeps the reason of a refusal when a refresh ends', async () => {
    await openWindow();
    await press({ key: 'Escape' });
    const finish = holdRefresh();
    await openWindow();
    await click($('fm-open-trash')!);
    refuse = 'Would nest too deep';
    await click($('fm-restore-folder-Tax')!);
    await finish();
    expect($('fm-trash-dialog')!.textContent).toContain(refuse);
  });

  it('keeps the reason of a refusal after two restores that follow a failed refresh', async () => {
    trash!.push(deleted('t3', 'Third', null, 3, 'ann@example.local'));
    await openWindow();
    await press({ key: 'Escape' });
    down = true;
    await openWindow();
    await click($('fm-open-trash')!);
    down = false;
    const finish = holdRefresh();
    await click($('fm-restore-folder-Tax')!);
    await click($('fm-restore-folder-Payroll')!);
    refuse = 'Would nest too deep';
    await click($('fm-restore-folder-Third')!);
    await finish();
    expect($('fm-trash-dialog')!.textContent).toContain(refuse);
    expect($('fm-folder-item-Tax')).not.toBeNull();
  });

  it('no longer says that the Trash could not be read after a restore', async () => {
    await openWindow();
    await press({ key: 'Escape' });
    down = true;
    await openWindow();
    await click($('fm-open-trash')!);
    expect($('fm-trash-dialog')!.textContent).toContain('is down');
    down = false;
    await click($('fm-restore-folder-Tax')!);
    await settle();
    expect($('fm-trash-item-Tax')).toBeNull();
    expect($('fm-trash-dialog')!.textContent).not.toContain('is down');
  });

  it('never promises more than 30 days when the clock here is slow', async () => {
    trash = [deleted('t1', 'Tax', null, -5 / (24 * 60 * 60), 'ann@example.local')]; // deleted 5 seconds from now
    await openWindow();
    await click($('fm-open-trash')!);
    expect($('fm-trash-item-Tax')!.textContent).toContain('30 days left');
  });

  it('puts a folder in the trash after the delete dialog, which says so', async () => {
    trash = [];
    await openWindow();
    await click($('fm-delete-folder-Finance')!);
    expect($('fm-delete-folder-dialog')!.textContent).toContain('30 days');
    await click($('fm-confirm-delete-folder')!);
    await click($('fm-open-trash')!);
    expect($('fm-trash-item-Finance')!.textContent).toContain('30 days left');
  });

  it('is empty with a Folder Service that does not send a trash yet', async () => {
    trash = undefined;
    await openWindow();
    await click($('fm-open-trash')!);
    expect($('fm-trash-dialog')!.textContent).toContain('empty');
  });
});
