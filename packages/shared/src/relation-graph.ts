import type { ManagedFolder, WorkflowAssignment, WorkflowSummary } from './types.js';

export type N8nDependencyType =
  | 'workflowCall'
  | 'workflowParent'
  | 'errorWorkflow'
  | 'errorWorkflowParent'
  | 'credentialId'
  | 'dataTableId'
  | 'agentUsage'
  | (string & {});

export interface N8nDependencyEntry {
  id: string;
  name?: string;
  type: N8nDependencyType;
  projectId?: string;
  archived?: boolean;
  unavailable?: boolean;
}

export type WorkflowDependenciesMap = Record<string, { dependencies?: N8nDependencyEntry[] }>;

export type RelationNodeKind = 'workflow' | 'external-workflow' | 'data-table' | 'credential';

export type RelationEdgeKind = 'workflowCall' | 'errorWorkflow' | 'dataTableId' | 'credentialId';

export interface RelationGraphNode {
  id: string;
  resourceId: string;
  name: string;
  kind: RelationNodeKind;
  active?: boolean;
  archived?: boolean;
  unavailable?: boolean;
  folderId?: string | null;
  folderName?: string | null;
  inScope: boolean;
  inDegree: number;
  outDegree: number;
  layer: number;
  row: number;
}

export interface RelationGraphEdge {
  id: string;
  source: string;
  target: string;
  kind: RelationEdgeKind;
}

export interface WorkflowRelationCount {
  callers: number;
  callees: number;
  dataTables: number;
  credentials: number;
  total: number;
}

export interface RelationGraphResult {
  nodes: RelationGraphNode[];
  edges: RelationGraphEdge[];
  workflowRelationCounts: Record<string, WorkflowRelationCount>;
  hasWorkflowRelations: boolean;
  hasAnyRelations: boolean;
}

export interface BuildFolderRelationGraphInput {
  visibleWorkflows: WorkflowSummary[];
  allWorkflows: WorkflowSummary[];
  dependenciesByWorkflow: WorkflowDependenciesMap;
  folders: ManagedFolder[];
  assignments: WorkflowAssignment[];
  includeDataTables?: boolean;
  includeCredentials?: boolean;
}

function resolveFolderPath(
  folderId: string | undefined | null,
  folderById: Map<string, ManagedFolder>,
): string | null {
  if (!folderId) return null;
  const parts: string[] = [];
  const seen = new Set<string>();
  let cur: string | null | undefined = folderId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const folder = folderById.get(cur);
    if (!folder) break;
    parts.unshift(folder.name);
    cur = folder.parentId;
  }
  return parts.length > 0 ? parts.join(' / ') : null;
}

function computeWorkflowRelationCounts(
  allWorkflows: WorkflowSummary[],
  dependenciesByWorkflow: WorkflowDependenciesMap,
): Record<string, WorkflowRelationCount> {
  const counts: Record<string, WorkflowRelationCount> = {};
  const ensure = (id: string): WorkflowRelationCount => {
    if (!counts[id]) {
      counts[id] = { callers: 0, callees: 0, dataTables: 0, credentials: 0, total: 0 };
    }
    return counts[id];
  };

  for (const wf of allWorkflows) {
    ensure(wf.id);
  }

  const callerPairs = new Set<string>();
  const dtPairs = new Set<string>();
  const credPairs = new Set<string>();

  for (const [wfId, entry] of Object.entries(dependenciesByWorkflow)) {
    const deps = entry?.dependencies ?? [];
    for (const dep of deps) {
      if (!dep?.id) continue;
      if (dep.type === 'workflowCall' || dep.type === 'errorWorkflow') {
        callerPairs.add(`${wfId}->${dep.id}::${dep.type}`);
      } else if (dep.type === 'workflowParent') {
        callerPairs.add(`${dep.id}->${wfId}::workflowCall`);
      } else if (dep.type === 'errorWorkflowParent') {
        callerPairs.add(`${dep.id}->${wfId}::errorWorkflow`);
      } else if (dep.type === 'dataTableId') {
        dtPairs.add(`${wfId}->${dep.id}`);
      } else if (dep.type === 'credentialId') {
        credPairs.add(`${wfId}->${dep.id}`);
      }
    }
  }

  for (const pair of callerPairs) {
    const [srcDst] = pair.split('::');
    const [src, dst] = srcDst.split('->');
    ensure(src).callees += 1;
    ensure(dst).callers += 1;
  }
  for (const pair of dtPairs) {
    const [wfId] = pair.split('->');
    ensure(wfId).dataTables += 1;
  }
  for (const pair of credPairs) {
    const [wfId] = pair.split('->');
    ensure(wfId).credentials += 1;
  }
  for (const c of Object.values(counts)) {
    c.total = c.callers + c.callees + c.dataTables + c.credentials;
  }
  return counts;
}

