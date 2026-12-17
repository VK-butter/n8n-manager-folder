import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import {
  MAX_FOLDER_DEPTH,
  smartGroupRuleSchema,
  type BulkAssignInput,
  type CreateFolderInput,
  type CreatePinInput,
  type CreateSmartGroupInput,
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

export class SqliteFolderStore implements FolderStore {
  private db: DatabaseSyncType | null = null;

  constructor(private readonly dbPath: string) {}

  async init(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationPath = path.join(currentDir, 'migrations', '001_init.sql');
    const sql = fs.readFileSync(migrationPath, 'utf8');
    this.db.exec(sql);

    const existing = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 1')
      .get() as { version: number } | undefined;
    if (!existing) {
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
        .run(1, new Date().toISOString());
    }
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

    if (nextParentId === null) return;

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

  private getChildrenForOrder(
    db: DatabaseSyncType,
    parentId: string | null
  ): Array<{ id: string; sort_order: number }> {
    return (
      parentId === null
        ? db
            .prepare(
              'SELECT id, sort_order FROM folders WHERE parent_id IS NULL ORDER BY sort_order ASC, name COLLATE NOCASE ASC'
            )
            .all()
        : db
            .prepare(
              'SELECT id, sort_order FROM folders WHERE parent_id = ? ORDER BY sort_order ASC, name COLLATE NOCASE ASC'
            )
            .all(parentId)
    ) as Array<{ id: string; sort_order: number }>;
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
        db.prepare('UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?').run(
          input.targetParentId,
          now,
          input.folderId
        );
      }

      const targetChildren = this.getChildrenForOrder(db, input.targetParentId);
      const sortById = new Map(targetChildren.map((c) => [c.id, c.sort_order]));
      const seen = new Set<string>();
      const finalOrder: string[] = [];

      for (const id of input.orderedSiblingIds) {
        if (sortById.has(id) && !seen.has(id)) {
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

      const updateOrderStmt = db.prepare(
        'UPDATE folders SET sort_order = ?, updated_at = ? WHERE id = ?'
      );
      finalOrder.forEach((id, idx) => {
        if (sortById.get(id) !== idx) {
          updateOrderStmt.run(idx, now, id);
        }
      });

      if (parentChanged) {
        const oldChildren = this.getChildrenForOrder(db, oldParentId);
        oldChildren.forEach((child, idx) => {
          if (child.sort_order !== idx) {
            updateOrderStmt.run(idx, now, child.id);
          }
        });
      }

      const rows = db
        .prepare('SELECT * FROM folders ORDER BY sort_order ASC, name COLLATE NOCASE ASC')
        .all() as unknown as FolderRow[];
      return rows.map(mapFolder);
    });
  }

  async deleteFolder(id: string): Promise<DeleteFolderResult> {
    return this.inTx((db) => {
      const existing = db
        .prepare('SELECT * FROM folders WHERE id = ?')
        .get(id) as unknown as FolderRow | undefined;
      if (!existing) {
        throw new StoreError('FOLDER_NOT_FOUND', `Folder ${id} not found`);
      }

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

      db.prepare("DELETE FROM pins WHERE target_type = 'folder' AND target_id = ?").run(id);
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
    const rows = db
      .prepare('SELECT * FROM pins WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC')
      .all(userId) as unknown as PinRow[];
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
      const rows = db
        .prepare('SELECT * FROM pins WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC')
        .all(userId) as unknown as PinRow[];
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
