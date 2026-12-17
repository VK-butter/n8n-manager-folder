import type { ManagedFolder, WorkflowAssignment } from '@n8n-fm/shared';
import { buildFolderPathLabel } from './folder-paths.js';
import type { WorkflowSummary } from './workflows.js';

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

export type CredentialResourceCategory = 'database' | 'external-system' | 'credential';

export interface CredentialAssetInfo {
  id: string;
  name: string;
  type: string;
  category: CredentialResourceCategory;
  displayType?: string;
  iconUrl?: string;
  iconUrlLight?: string;
}

export type RelationNodeKind =
  | 'workflow'
  | 'external-workflow'
  | 'data-table'
  | 'database'
  | 'external-system'
  | 'credential';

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
  // Extensibility fields (#23):
  category?: CredentialResourceCategory;
  credentialType?: string;
  displayType?: string;
  iconUrl?: string;
  iconUrlLight?: string;
  source?: 'dependency-index' | 'node-inspection' | 'manual';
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

export interface WorkflowResourceBreakdown {
  databases: number;
  systems: number;
  credentials: number;
}

export interface RelationGraphResult {
  nodes: RelationGraphNode[];
  edges: RelationGraphEdge[];
  workflowRelationCounts: Record<string, WorkflowRelationCount>;
  workflowResourceBreakdown: Record<string, WorkflowResourceBreakdown>;
  hasWorkflowRelations: boolean;
}

export interface BuildFolderRelationGraphInput {
  visibleWorkflows: WorkflowSummary[];
  allWorkflows: WorkflowSummary[];
  dependenciesByWorkflow: WorkflowDependenciesMap;
  folders: ManagedFolder[];
  assignments: WorkflowAssignment[];
  includeDataTables?: boolean;
  includeCredentials?: boolean;
  credentialsById?: Record<string, CredentialAssetInfo>;
}

export interface ProjectedNode {
  node: RelationGraphNode;
  gx: number;
  gy: number;
  sx: number;
  sy: number;
  depth: number;
}

export interface IsometricLayoutResult {
  nodes: ProjectedNode[];
  fitScale: number;
  fitX: number;
  fitY: number;
}

export function isoProject(gx: number, gy: number, z = 0): { x: number; y: number } {
  const kx = 74;
  const ky = 37;
  return {
    x: (gx - gy) * kx,
    y: (gx + gy) * ky - z,
  };
}

export function getBlockFaces(
  gx: number,
  gy: number,
  w: number,
  d: number,
  h: number,
): { top: string; left: string; right: string; cx: number; cy: number } {
  const hw = w / 2;
  const hd = d / 2;
  const p01 = isoProject(gx - hw, gy + hd, 0);
  const p10 = isoProject(gx + hw, gy - hd, 0);
  const p11 = isoProject(gx + hw, gy + hd, 0);

  const t00 = isoProject(gx - hw, gy - hd, h);
  const t10 = isoProject(gx + hw, gy - hd, h);
  const t11 = isoProject(gx + hw, gy + hd, h);
  const t01 = isoProject(gx - hw, gy + hd, h);
  const center = isoProject(gx, gy, h);

  const pts = (arr: Array<{ x: number; y: number }>) =>
    arr.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return {
    top: pts([t00, t10, t11, t01]),
    left: pts([p01, p11, t11, t01]),
    right: pts([p10, p11, t11, t10]),
    cx: center.x,
    cy: center.y,
  };
}

export function computeIsometricLayout(
  nodes: RelationGraphNode[],
  viewWidth: number,
  viewHeight: number,
): IsometricLayoutResult {
  const byLayer = new Map<number, RelationGraphNode[]>();
  let maxLayer = 0;
  for (const node of nodes) {
    if (node.layer > maxLayer) maxLayer = node.layer;
    const list = byLayer.get(node.layer) ?? [];
    list.push(node);
    byLayer.set(node.layer, list);
  }

  const raw: ProjectedNode[] = [];
  for (const node of nodes) {
    const bucket = byLayer.get(node.layer) ?? [node];
    const u = (node.layer - maxLayer / 2) * 1.48;
    const v = (node.row - (bucket.length - 1) / 2) * 1.38;
    const p = isoProject(u, v, 14);
    raw.push({ node, gx: u, gy: v, sx: p.x, sy: p.y, depth: u + v });
  }

  raw.sort((a, b) => a.depth - b.depth);

  if (raw.length === 0) {
    return { nodes: raw, fitScale: 1, fitX: viewWidth / 2, fitY: viewHeight / 2 };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const item of raw) {
    minX = Math.min(minX, item.sx - 75);
    maxX = Math.max(maxX, item.sx + 75);
    minY = Math.min(minY, item.sy - 48);
    maxY = Math.max(maxY, item.sy + 68);
  }

  const spanW = Math.max(240, maxX - minX);
  const spanH = Math.max(150, maxY - minY);
  const usableW = viewWidth - 130;
  const usableH = viewHeight - 92;
  const fitScale = Math.min(1.18, Math.max(0.55, Math.min(usableW / spanW, usableH / spanH)));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  return {
    nodes: raw,
    fitScale,
    fitX: viewWidth / 2 - midX * fitScale,
    fitY: viewHeight * 0.46 - midY * fitScale,
  };
}