/**
 * Build a directed relation graph and layered 2.5D coordinates for the currently visible workflows.
 */
export function buildFolderRelationGraph(
  input: BuildFolderRelationGraphInput,
): RelationGraphResult {
  const {
    visibleWorkflows,
    allWorkflows,
    dependenciesByWorkflow,
    folders,
    assignments,
    includeDataTables = false,
    includeCredentials = false,
  } = input;

  const folderById = new Map(folders.map((f) => [f.id, f]));
  const assignmentByWf = new Map(assignments.map((a) => [a.workflowId, a.folderId]));
  const workflowById = new Map(allWorkflows.map((w) => [w.id, w]));
  const visibleIds = new Set(visibleWorkflows.map((w) => w.id));

  const nodeMap = new Map<string, RelationGraphNode>();
  const edgeMap = new Map<string, RelationGraphEdge>();

  const ensureWorkflowNode = (id: string, fallbackDep?: N8nDependencyEntry): RelationGraphNode => {
    const existing = nodeMap.get(id);
    if (existing) return existing;
    const wf = workflowById.get(id);
    const inScope = visibleIds.has(id);
    const folderId = assignmentByWf.get(id) ?? null;
    const node: RelationGraphNode = {
      id,
      resourceId: id,
      name: wf?.name ?? fallbackDep?.name ?? id,
      kind: inScope ? 'workflow' : 'external-workflow',
      active: wf?.active,
      archived: wf?.isArchived ?? fallbackDep?.archived,
      unavailable: fallbackDep?.unavailable,
      folderId,
      folderName: resolveFolderPath(folderId, folderById),
      inScope,
      inDegree: 0,
      outDegree: 0,
      layer: 0,
      row: 0,
    };
    nodeMap.set(id, node);
    return node;
  };

  for (const wf of visibleWorkflows) {
    ensureWorkflowNode(wf.id);
  }

  const addEdge = (source: string, target: string, kind: RelationEdgeKind): void => {
    if (source === target) return;
    const key = `${source}=>${target}::${kind}`;
    if (!edgeMap.has(key)) {
      edgeMap.set(key, { id: key, source, target, kind });
    }
  };

  for (const wf of visibleWorkflows) {
    const deps = dependenciesByWorkflow[wf.id]?.dependencies ?? [];
    for (const dep of deps) {
      if (!dep?.id) continue;
      if (dep.type === 'workflowCall') {
        ensureWorkflowNode(dep.id, dep);
        addEdge(wf.id, dep.id, 'workflowCall');
      } else if (dep.type === 'workflowParent') {
        ensureWorkflowNode(dep.id, dep);
        addEdge(dep.id, wf.id, 'workflowCall');
      } else if (dep.type === 'errorWorkflow') {
        ensureWorkflowNode(dep.id, dep);
        addEdge(wf.id, dep.id, 'errorWorkflow');
      } else if (dep.type === 'errorWorkflowParent') {
        ensureWorkflowNode(dep.id, dep);
        addEdge(dep.id, wf.id, 'errorWorkflow');
      } else if (dep.type === 'dataTableId' && includeDataTables) {
        const dtNodeId = `dt:${dep.id}`;
        if (!nodeMap.has(dtNodeId)) {
          nodeMap.set(dtNodeId, {
            id: dtNodeId,
            resourceId: dep.id,
            name: dep.name || dep.id,
            kind: 'data-table',
            inScope: false,
            inDegree: 0,
            outDegree: 0,
            layer: 0,
            row: 0,
          });
        }
        addEdge(wf.id, dtNodeId, 'dataTableId');
      } else if (dep.type === 'credentialId' && includeCredentials) {
        const credNodeId = `cred:${dep.id}`;
        if (!nodeMap.has(credNodeId)) {
          nodeMap.set(credNodeId, {
            id: credNodeId,
            resourceId: dep.id,
            name: dep.name || dep.id,
            kind: 'credential',
            inScope: false,
            inDegree: 0,
            outDegree: 0,
            layer: 0,
            row: 0,
          });
        }
        addEdge(wf.id, credNodeId, 'credentialId');
      }
    }
  }

  const edges = [...edgeMap.values()];
  for (const edge of edges) {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    if (src) src.outDegree += 1;
    if (dst) dst.inDegree += 1;
  }

  // Layer assignment: longest-path in workflow subgraph, cycle-safe.
  const outgoing = new Map<string, string[]>();
  const workflowEdges = edges.filter(
    (e) => e.kind === 'workflowCall' || e.kind === 'errorWorkflow',
  );
  for (const e of workflowEdges) {
    const list = outgoing.get(e.source) ?? [];
    list.push(e.target);
    outgoing.set(e.source, list);
  }

  const layerMemo = new Map<string, number>();
  const visiting = new Set<string>();

  const assignLayer = (id: string, depth: number): void => {
    if (visiting.has(id) || depth > 24) return;
    const prev = layerMemo.get(id);
    if (prev !== undefined && prev >= depth) return;
    layerMemo.set(id, depth);
    visiting.add(id);
    for (const nextId of outgoing.get(id) ?? []) {
      assignLayer(nextId, depth + 1);
    }
    visiting.delete(id);
  };

  const wfNodes = [...nodeMap.values()].filter(
    (n) => n.kind === 'workflow' || n.kind === 'external-workflow',
  );
  wfNodes.sort((a, b) => a.inDegree - b.inDegree || a.name.localeCompare(b.name));
  for (const n of wfNodes) {
    if (n.inDegree === 0) assignLayer(n.id, 0);
  }
  for (const n of wfNodes) {
    if (!layerMemo.has(n.id)) assignLayer(n.id, 0);
  }

  let maxWfLayer = 0;
  for (const n of wfNodes) {
    const layer = layerMemo.get(n.id) ?? 0;
    n.layer = layer;
    if (layer > maxWfLayer) maxWfLayer = layer;
  }

  const resourceLayer = workflowEdges.length > 0 ? maxWfLayer + 1 : 1;
  for (const n of nodeMap.values()) {
    if (n.kind === 'data-table' || n.kind === 'credential') {
      n.layer = resourceLayer;
    }
  }

  // Group by layer and assign deterministic row positions (connected nodes centered near parents).
  const byLayer = new Map<number, RelationGraphNode[]>();
  for (const n of nodeMap.values()) {
    const bucket = byLayer.get(n.layer) ?? [];
    bucket.push(n);
    byLayer.set(n.layer, bucket);
  }
  for (const [layer, bucket] of [...byLayer.entries()].sort((a, b) => a[0] - b[0])) {
    bucket.sort((a, b) => {
      if (a.inScope !== b.inScope) return a.inScope ? -1 : 1;
      if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
      return a.name.localeCompare(b.name);
    });
    bucket.forEach((node, idx) => {
      node.layer = layer;
      node.row = idx;
    });
  }

  const nodes = [...nodeMap.values()].sort(
    (a, b) => a.layer - b.layer || a.row - b.row || a.name.localeCompare(b.name),
  );

  const hasWorkflowRelations = workflowEdges.length > 0;
  const hasAnyRelations = edges.length > 0;
  const workflowRelationCounts = computeWorkflowRelationCounts(allWorkflows, dependenciesByWorkflow);

  return {
    nodes,
    edges,
    workflowRelationCounts,
    hasWorkflowRelations,
    hasAnyRelations,
  };
}
