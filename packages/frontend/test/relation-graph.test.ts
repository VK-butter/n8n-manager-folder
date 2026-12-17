import { describe, expect, it } from 'vitest';
import type { ManagedFolder, WorkflowAssignment } from '@n8n-fm/shared';
import { buildFolderPathLabel, getFolderAncestors } from '../src/domain/folder-paths.js';
import {
  buildFolderRelationGraph,
  computeIsometricLayout,
  getBlockFaces,
  isoProject,
  type WorkflowDependenciesMap,
} from '../src/domain/relation-graph.js';
import type { WorkflowSummary } from '../src/domain/workflows.js';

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

describe('buildFolderRelationGraph & isometric projection', () => {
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
    expect(on.edges).toHaveLength(2);
    expect(on.nodes.map((n) => n.kind)).toEqual(['workflow', 'credential', 'data-table']);
  });

  it('ignores self-loops consistently in edges and counts, and handles cycles safely', () => {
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
    expect(res.workflowRelationCounts.w1).toEqual({
      callers: 1,
      callees: 1,
      dataTables: 0,
      credentials: 0,
      total: 2,
    });
    expect(res.nodes.every((n) => Number.isFinite(n.layer) && n.layer >= 0)).toBe(true);
  });

  it('computes isometric projection, block faces, and diamond layout bounds', () => {
    expect(isoProject(1, 1, 10)).toEqual({ x: 0, y: 64 });
    const faces = getBlockFaces(0, 0, 1, 1, 14);
    expect(faces.cx).toBe(0);
    expect(faces.cy).toBe(-14);
    expect(faces.top.split(' ')).toHaveLength(4);

    const graph = buildFolderRelationGraph({
      visibleWorkflows: [allWorkflows[0], allWorkflows[1]],
      allWorkflows,
      dependenciesByWorkflow: {
        w1: { dependencies: [{ id: 'w2', type: 'workflowCall' }] },
      },
      folders,
      assignments,
    });
    const layout = computeIsometricLayout(graph.nodes, 880, 300);
    expect(layout.nodes).toHaveLength(2);
    expect(layout.fitScale).toBeGreaterThanOrEqual(0.55);
    expect(layout.fitScale).toBeLessThanOrEqual(1.18);
  });

  it('resolves folder ancestor trails and path labels safely even on cycles', () => {
    expect(buildFolderPathLabel('f-etl', folders)).toBe('Engineering / ETL');
    expect(getFolderAncestors('f-ops', new Map(folders.map((f) => [f.id, f]))).map((f) => f.id)).toEqual([
      'f-eng',
      'f-ops',
    ]);

    const cyclic: ManagedFolder[] = [
      { id: 'a', name: 'A', parentId: 'b', sortOrder: 0, createdAt: '', updatedAt: '' },
      { id: 'b', name: 'B', parentId: 'a', sortOrder: 0, createdAt: '', updatedAt: '' },
    ];
    expect(buildFolderPathLabel('a', cyclic)).toBe('B / A');
  });
});
