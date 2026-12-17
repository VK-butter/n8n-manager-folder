import { describe, expect, it } from 'vitest';
import type { ManagedFolder, WorkflowAssignment, WorkflowSummary } from '../src/types.js';
import { buildFolderRelationGraph, type WorkflowDependenciesMap } from '../src/relation-graph.js';

const wf = (id: string, name: string, active = true): WorkflowSummary => ({
  id,
  name,
  active,
  isArchived: false,
  updatedAt: '2026-12-17T00:00:00Z',
  tags: [],
});

const folders: ManagedFolder[] = [
  { id: 'f-eng', name: 'Engineering', parentId: null, sortOrder: 0, createdAt: '', updatedAt: '' },
  { id: 'f-etl', name: 'ETL', parentId: 'f-eng', sortOrder: 0, createdAt: '', updatedAt: '' },
  { id: 'f-ops', name: 'Ops', parentId: 'f-eng', sortOrder: 1, createdAt: '', updatedAt: '' },
];

const assignments: WorkflowAssignment[] = [
  { workflowId: 'w1', folderId: 'f-etl', assignedAt: '' },
  { workflowId: 'w2', folderId: 'f-etl', assignedAt: '' },
  { workflowId: 'w3', folderId: 'f-ops', assignedAt: '' },
];

const allWorkflows = [
  wf('w1', 'etl__ingest_orders'),
  wf('w2', 'etl__transform_rows'),
  wf('w3', 'ops__error_notifier'),
  wf('w4', 'standalone__job'),
];

describe('buildFolderRelationGraph', () => {
  it('builds workflowCall and cross-folder errorWorkflow edges with dedup and folder path', () => {
    const deps: WorkflowDependenciesMap = {
      w1: {
        dependencies: [
          { id: 'w2', name: 'etl__transform_rows', type: 'workflowCall' },
          { id: 'w3', name: 'ops__error_notifier', type: 'errorWorkflow' },
          { id: 'dt1', name: 'orders_staging', type: 'dataTableId' },
          { id: 'cred1', name: 'Postgres Prod', type: 'credentialId' },
        ],
      },
      w2: {
        dependencies: [{ id: 'w1', name: 'etl__ingest_orders', type: 'workflowParent' }],
      },
      w3: {
        dependencies: [{ id: 'w1', name: 'etl__ingest_orders', type: 'errorWorkflowParent' }],
      },
    };

    const result = buildFolderRelationGraph({
      visibleWorkflows: [allWorkflows[0], allWorkflows[1]],
      allWorkflows,
      dependenciesByWorkflow: deps,
      folders,
      assignments,
    });

    expect(result.hasWorkflowRelations).toBe(true);
    expect(result.edges).toHaveLength(2);
    expect(result.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'w1', target: 'w2', kind: 'workflowCall' }),
        expect.objectContaining({ source: 'w1', target: 'w3', kind: 'errorWorkflow' }),
      ]),
    );

    const extOps = result.nodes.find((n) => n.id === 'w3');
    expect(extOps).toMatchObject({
      kind: 'external-workflow',
      inScope: false,
      folderId: 'f-ops',
      folderName: 'Engineering / Ops',
    });

    const n1 = result.nodes.find((n) => n.id === 'w1');
    const n2 = result.nodes.find((n) => n.id === 'w2');
    expect(n1?.layer).toBe(0);
    expect(n2?.layer).toBe(1);
    expect(extOps?.layer).toBe(1);

    expect(result.workflowRelationCounts.w1).toEqual({
      callers: 0,
      callees: 2,
      dataTables: 1,
      credentials: 1,
      total: 4,
    });
    expect(result.workflowRelationCounts.w2).toEqual({
      callers: 1,
      callees: 0,
      dataTables: 0,
      credentials: 0,
      total: 1,
    });
  });

  it('includes dataTables and credentials only when toggled on', () => {
    const deps: WorkflowDependenciesMap = {
      w1: {
        dependencies: [
          { id: 'dt1', name: 'orders_staging', type: 'dataTableId' },
          { id: 'cred1', name: 'Postgres Prod', type: 'credentialId' },
        ],
      },
    };

    const off = buildFolderRelationGraph({
      visibleWorkflows: [allWorkflows[0]],
      allWorkflows,
      dependenciesByWorkflow: deps,
      folders,
      assignments,
    });
    expect(off.hasWorkflowRelations).toBe(false);
    expect(off.hasAnyRelations).toBe(false);
    expect(off.edges).toHaveLength(0);

    const on = buildFolderRelationGraph({
      visibleWorkflows: [allWorkflows[0]],
      allWorkflows,
      dependenciesByWorkflow: deps,
      folders,
      assignments,
      includeDataTables: true,
      includeCredentials: true,
    });
    expect(on.hasWorkflowRelations).toBe(false);
    expect(on.hasAnyRelations).toBe(true);
    expect(on.edges).toHaveLength(2);
    expect(on.nodes.map((n) => n.kind)).toEqual(['workflow', 'credential', 'data-table']);
  });

  it('handles self-loops and cyclic workflow references safely', () => {
    const deps: WorkflowDependenciesMap = {
      w1: {
        dependencies: [
          { id: 'w1', name: 'self', type: 'workflowCall' },
          { id: 'w2', name: 'b', type: 'workflowCall' },
        ],
      },
      w2: {
        dependencies: [{ id: 'w1', name: 'a', type: 'workflowCall' }],
      },
    };

    const res = buildFolderRelationGraph({
      visibleWorkflows: [allWorkflows[0], allWorkflows[1]],
      allWorkflows,
      dependenciesByWorkflow: deps,
      folders,
      assignments,
    });

    expect(res.edges).toHaveLength(2);
    expect(res.nodes.every((n) => Number.isFinite(n.layer) && n.layer >= 0)).toBe(true);
  });
});
