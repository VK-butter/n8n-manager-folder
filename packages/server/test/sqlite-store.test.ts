import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoreError } from '../src/store/folder-store.js';
import { PostgresFolderStore } from '../src/store/postgres-store.js';
import { SqliteFolderStore } from '../src/store/sqlite-store.js';

describe('SqliteFolderStore', () => {
  let store: SqliteFolderStore;

  beforeEach(async () => {
    store = new SqliteFolderStore(':memory:');
    await store.init();
  });

  afterEach(async () => {
    await store.close();
  });

  it('enforces strict 1-to-1 workflow-to-folder assignment', async () => {
    const f1 = await store.createFolder({ name: 'ETL', parentId: null, sortOrder: 0 });
    const f2 = await store.createFolder({ name: 'Alerts', parentId: null, sortOrder: 1 });

    await store.assignWorkflow('wf-1', f1.id);
    await store.assignWorkflow('wf-1', f2.id);

    const assignments = await store.listAssignments();
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({ workflowId: 'wf-1', folderId: f2.id });

    await store.assignWorkflow('wf-1', null);
    expect(await store.listAssignments()).toHaveLength(0);
  });

  it('rejects cycles and exceeding max folder depth', async () => {
    const root = await store.createFolder({ name: 'Root', parentId: null, sortOrder: 0 });
    const child = await store.createFolder({ name: 'Child', parentId: root.id, sortOrder: 0 });

    await expect(store.updateFolder(root.id, { parentId: child.id })).rejects.toThrowError(
      StoreError
    );

    let parentId = child.id;
    for (let depth = 3; depth <= 10; depth += 1) {
      const next = await store.createFolder({ name: `L${depth}`, parentId, sortOrder: 0 });
      parentId = next.id;
    }

    await expect(
      store.createFolder({ name: 'L11', parentId, sortOrder: 0 })
    ).rejects.toMatchObject({ code: 'MAX_DEPTH_EXCEEDED' });

    // Moving a subtree whose combined depth exceeds 10 is also rejected
    const branchA = await store.createFolder({ name: 'BranchA', parentId: null, sortOrder: 0 });
    await store.createFolder({ name: 'BranchALeaf', parentId: branchA.id, sortOrder: 0 });
    await expect(
      store.updateFolder(branchA.id, { parentId })
    ).rejects.toMatchObject({ code: 'MAX_DEPTH_EXCEEDED' });

    await expect(store.deleteFolder('missing-folder')).rejects.toMatchObject({
      code: 'FOLDER_NOT_FOUND',
    });
  });

  it('exposes HTTP-free domain error codes from PostgresFolderStore stub', async () => {
    const emptyCfg = new PostgresFolderStore('');
    await expect(emptyCfg.init()).rejects.toMatchObject({ code: 'INVALID_CONFIG' });

    const pgStub = new PostgresFolderStore('postgres://localhost/db');
    await expect(pgStub.init()).rejects.toMatchObject({ code: 'POSTGRES_NOT_IMPLEMENTED' });
    await expect(pgStub.listFolders()).rejects.toMatchObject({ code: 'POSTGRES_NOT_IMPLEMENTED' });
  });

  it('promotes child folders and workflows upward on delete and cleans folder pins', async () => {
    const parent = await store.createFolder({ name: 'Engineering', parentId: null, sortOrder: 0 });
    const middle = await store.createFolder({ name: 'ETL', parentId: parent.id, sortOrder: 0 });
    const leaf = await store.createFolder({ name: 'Billing', parentId: middle.id, sortOrder: 0 });

    await store.assignWorkflow('wf-mid', middle.id);
    await store.createPin('user-1', { targetType: 'folder', targetId: middle.id });

    const res = await store.deleteFolder(middle.id);
    expect(res).toEqual({
      deletedId: middle.id,
      promotedFolderCount: 1,
      promotedAssignmentCount: 1,
    });

    const folders = await store.listFolders();
    expect(folders.find((f) => f.id === leaf.id)?.parentId).toBe(parent.id);
    expect(await store.listAssignments()).toEqual([
      expect.objectContaining({ workflowId: 'wf-mid', folderId: parent.id }),
    ]);
    expect(await store.listPins('user-1')).toHaveLength(0);

    // Deleting a root folder unassigns its workflows cleanly
    const rootDelete = await store.deleteFolder(parent.id);
    expect(rootDelete.promotedAssignmentCount).toBe(1);
    expect(await store.listAssignments()).toHaveLength(0);
  });

  it('isolates pins per user and preserves bulk assign & smart group CRUD', async () => {
    const folder = await store.createFolder({ name: 'Core', parentId: null, sortOrder: 0 });
    await store.bulkAssignWorkflows({ workflowIds: ['w1', 'w2'], folderId: folder.id });
    expect(await store.listAssignments()).toHaveLength(2);

    const p1 = await store.createPin('u1', { targetType: 'workflow', targetId: 'w1' });
    const p2 = await store.createPin('u1', { targetType: 'folder', targetId: folder.id });
    await store.createPin('u2', { targetType: 'workflow', targetId: 'w2' });

    expect((await store.listPins('u1')).map((p) => p.id)).toEqual([p1.id, p2.id]);
    const reordered = await store.reorderPins('u1', [p2.id, p1.id]);
    expect(reordered.map((p) => p.id)).toEqual([p2.id, p1.id]);
    expect(await store.listPins('u2')).toHaveLength(1);

    const sg = await store.createSmartGroup({
      name: 'Library Utils',
      icon: 'box',
      rule: { status: 'any', namePrefix: 'lib__' },
      sortOrder: 0,
    });
    expect(await store.listSmartGroups()).toHaveLength(1);
    const updatedSg = await store.updateSmartGroup(sg.id, { name: 'Shared Libs' });
    expect(updatedSg.name).toBe('Shared Libs');
    expect(await store.deleteSmartGroup(sg.id)).toBe(true);
  });

  it('waits out transient SQLite write locks instead of failing immediately with SQLITE_BUSY', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-fm-sqlite-busy-'));
    const dbPath = path.join(tmpDir, 'folders.db');
    const fileStore = new SqliteFolderStore(dbPath);
    await fileStore.init();

    let child: ReturnType<typeof spawn> | null = null;
    try {
      const childScript = `
        import { DatabaseSync } from 'node:sqlite';
        const db = new DatabaseSync(${JSON.stringify(dbPath)});
        db.exec('BEGIN IMMEDIATE');
        process.stdout.write('LOCKED\\n');
        setTimeout(() => {
          db.exec('COMMIT');
          db.close();
          process.exit(0);
        }, 250);
      `;
      child = spawn(process.execPath, ['--input-type=module', '-e', childScript], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const proc = child;

      await new Promise<void>((resolve, reject) => {
        let out = '';
        proc.stdout?.on('data', (chunk) => {
          out += String(chunk);
          if (out.includes('LOCKED')) resolve();
        });
        proc.on('error', reject);
        proc.on('exit', (code) => {
          if (!out.includes('LOCKED')) reject(new Error(`Lock holder exited early (${code})`));
        });
      });

      const created = await fileStore.createFolder({
        name: 'AfterLock',
        parentId: null,
        sortOrder: 0,
      });
      expect(created.name).toBe('AfterLock');
    } finally {
      if (child && child.exitCode === null) {
        await new Promise<void>((resolve) => child!.once('exit', () => resolve()));
      }
      await fileStore.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
