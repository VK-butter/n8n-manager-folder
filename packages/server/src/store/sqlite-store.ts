import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import {
  MAX_FOLDER_DEPTH,
  TRASH_DAYS,
  smartGroupRuleSchema,
  type BulkAssignInput,
  type CreateFolderInput,
  type CreatePinInput,
  type CreateSmartGroupInput,
  type DeletedFolder,
  type DeleteFolderResult,
  type ManagedFolder,
  type PinnedItem,
  type ReorderFoldersInput,
  type SmartGroup,
  type UpdateFolderInput,
  type UpdateSmartGroupInput,
  type WorkflowAssignment,
} from '@n8n-fm/shared';
import { StoreError, type FolderStore } from './folder-store.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

interface FolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface DeletedFolderRow {
  seq: number;
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  created_at: string;
  deleted_at: string;
  deleted_by: string;
}

interface AssignmentRow {
  workflow_id: string;
  folder_id: string;
  assigned_at: string;
}

interface PinRow {
  id: string;
  user_id: string;
  target_type: 'folder' | 'workflow';
  target_id: string;
  sort_order: number;
  created_at: string;
}

interface SmartGroupRow {
  id: string;
  name: string;
  icon: string | null;
  rule_json: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

const TRASH_MS = TRASH_DAYS * 24 * 60 * 60 * 1000;

// The pins on a folder in the trash stay in the table, so that a restore brings them back
const PINS_OF_USER = `
  SELECT * FROM pins
  WHERE user_id = ? AND (target_type = 'workflow' OR target_id IN (SELECT id FROM folders))
  ORDER BY sort_order ASC, created_at ASC`;

function mapFolder(row: FolderRow): ManagedFolder {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAssignment(row: AssignmentRow): WorkflowAssignment {
  return {
    workflowId: row.workflow_id,
    folderId: row.folder_id,
    assignedAt: row.assigned_at,
  };
}

function mapPin(row: PinRow): PinnedItem {
  return {
    id: row.id,
    userId: row.user_id,
    targetType: row.target_type,
    targetId: row.target_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

function mapSmartGroup(row: SmartGroupRow): SmartGroup {
  const parsed = smartGroupRuleSchema.parse(JSON.parse(row.rule_json));
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    rule: parsed,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface OrderRow {
  id: string;
  name: string;
  sort_order: number;
}

/**
 * As the browser sorts siblings, with the same fixed language, because Thai and English browsers sort differently.
 * SQLite's NOCASE puts Thai names with a leading vowel, and letters like Ä, elsewhere.
 */
const asShown = (a: OrderRow, b: OrderRow) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'en');

export class SqliteFolderStore implements FolderStore {
  private db: DatabaseSyncType | null = null;

  constructor(
    private readonly dbPath: string,
    private readonly now: () => number = Date.now
  ) {}

  async init(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

    this.migrate(path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations'));
  }

  /** Runs every `NNN_name.sql` that this database has not had, in order: all of them, or none when one fails. */
  private migrate(dir: string): void {
    this.inTx((db) => {
      db.exec(
        'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)'
      );
      const isApplied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?');
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
        const version = Number.parseInt(file, 10);
        if (isApplied.get(version)) continue;
        db.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
        db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
          version,
          new Date().toISOString()
        );
      }
    });
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  private getDb(): DatabaseSyncType {
    if (!this.db) {
      throw new StoreError('STORE_NOT_INITIALIZED', 'SqliteFolderStore is not initialized');
    }
    return this.db;
  }

  private inTx<T>(fn: (db: DatabaseSyncType) => T): T {
    const db = this.getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(db);
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  private getDepthOfParent(db: DatabaseSyncType, parentId: string | null): number {
    let depth = 0;
    let cursor = parentId;
    const seen = new Set<string>();
    while (cursor !== null) {
      if (seen.has(cursor)) {
        throw new StoreError('CYCLE_DETECTED', 'Folder hierarchy contains a cycle');
      }
      seen.add(cursor);
      const row = db
        .prepare('SELECT id, parent_id FROM folders WHERE id = ?')
        .get(cursor) as { id: string; parent_id: string | null } | undefined;
      if (!row) {
        throw new StoreError('PARENT_NOT_FOUND', `Parent folder ${cursor} not found`);
      }
      depth += 1;
      cursor = row.parent_id;
    }
    return depth;
  }

  private getMaxSubtreeDepthFromRows(
    rows: Array<{ id: string; parent_id: string | null }>,
    rootId: string
  ): number {
    const childrenMap = new Map<string, string[]>();
    for (const r of rows) {
      if (r.parent_id) {
        const list = childrenMap.get(r.parent_id) ?? [];
        list.push(r.id);
        childrenMap.set(r.parent_id, list);
      }
    }
    const dfs = (id: string, depth: number): number => {
      const kids = childrenMap.get(id) ?? [];
      if (kids.length === 0) return depth;
      let max = depth;
      for (const kid of kids) {
        max = Math.max(max, dfs(kid, depth + 1));
      }
      return max;
    };
    return dfs(rootId, 1);
  }

  async listFolders(): Promise<ManagedFolder[]> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT * FROM folders ORDER BY sort_order ASC, name COLLATE NOCASE ASC')
      .all() as unknown as FolderRow[];
    return rows.map(mapFolder);
  }

  async createFolder(input: CreateFolderInput): Promise<ManagedFolder> {
    return this.inTx((db) => {
      const parentDepth = this.getDepthOfParent(db, input.parentId ?? null);
      if (parentDepth + 1 > MAX_FOLDER_DEPTH) {
        throw new StoreError(
          'MAX_DEPTH_EXCEEDED',
          `Maximum folder depth of ${MAX_FOLDER_DEPTH} exceeded`
        );
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        'INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, input.name, input.parentId ?? null, input.sortOrder ?? 0, now, now);

      const row = db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as unknown as FolderRow;
      return mapFolder(row);
    });
  }

  private validateReparentTarget(
    db: DatabaseSyncType,
    folderId: string,
    nextParentId: string | null
  ): void {
    if (nextParentId === folderId) {
      throw new StoreError('CYCLE_DETECTED', 'A folder cannot be its own parent');
    }

    const allRows = db.prepare('SELECT id, parent_id FROM folders').all() as Array<{
      id: string;
      parent_id: string | null;
    }>;
    const parentById = new Map(allRows.map((r) => [r.id, r.parent_id]));
    let cursor: string | null = nextParentId;
    let parentDepth = 0;
    const seen = new Set<string>();
    while (cursor !== null) {
      if (cursor === folderId) {
        throw new StoreError(
          'CYCLE_DETECTED',
          'Cannot move a folder inside one of its descendants'
        );
      }
      if (seen.has(cursor)) {
        throw new StoreError('CYCLE_DETECTED', 'Folder hierarchy contains a cycle');
      }
      if (!parentById.has(cursor)) {
        throw new StoreError('PARENT_NOT_FOUND', `Parent folder ${cursor} not found`);
      }
      seen.add(cursor);
      parentDepth += 1;
      cursor = parentById.get(cursor) ?? null;
    }

    const subtreeHeight = this.getMaxSubtreeDepthFromRows(allRows, folderId);
    if (parentDepth + subtreeHeight > MAX_FOLDER_DEPTH) {
      throw new StoreError(
        'MAX_DEPTH_EXCEEDED',
        `Moving folder would exceed max depth of ${MAX_FOLDER_DEPTH}`
      );
    }
  }

  private getChildrenForOrder(db: DatabaseSyncType, parentId: string | null): OrderRow[] {
    const rows = db.prepare('SELECT id, name, sort_order FROM folders WHERE parent_id IS ?').all(parentId);
    return (rows as unknown as OrderRow[]).sort(asShown);
  }

  async updateFolder(id: string, input: UpdateFolderInput): Promise<ManagedFolder> {
    return this.inTx((db) => {
      const existing = db
        .prepare('SELECT * FROM folders WHERE id = ?')
        .get(id) as unknown as FolderRow | undefined;
      if (!existing) {
        throw new StoreError('FOLDER_NOT_FOUND', `Folder ${id} not found`);
      }

      const nextParentId = input.parentId !== undefined ? input.parentId : existing.parent_id;
      this.validateReparentTarget(db, id, nextParentId);
      if (nextParentId !== existing.parent_id) this.forgetPlaceInTrash(db, 'folder', id);

      const now = new Date().toISOString();
      db.prepare(
        'UPDATE folders SET name = ?, parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?'
      ).run(
        input.name ?? existing.name,
        nextParentId,
        input.sortOrder ?? existing.sort_order,
        now,
        id
      );

      const updated = db
        .prepare('SELECT * FROM folders WHERE id = ?')
        .get(id) as unknown as FolderRow;
      return mapFolder(updated);
    });
  }

  async reorderFolders(input: ReorderFoldersInput): Promise<ManagedFolder[]> {
    return this.inTx((db) => {
      const existing = db
        .prepare('SELECT * FROM folders WHERE id = ?')
        .get(input.folderId) as unknown as FolderRow | undefined;
      if (!existing) {
        throw new StoreError('FOLDER_NOT_FOUND', `Folder ${input.folderId} not found`);
      }

      this.validateReparentTarget(db, input.folderId, input.targetParentId);

      const now = new Date().toISOString();
      const oldParentId = existing.parent_id;
      const parentChanged = oldParentId !== input.targetParentId;
      if (parentChanged) {
        this.forgetPlaceInTrash(db, 'folder', input.folderId);
        db.prepare('UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?').run(
          input.targetParentId,
          now,
          input.folderId
        );
      }

      const targetChildren = this.getChildrenForOrder(db, input.targetParentId);
      const childIds = new Set(targetChildren.map((c) => c.id));
      const seen = new Set<string>();
      const finalOrder: string[] = [];

      for (const id of input.orderedSiblingIds) {
        if (childIds.has(id) && !seen.has(id)) {
          seen.add(id);
          finalOrder.push(id);
        }
      }
      for (const child of targetChildren) {
        if (!seen.has(child.id)) {
          seen.add(child.id);
          finalOrder.push(child.id);
        }
      }

      this.numberChildren(db, input.targetParentId, finalOrder, input.folderId, now);
      if (parentChanged) {
        const oldChildren = this.getChildrenForOrder(db, oldParentId).map((child) => child.id);
        this.numberChildren(db, oldParentId, oldChildren, input.folderId, now);
      }

      const rows = db
        .prepare('SELECT * FROM folders ORDER BY sort_order ASC, name COLLATE NOCASE ASC')
        .all() as unknown as FolderRow[];
      return rows.map(mapFolder);
    });
  }

  /**
   * Gives the children of a parent their numbers in this order. A folder in the trash keeps its place behind the
   * sibling that it followed, other than the one that is moved, so that a restore brings it back there. That includes
   * a folder whose parent is in the trash too: its siblings have moved up to this level.
   */
  private numberChildren(
    db: DatabaseSyncType,
    parentId: string | null,
    liveOrder: string[],
    movedId: string,
    now: string
  ): void {
    const live = this.getChildrenForOrder(db, parentId).filter((child) => child.id !== movedId);
    const inTrash = db
      .prepare(
        `WITH RECURSIVE below(id) AS (
           SELECT id FROM deleted_folders WHERE parent_id IS ?
           UNION SELECT d.id FROM deleted_folders d JOIN below ON d.parent_id = below.id
         )
         SELECT id, name, sort_order, parent_id FROM deleted_folders WHERE id IN (SELECT id FROM below)`
      )
      .all(parentId) as unknown as Array<OrderRow & { parent_id: string | null }>;
    const movedUp = new Set(
      db
        .prepare("SELECT folder_id || '/' || item_id AS place FROM deleted_folder_items WHERE item_type = 'folder'")
        .all()
        .map((row) => (row as { place: string }).place)
    );
    const parentInTrash = new Map(inTrash.map((folder) => [folder.id, folder.parent_id]));
    const areSiblings = (id: string, parent: string | null) =>
      parentInTrash.get(id) === parent || (parent === parentId ? !parentInTrash.has(id) : movedUp.has(`${parent}/${id}`));

    const before = [...live, ...inTrash].sort(asShown).map((folder) => folder.id);
    const order = [...liveOrder];
    before.forEach((id, at) => {
      const parent = parentInTrash.get(id);
      if (parent === undefined) return;
      const followed = before.slice(0, at).reverse().find((other) => areSiblings(other, parent));
      let place = followed === undefined ? 0 : order.indexOf(followed) + 1;
      while (place < order.length && parentInTrash.has(order[place]!)) place += 1; // those were before this one too
      order.splice(place, 0, id);
    });

    const setLive = db.prepare('UPDATE folders SET sort_order = ?, updated_at = ? WHERE id = ? AND sort_order <> ?');
    const setInTrash = db.prepare('UPDATE deleted_folders SET sort_order = ? WHERE id = ?');
    order.forEach((id, idx) => {
      setLive.run(idx, now, id, idx);
      setInTrash.run(idx, id);
    });
  }

  private trashCutoff(): string {
    return new Date(this.now() - TRASH_MS).toISOString();
  }

  private emptyExpiredTrash(db: DatabaseSyncType): void {
    const cutoff = this.trashCutoff();
    db.prepare(
      "DELETE FROM pins WHERE target_type = 'folder' AND target_id IN (SELECT id FROM deleted_folders WHERE deleted_at <= ?)"
    ).run(cutoff);
    db.prepare('DELETE FROM deleted_folders WHERE deleted_at <= ?').run(cutoff);
  }

  /** Somebody moved the item, so no restore may move it again. */
  private forgetPlaceInTrash(db: DatabaseSyncType, type: 'folder' | 'workflow', itemId: string): void {
    db.prepare('DELETE FROM deleted_folder_items WHERE item_type = ? AND item_id = ?').run(type, itemId);
  }

  async listDeletedFolders(): Promise<DeletedFolder[]> {
    const rows = this.getDb()
      .prepare('SELECT * FROM deleted_folders WHERE deleted_at > ? ORDER BY seq DESC')
      .all(this.trashCutoff()) as unknown as DeletedFolderRow[];
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      parentId: row.parent_id,
      deletedAt: row.deleted_at,
      expiresAt: new Date(Date.parse(row.deleted_at) + TRASH_MS).toISOString(),
      deletedBy: row.deleted_by,
    }));
  }

  async restoreFolder(id: string): Promise<ManagedFolder> {
    return this.inTx((db) => {
      this.emptyExpiredTrash(db);
      const deleted = db
        .prepare('SELECT * FROM deleted_folders WHERE id = ?')
        .get(id) as unknown as DeletedFolderRow | undefined;
      if (!deleted) {
        throw new StoreError('FOLDER_NOT_FOUND', 'This folder is not in the Trash any more');
      }

      const hasParent = db.prepare('SELECT 1 FROM folders WHERE id = ?').get(deleted.parent_id);
      const parentId = hasParent ? deleted.parent_id : null;
      const now = new Date(this.now()).toISOString();
      db.prepare(
        'INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, deleted.name, parentId, deleted.sort_order, deleted.created_at, now);

      const items = 'SELECT item_id FROM deleted_folder_items WHERE folder_id = ? AND item_type = ?';
      // A former subfolder can lie above this one by now, and then it stays there
      db.prepare(
        `WITH RECURSIVE above(id) AS (
           SELECT ? UNION SELECT f.parent_id FROM folders f JOIN above ON f.id = above.id WHERE f.parent_id IS NOT NULL
         )
         UPDATE folders SET parent_id = ?, updated_at = ?
         WHERE id IN (${items}) AND id NOT IN (SELECT id FROM above)`
      ).run(id, id, now, id, 'folder');
      db.prepare(`UPDATE deleted_folders SET parent_id = ? WHERE id IN (${items})`).run(id, id, 'folder');
      this.validateReparentTarget(db, id, parentId);

      db.prepare(
        `INSERT INTO workflow_assignments (workflow_id, folder_id, assigned_at)
         SELECT item_id, ?, ? FROM deleted_folder_items WHERE folder_id = ? AND item_type = 'workflow'
         ON CONFLICT(workflow_id) DO UPDATE SET
           folder_id = excluded.folder_id,
           assigned_at = excluded.assigned_at`
      ).run(id, now, id);

      // An item moves up with every delete. Folders deleted before this one held it further down and may still take
      // it back; those deleted after this one held it higher up and may not.
      db.prepare(
        `DELETE FROM deleted_folder_items
         WHERE folder_id IN (SELECT id FROM deleted_folders WHERE seq > ?)
           AND (item_type, item_id) IN (SELECT item_type, item_id FROM deleted_folder_items WHERE folder_id = ?)`
      ).run(deleted.seq, id);
      db.prepare('DELETE FROM deleted_folders WHERE id = ?').run(id);

      return mapFolder(db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as unknown as FolderRow);
    });
  }

  async deleteFolder(id: string, deletedBy: string): Promise<DeleteFolderResult> {
    return this.inTx((db) => {
      this.emptyExpiredTrash(db);
      const existing = db
        .prepare('SELECT * FROM folders WHERE id = ?')
        .get(id) as unknown as FolderRow | undefined;
      if (!existing) {
        throw new StoreError('FOLDER_NOT_FOUND', `Folder ${id} not found`);
      }

      db.prepare(
        `INSERT INTO deleted_folders (id, name, parent_id, sort_order, created_at, deleted_at, deleted_by)
         SELECT id, name, parent_id, sort_order, created_at, ?, ? FROM folders WHERE id = ?`
      ).run(new Date(this.now()).toISOString(), deletedBy, id);
      db.prepare(
        `INSERT INTO deleted_folder_items (folder_id, item_type, item_id)
         SELECT parent_id, 'folder', id FROM folders WHERE parent_id = ?
         UNION ALL SELECT folder_id, 'workflow', workflow_id FROM workflow_assignments WHERE folder_id = ?`
      ).run(id, id);

      const childUpdate = db
        .prepare('UPDATE folders SET parent_id = ?, updated_at = ? WHERE parent_id = ?')
        .run(existing.parent_id, new Date().toISOString(), id);

      let promotedAssignmentCount = 0;
      if (existing.parent_id !== null) {
        const assignUpdate = db
          .prepare('UPDATE workflow_assignments SET folder_id = ? WHERE folder_id = ?')
          .run(existing.parent_id, id);
        promotedAssignmentCount = Number(assignUpdate.changes);
      } else {
        const assignDelete = db
          .prepare('DELETE FROM workflow_assignments WHERE folder_id = ?')
          .run(id);
        promotedAssignmentCount = Number(assignDelete.changes);
      }

      db.prepare('DELETE FROM folders WHERE id = ?').run(id);

      return {
        deletedId: id,
        promotedFolderCount: Number(childUpdate.changes),
        promotedAssignmentCount,
      };
    });
  }

  async listAssignments(): Promise<WorkflowAssignment[]> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT * FROM workflow_assignments ORDER BY assigned_at DESC')
      .all() as unknown as AssignmentRow[];
    return rows.map(mapAssignment);
  }

  async assignWorkflow(
    workflowId: string,
    folderId: string | null
  ): Promise<WorkflowAssignment | null> {
    return this.inTx((db) => {
      this.forgetPlaceInTrash(db, 'workflow', workflowId);
      if (folderId === null) {
        db.prepare('DELETE FROM workflow_assignments WHERE workflow_id = ?').run(workflowId);
        return null;
      }

      const folder = db.prepare('SELECT id FROM folders WHERE id = ?').get(folderId);
      if (!folder) {
        throw new StoreError('FOLDER_NOT_FOUND', `Folder ${folderId} not found`);
      }

      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO workflow_assignments (workflow_id, folder_id, assigned_at)
         VALUES (?, ?, ?)
         ON CONFLICT(workflow_id) DO UPDATE SET
           folder_id = excluded.folder_id,
           assigned_at = excluded.assigned_at`
      ).run(workflowId, folderId, now);

      const row = db
        .prepare('SELECT * FROM workflow_assignments WHERE workflow_id = ?')
        .get(workflowId) as unknown as AssignmentRow;
      return mapAssignment(row);
    });
  }

  async bulkAssignWorkflows(input: BulkAssignInput): Promise<WorkflowAssignment[]> {
    return this.inTx((db) => {
      if (input.folderId !== null) {
        const folder = db.prepare('SELECT id FROM folders WHERE id = ?').get(input.folderId);
        if (!folder) {
          throw new StoreError('FOLDER_NOT_FOUND', `Folder ${input.folderId} not found`);
        }
      }

      for (const wfId of input.workflowIds) this.forgetPlaceInTrash(db, 'workflow', wfId);

      const now = new Date().toISOString();
      const results: WorkflowAssignment[] = [];
      if (input.folderId === null) {
        const delStmt = db.prepare('DELETE FROM workflow_assignments WHERE workflow_id = ?');
        for (const wfId of input.workflowIds) {
          delStmt.run(wfId);
        }
        return [];
      }

      const upsertStmt = db.prepare(
        `INSERT INTO workflow_assignments (workflow_id, folder_id, assigned_at)
         VALUES (?, ?, ?)
         ON CONFLICT(workflow_id) DO UPDATE SET
           folder_id = excluded.folder_id,
           assigned_at = excluded.assigned_at`
      );
      for (const wfId of input.workflowIds) {
        upsertStmt.run(wfId, input.folderId, now);
        results.push({ workflowId: wfId, folderId: input.folderId, assignedAt: now });
      }
      return results;
    });
  }

  async removeMissingWorkflows(workflowIds: string[]): Promise<string[]> {
    if (workflowIds.length === 0) return [];
    return this.inTx((db) => {
      const removed: string[] = [];
      const checkAssign = db.prepare('SELECT workflow_id FROM workflow_assignments WHERE workflow_id = ?');
      const delAssign = db.prepare('DELETE FROM workflow_assignments WHERE workflow_id = ?');
      const checkPin = db.prepare(
        "SELECT id FROM pins WHERE target_type = 'workflow' AND target_id = ?"
      );
      const delPin = db.prepare(
        "DELETE FROM pins WHERE target_type = 'workflow' AND target_id = ?"
      );

      for (const wfId of workflowIds) {
        this.forgetPlaceInTrash(db, 'workflow', wfId);
        const hadAssign = Boolean(checkAssign.get(wfId));
        const hadPin = Boolean(checkPin.get(wfId));
        if (hadAssign) delAssign.run(wfId);
        if (hadPin) delPin.run(wfId);
        if (hadAssign || hadPin) removed.push(wfId);
      }
      return removed;
    });
  }

  async listPins(userId: string): Promise<PinnedItem[]> {
    const db = this.getDb();
    const rows = db.prepare(PINS_OF_USER).all(userId) as unknown as PinRow[];
    return rows.map(mapPin);
  }

  async createPin(userId: string, input: CreatePinInput): Promise<PinnedItem> {
    return this.inTx((db) => {
      if (input.targetType === 'folder') {
        const folder = db.prepare('SELECT id FROM folders WHERE id = ?').get(input.targetId);
        if (!folder) {
          throw new StoreError('FOLDER_NOT_FOUND', `Folder ${input.targetId} not found`);
        }
      }

      const existing = db
        .prepare('SELECT * FROM pins WHERE user_id = ? AND target_type = ? AND target_id = ?')
        .get(userId, input.targetType, input.targetId) as unknown as PinRow | undefined;
      if (existing) {
        return mapPin(existing);
      }

      const maxRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM pins WHERE user_id = ?')
        .get(userId) as { max_order: number };
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        'INSERT INTO pins (id, user_id, target_type, target_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, userId, input.targetType, input.targetId, maxRow.max_order + 1, now);

      const created = db.prepare('SELECT * FROM pins WHERE id = ?').get(id) as unknown as PinRow;
      return mapPin(created);
    });
  }

  async deletePin(userId: string, pinId: string): Promise<boolean> {
    const db = this.getDb();
    const res = db.prepare('DELETE FROM pins WHERE id = ? AND user_id = ?').run(pinId, userId);
    return Number(res.changes) > 0;
  }

  async reorderPins(userId: string, orderedIds: string[]): Promise<PinnedItem[]> {
    return this.inTx((db) => {
      const stmt = db.prepare('UPDATE pins SET sort_order = ? WHERE id = ? AND user_id = ?');
      orderedIds.forEach((pinId, idx) => {
        stmt.run(idx, pinId, userId);
      });
      const rows = db.prepare(PINS_OF_USER).all(userId) as unknown as PinRow[];
      return rows.map(mapPin);
    });
  }

  async listSmartGroups(): Promise<SmartGroup[]> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT * FROM smart_groups ORDER BY sort_order ASC, name COLLATE NOCASE ASC')
      .all() as unknown as SmartGroupRow[];
    return rows.map(mapSmartGroup);
  }

  async createSmartGroup(input: CreateSmartGroupInput): Promise<SmartGroup> {
    return this.inTx((db) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        'INSERT INTO smart_groups (id, name, icon, rule_json, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        id,
        input.name,
        input.icon ?? null,
        JSON.stringify(input.rule),
        input.sortOrder ?? 0,
        now,
        now
      );
      const row = db
        .prepare('SELECT * FROM smart_groups WHERE id = ?')
        .get(id) as unknown as SmartGroupRow;
      return mapSmartGroup(row);
    });
  }

  async updateSmartGroup(id: string, input: UpdateSmartGroupInput): Promise<SmartGroup> {
    return this.inTx((db) => {
      const existing = db
        .prepare('SELECT * FROM smart_groups WHERE id = ?')
        .get(id) as unknown as SmartGroupRow | undefined;
      if (!existing) {
        throw new StoreError('SMART_GROUP_NOT_FOUND', `Smart Group ${id} not found`);
      }

      const now = new Date().toISOString();
      const nextRuleJson = input.rule ? JSON.stringify(input.rule) : existing.rule_json;
      db.prepare(
        'UPDATE smart_groups SET name = ?, icon = ?, rule_json = ?, sort_order = ?, updated_at = ? WHERE id = ?'
      ).run(
        input.name ?? existing.name,
        input.icon !== undefined ? input.icon : existing.icon,
        nextRuleJson,
        input.sortOrder ?? existing.sort_order,
        now,
        id
      );

      const updated = db
        .prepare('SELECT * FROM smart_groups WHERE id = ?')
        .get(id) as unknown as SmartGroupRow;
      return mapSmartGroup(updated);
    });
  }

  async deleteSmartGroup(id: string): Promise<boolean> {
    const db = this.getDb();
    const res = db.prepare('DELETE FROM smart_groups WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }
}