function computeWorkflowRelationCounts(
  allWorkflows: WorkflowSummary[],
  dependenciesByWorkflow: WorkflowDependenciesMap,
  credentialsById?: Record<string, CredentialAssetInfo>,
): {
  workflowRelationCounts: Record<string, WorkflowRelationCount>;
  workflowResourceBreakdown: Record<string, WorkflowResourceBreakdown>;
} {
  const counts: Record<string, WorkflowRelationCount> = {};
  const breakdown: Record<string, WorkflowResourceBreakdown> = {};
  const ensure = (id: string): WorkflowRelationCount => {
    if (!counts[id]) {
      counts[id] = { callers: 0, callees: 0, dataTables: 0, credentials: 0, total: 0 };
    }
    return counts[id];
  };
  const ensureBreakdown = (id: string): WorkflowResourceBreakdown => {
    if (!breakdown[id]) {
      breakdown[id] = { databases: 0, systems: 0, credentials: 0 };
    }
    return breakdown[id];
  };

  for (const wf of allWorkflows) {
    ensure(wf.id);
    ensureBreakdown(wf.id);
  }

  const callerPairs = new Set<string>();
  const dtPairs = new Set<string>();
  const credPairs = new Set<string>();

  for (const [wfId, entry] of Object.entries(dependenciesByWorkflow)) {
    const deps = entry?.dependencies ?? [];
    for (const dep of deps) {
      if (!dep?.id) continue;
      if (dep.type === 'workflowCall' || dep.type === 'errorWorkflow') {
        if (dep.id === wfId) continue;
        callerPairs.add(`${wfId}->${dep.id}::${dep.type}`);
      } else if (dep.type === 'workflowParent') {
        if (dep.id === wfId) continue;
        callerPairs.add(`${dep.id}->${wfId}::workflowCall`);
      } else if (dep.type === 'errorWorkflowParent') {
        if (dep.id === wfId) continue;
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
    const sepIdx = pair.indexOf('->');
    const wfId = pair.slice(0, sepIdx);
    const credId = pair.slice(sepIdx + 2);
    ensure(wfId).credentials += 1;
    const asset = credentialsById?.[credId];
    const wfBreakdown = ensureBreakdown(wfId);
    if (asset?.category === 'database') {
      wfBreakdown.databases += 1;
    } else if (asset?.category === 'external-system') {
      wfBreakdown.systems += 1;
    } else {
      wfBreakdown.credentials += 1;
    }
  }
  for (const c of Object.values(counts)) {
    c.total = c.callers + c.callees + c.dataTables + c.credentials;
  }
  return { workflowRelationCounts: counts, workflowResourceBreakdown: breakdown };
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
    credentialsById,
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
    const folderPath = folderId ? buildFolderPathLabel(folderId, folderById) : '';
    const node: RelationGraphNode = {
      id,
      resourceId: id,
      name: wf?.name ?? fallbackDep?.name ?? id,
      kind: inScope ? 'workflow' : 'external-workflow',
      active: wf?.active,
      archived: wf?.isArchived ?? fallbackDep?.archived,
      unavailable: fallbackDep?.unavailable,
      folderId,
      folderName: folderPath || null,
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
          const asset = credentialsById?.[dep.id];
          if (asset) {
            nodeMap.set(credNodeId, {
              id: credNodeId,
              resourceId: dep.id,
              name: dep.name || asset.name || dep.id,
              kind: asset.category,
              category: asset.category,
              credentialType: asset.type,
              displayType: asset.displayType,
              iconUrl: asset.iconUrl,
              iconUrlLight: asset.iconUrlLight,
              source: 'dependency-index',
              inScope: false,
              inDegree: 0,
              outDegree: 0,
              layer: 0,
              row: 0,
            });
          } else {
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
    if (
      n.kind === 'data-table' ||
      n.kind === 'database' ||
      n.kind === 'external-system' ||
      n.kind === 'credential'
    ) {
      n.layer = resourceLayer;
    }
  }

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
  const { workflowRelationCounts, workflowResourceBreakdown } = computeWorkflowRelationCounts(
    allWorkflows,
    dependenciesByWorkflow,
    credentialsById,
  );

  return {
    nodes,
    edges,
    workflowRelationCounts,
    workflowResourceBreakdown,
    hasWorkflowRelations,
  };
}
