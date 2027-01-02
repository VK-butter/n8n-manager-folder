import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';
import { SqliteFolderStore } from '../src/store/sqlite-store.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const DAY = 24 * 60 * 60 * 1000;
const ANN = 'ann@example.local';

describe('Folder trash', () => {
  let store: SqliteFolderStore;
  let now: number;

  beforeEach(async () => {
    now = Date.parse('2026-12-01T00:00:00.000Z');
    store = new SqliteFolderStore(':memory:', () => now);
    await store.init();
  });
  afterEach(() => store.close());

  const add = async (name: string, parentId: string | null = null) =>
    (await store.createFolder({ name, parentId })).id;
  const parentOf = async (id: string) => (await store.listFolders()).find((f) => f.id === id)?.parentId;
  const folderOf = async (workflowId: string) =>
    (await store.listAssignments()).find((a) => a.workflowId === workflowId)?.folderId;
  const trash = async () => (await store.listDeletedFolders()).map((f) => f.name);

  it('lists who deleted a folder and when, newest first', async () => {
    const a = await add('A');
    const b = await add('B');
    await store.deleteFolder(a, ANN);
    now += DAY;
    await store.deleteFolder(b, 'ben@example.local');

    expect(await store.listDeletedFolders()).toEqual([
      { id: b, name: 'B', parentId: null, deletedBy: 'ben@example.local', deletedAt: '2026-12-02T00:00:00.000Z', expiresAt: '2027-01-01T00:00:00.000Z' },
      { id: a, name: 'A', parentId: null, deletedBy: ANN, deletedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z' },
    ]);
  });

  it('restores name, place, order, workflows, subfolders and the pins of every user', async () => {
    const top = await add('Top');
    const finance = (await store.createFolder({ name: 'Finance', parentId: top, sortOrder: 3 })).id;
    const tax = await add('Tax', finance);
    await store.assignWorkflow('w1', finance);
    const before = (await store.listFolders()).find((f) => f.id === finance);
    const pin1 = await store.createPin('u1', { targetType: 'folder', targetId: finance });
    const pin2 = await store.createPin('u2', { targetType: 'folder', targetId: finance });

    await store.deleteFolder(finance, ANN);
    expect(await parentOf(tax)).toBe(top);
    expect(await folderOf('w1')).toBe(top);
    expect(await store.listPins('u1')).toEqual([]);
    expect(await store.reorderPins('u1', [])).toEqual([]);

    const restored = await store.restoreFolder(finance);
    expect(restored).toEqual({ ...before, updatedAt: restored.updatedAt });
    expect(await parentOf(tax)).toBe(finance);
    expect(await folderOf('w1')).toBe(finance);
    expect(await store.listPins('u1')).toEqual([pin1]);
    expect(await store.listPins('u2')).toEqual([pin2]);
    expect(await trash()).toEqual([]);
  });

  it('takes back the workflows that a delete at the top level left Unassigned', async () => {
    const finance = await add('Finance');
    await store.assignWorkflow('w1', finance);
    await store.deleteFolder(finance, ANN);
    expect(await folderOf('w1')).toBeUndefined();

    await store.restoreFolder(finance);
    expect(await folderOf('w1')).toBe(finance);
  });

  it('leaves what somebody moved since the delete where it is', async () => {
    const accounts = await add('Accounts');
    const top = await add('Top');
    const finance = await add('Finance', top);
    const [tax, audit, renamed] = [await add('Tax', finance), await add('Audit', finance), await add('Old', finance)];
    await store.bulkAssignWorkflows({ workflowIds: ['one', 'bulk', 'none', 'gone', 'stays'], folderId: finance });
    await store.deleteFolder(finance, ANN);

    await store.assignWorkflow('one', accounts);
    await store.bulkAssignWorkflows({ workflowIds: ['bulk'], folderId: accounts });
    await store.assignWorkflow('none', null);
    await store.removeMissingWorkflows(['gone']);
    await store.updateFolder(tax, { parentId: accounts });
    await store.reorderFolders({ folderId: audit, targetParentId: null, orderedSiblingIds: [audit] });
    await store.updateFolder(renamed, { name: 'New' }); // not a move

    await store.restoreFolder(finance);
    expect(await folderOf('one')).toBe(accounts);
    expect(await folderOf('bulk')).toBe(accounts);
    expect(await folderOf('none')).toBeUndefined();
    expect(await folderOf('gone')).toBeUndefined();
    expect(await folderOf('stays')).toBe(finance);
    expect(await parentOf(tax)).toBe(accounts);
    expect(await parentOf(audit)).toBeNull();
    expect(await parentOf(renamed)).toBe(finance);
  });

  it('restores to the top level when the parent is gone, whichever comes back first', async () => {
    const build = async () => {
      const finance = await add('Finance');
      const tax = await add('Tax', finance);
      await store.assignWorkflow('w1', tax);
      await store.deleteFolder(tax, ANN);
      await store.deleteFolder(finance, ANN);
      return { finance, tax };
    };

    const first = await build();
    await store.restoreFolder(first.tax);
    expect(await parentOf(first.tax)).toBeNull();
    expect(await folderOf('w1')).toBe(first.tax);
    await store.restoreFolder(first.finance); // was deleted later, so it does not take the workflow out of Tax
    expect(await folderOf('w1')).toBe(first.tax);

    const second = await build();
    await store.restoreFolder(second.finance);
    expect(await folderOf('w1')).toBe(second.finance);
    await store.restoreFolder(second.tax);
    expect(await parentOf(second.tax)).toBe(second.finance);
    expect(await folderOf('w1')).toBe(second.tax);
  });

  it('takes back a subfolder that is itself in the trash', async () => {
    const top = await add('Top');
    const finance = await add('Finance', top);
    const tax = await add('Tax', finance);
    await store.deleteFolder(finance, ANN);
    await store.deleteFolder(tax, ANN);
    await store.restoreFolder(finance);
    await store.restoreFolder(tax);
    expect(await parentOf(tax)).toBe(finance);
  });

  it('never makes a loop or a tree that is too deep', async () => {
    const top = await add('Top');
    const finance = await add('Finance', top);
    const tax = await add('Tax', finance);
    const vat = await add('Vat', tax);
    await store.deleteFolder(finance, ANN); // Tax to Top
    await store.deleteFolder(tax, ANN); // Vat to Top
    await store.restoreFolder(finance); // Tax, in the trash, belongs to Finance again
    await store.updateFolder(finance, { parentId: vat });
    await store.restoreFolder(tax); // would hold Vat, which is above it now
    expect(await parentOf(tax)).toBe(finance);
    expect(await parentOf(vat)).toBe(top);

    const middle = await add('Middle');
    let deepest = await add('D2', middle);
    await store.deleteFolder(middle, ANN);
    for (let depth = 2; depth <= 10; depth += 1) deepest = await add(`D${depth + 1}`, deepest);
    const before = await store.listFolders();
    await expect(store.restoreFolder(middle)).rejects.toMatchObject({ code: 'MAX_DEPTH_EXCEEDED' });
    expect(await store.listFolders()).toEqual(before);
    expect(await trash()).toEqual(['Middle']);
  });

  it('keeps a deleted folder for 30 days', async () => {
    const kept = await add('Kept');
    const lost = await add('Lost');
    await store.deleteFolder(kept, ANN);
    await store.deleteFolder(lost, ANN);

    now += 30 * DAY - 1;
    expect(await trash()).toHaveLength(2);
    await store.restoreFolder(kept);

    now += 1;
    expect(await trash()).toEqual([]);
    await expect(store.restoreFolder(lost)).rejects.toMatchObject({ code: 'FOLDER_NOT_FOUND' });
    await expect(store.restoreFolder(kept)).rejects.toMatchObject({ code: 'FOLDER_NOT_FOUND' });
  });

  describe('the place among its siblings', () => {
    const names = async (parentId: string | null = null) =>
      (await store.listFolders()).filter((f) => f.parentId === parentId).map((f) => f.name).join(' ');
    const ids: Record<string, string> = {};
    const addAll = async (parentId: string | null, ...all: string[]) => {
      for (const [sortOrder, name] of all.entries()) ids[name] = (await store.createFolder({ name, parentId, sortOrder })).id;
    };
    /** As the browser does it: the folders that it sees, in the new order. */
    const order = (moved: string, targetParentId: string | null, ...all: string[]) =>
      store.reorderFolders({ folderId: ids[moved]!, targetParentId, orderedSiblingIds: all.map((n) => ids[n]!) });

    it('stays when others are put in a new order meanwhile', async () => {
      await addAll(null, 'A', 'X', 'B', 'D', 'C');
      await store.deleteFolder(ids.X!, ANN);
      await order('C', null, 'A', 'B', 'C', 'D');
      await store.restoreFolder(ids.X!);
      expect(await names()).toBe('A X B C D');
    });

    it('stays when a sibling leaves, also the one before it', async () => {
      const top = await add('Top');
      const other = await add('Other');
      await addAll(top, 'Alpha', 'Yak', 'Zed', 'Beta', 'Xtra');
      await store.deleteFolder(ids.Zed!, ANN);
      await order('Xtra', other, 'Xtra');
      await order('Yak', other, 'Yak', 'Xtra');
      await store.restoreFolder(ids.Zed!);
      expect(await names(top)).toBe('Alpha Zed Beta');
      expect(await names(other)).toBe('Yak Xtra');
    });

    it('stays when its parent is in the trash too', async () => {
      // Made in the browser, so without numbers until the first drag
      for (const name of ['Alpha', 'Beta', 'Gamma', 'Finance']) ids[name] = await add(name);
      for (const name of ['M', 'N', 'O']) ids[name] = await add(name, ids.Finance!);
      await store.deleteFolder(ids.N!, ANN);
      await store.deleteFolder(ids.Finance!, ANN);
      expect(await names()).toBe('Alpha Beta Gamma M O');
      await order('Gamma', null, 'Gamma', 'Alpha', 'Beta', 'M', 'O');
      await order('Beta', null, 'Gamma', 'Alpha', 'M', 'Beta', 'O');
      await order('Beta', null, 'Gamma', 'Alpha', 'M', 'O', 'Beta');
      await store.restoreFolder(ids.Finance!);
      await store.restoreFolder(ids.N!);
      expect(await names(ids.Finance!)).toBe('M N O');
    });

    it('stays for two of the same parent, one deleted before it and one after it', async () => {
      await addAll(null, 'Alpha', 'Beta', 'Finance');
      await addAll(ids.Finance!, 'J', 'K', 'N', 'O');
      for (const name of ['K', 'Finance', 'N']) await store.deleteFolder(ids[name]!, ANN);
      await order('Beta', null, 'Beta', ...(await names()).split(' ').filter((n) => n !== 'Beta'));
      for (const name of ['Finance', 'N', 'K']) await store.restoreFolder(ids[name]!);
      expect(await names(ids.Finance!)).toBe('J K N O');
    });

    it('stays for names that the browser sorts in another way than the database', async () => {
      const all = ['กฎหมาย', 'หลัก', 'แผนก', 'อื่น', 'Ärzte', 'Zed'].sort((a, b) => a.localeCompare(b, 'en'));
      for (const name of all) ids[name] = await add(name);
      const shown = async () =>
        (await store.listFolders()).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'en')).map((f) => f.name);
      for (const name of all) {
        await store.deleteFolder(ids[name]!, ANN);
        const rest = all.filter((n) => n !== name);
        await order(rest[0]!, null, ...rest);
        await store.restoreFolder(ids[name]!);
        // The one that was dropped again no longer tells what was behind it
        if (name !== all[1]) expect(await shown()).toEqual(all);
        await order(all[0]!, null, ...all);
      }
    });

    it('stays for the first one, the last one and two in a row', async () => {
      await addAll(null, 'First', 'A', 'X', 'Y', 'B', 'Last');
      for (const name of ['Y', 'First', 'Last', 'X']) await store.deleteFolder(ids[name]!, ANN);
      await order('A', null, 'B', 'A');
      await order('A', null, 'A', 'B');
      for (const name of ['X', 'Last', 'First', 'Y']) await store.restoreFolder(ids[name]!);
      const now = await names();
      expect(now.startsWith('First ')).toBe(true);
      expect(now).toContain('X Y');
      expect(now.indexOf('A')).toBeLessThan(now.indexOf('B'));
      expect(now.indexOf('B')).toBeLessThan(now.indexOf('Last'));
    });
  });
});

describe('Migrations', () => {
  let dir: string;
  beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-fm-migrate-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('takes a version 1 database to the newest version without touching its rows, once', async () => {
    const dbPath = path.join(dir, 'folders.db');
    const tables = ['folders', 'workflow_assignments', 'pins', 'smart_groups'];
    const read = () => {
      const db = new DatabaseSync(dbPath);
      try {
        return {
          rows: tables.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()),
          versions: db.prepare('SELECT * FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>,
        };
      } finally {
        db.close();
      }
    };

    const old = new DatabaseSync(dbPath);
    old.exec(fs.readFileSync(new URL('../src/store/migrations/001_init.sql', import.meta.url), 'utf8'));
    old.exec(`
      INSERT INTO schema_migrations VALUES (1, '2026-01-01');
      INSERT INTO folders VALUES ('f1', 'Finance', NULL, 0, '2026-01-01', '2026-01-02'), ('f2', 'Tax', 'f1', 1, '2026-01-01', '2026-01-02');
      INSERT INTO workflow_assignments VALUES ('w1', 'f2', '2026-01-03');
      INSERT INTO pins VALUES ('p1', 'u1', 'folder', 'f1', 0, '2026-01-04');
      INSERT INTO smart_groups VALUES ('s1', 'Libs', NULL, '{"status":"any"}', 0, '2026-01-05', '2026-01-05');
    `);
    old.close();
    const before = read();

    for (let start = 0; start < 2; start += 1) {
      const store = new SqliteFolderStore(dbPath);
      await store.init();
      await store.close();
    }
    const after = read();
    expect(after.rows).toEqual(before.rows);
    expect(after.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(after.versions[0]).toEqual(before.versions[0]);

    const store = new SqliteFolderStore(dbPath);
    await store.init();
    await store.deleteFolder('f1', ANN);
    await store.restoreFolder('f1');
    await store.close();
    expect(read().rows[0]).toMatchObject([{ id: 'f1', parent_id: null }, { id: 'f2', parent_id: 'f1' }]);
  });
});

describe('Expired folders', () => {
  it('leave the database with their pins at the next delete', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-fm-expired-'));
    let now = Date.parse('2026-12-01T00:00:00.000Z');
    const store = new SqliteFolderStore(path.join(dir, 'folders.db'), () => now);
    try {
      await store.init();
      const lost = (await store.createFolder({ name: 'Lost', parentId: null })).id;
      const next = (await store.createFolder({ name: 'Next', parentId: null })).id;
      await store.createPin('u1', { targetType: 'folder', targetId: lost });
      await store.createPin('u1', { targetType: 'folder', targetId: next });
      await store.assignWorkflow('w1', lost);
      await store.deleteFolder(lost, ANN);
      now += 30 * DAY;
      await store.deleteFolder(next, ANN);

      const db = new DatabaseSync(path.join(dir, 'folders.db'));
      const ids = (sql: string) => db.prepare(sql).all().map((row) => (row as { id: string }).id);
      const left = [ids('SELECT id FROM deleted_folders'), ids('SELECT target_id AS id FROM pins'), ids('SELECT item_id AS id FROM deleted_folder_items')];
      db.close();
      expect(left).toEqual([[next], [next], []]);
    } finally {
      await store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Folder trash over HTTP', () => {
  const V1 = '/_folder-manager/api/v1';

  it('records the e-mail of the n8n account, lets another account restore, and answers 404 after that', async () => {
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      const id = new Headers(init?.headers).get('cookie')!.includes('ben') ? 'ben' : 'ann';
      return new Response(JSON.stringify({ data: { id, email: `${id}@example.local` } }), { status: 200 });
    }) as typeof fetch;
    const { app, store } = await createServer({ sqlitePath: ':memory:', authMode: 'n8n-cookie', n8nInternalUrl: 'http://n8n.local', fetchImpl });
    try {
      const as = (user: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
        app.inject({ method, url: `${V1}${url}`, headers: { cookie: `n8n-auth=${user}` }, payload });
      const { id } = (await as('ann', 'POST', '/folders', { name: 'Finance' })).json();
      expect((await as('ann', 'DELETE', `/folders/${id}`)).statusCode).toBe(200);

      const boot = (await as('ben', 'GET', '/bootstrap')).json();
      expect(boot.folders).toEqual([]);
      expect(boot.deletedFolders).toMatchObject([{ id, name: 'Finance', deletedBy: 'ann@example.local' }]);

      const restored = await as('ben', 'POST', `/folders/${id}/restore`);
      expect(restored.statusCode).toBe(200);
      expect(restored.json()).toMatchObject({ id, name: 'Finance' });
      expect((await as('ben', 'POST', `/folders/${id}/restore`)).statusCode).toBe(404);
      expect((await app.inject({ method: 'POST', url: `${V1}/folders/${id}/restore` })).statusCode).toBe(401);
    } finally {
      await app.close();
      await store.close();
    }
  }, 20_000); // the first request of a run is slow on a busy computer

  it('falls back to the user id when the account has no e-mail', async () => {
    const { app, store } = await createServer({ sqlitePath: ':memory:', authMode: 'trusted-proxy' });
    try {
      const headers = { 'remote-user': 'ann' };
      const { id } = (await app.inject({ method: 'POST', url: `${V1}/folders`, headers, payload: { name: 'A' } })).json();
      await app.inject({ method: 'DELETE', url: `${V1}/folders/${id}`, headers });
      expect((await store.listDeletedFolders())[0]?.deletedBy).toBe('ann');
    } finally {
      await app.close();
      await store.close();
    }
  });
});
