import type {
  ManagedFolder,
  PinnedItem,
  SmartGroup,
  WorkflowAssignment,
  WorkflowDependenciesMap,
  WorkflowSummary,
} from '@n8n-fm/shared';
import type { ActiveFolderView, ViewPreferences } from '../host/prefs.js';
import type { N8nTag } from '../host/n8n-client.js';

export interface PluginState {
  loading: boolean;
  error: string | null;
  folders: ManagedFolder[];
  assignments: WorkflowAssignment[];
  pins: PinnedItem[];
  smartGroups: SmartGroup[];
  workflows: WorkflowSummary[];
  tags: N8nTag[];
  dependenciesByWorkflow: WorkflowDependenciesMap;
  selectedNodeId: string | null;
  showDataTables: boolean;
  showCredentials: boolean;
  activeView: ActiveFolderView;
  modalOpen: boolean;
  mascotFallback: boolean;
  prefs: ViewPreferences;
  modal:
    | { kind: 'none' }
    | { kind: 'bulk-organizer' }
    | { kind: 'smart-group'; editing?: SmartGroup }
    | { kind: 'delete-folder'; folder: ManagedFolder; childCount: number; workflowCount: number }
    | { kind: 'edit-tags'; workflow: WorkflowSummary };
}

export interface TreeNode {
  folder: ManagedFolder;
  children: TreeNode[];
  directCount: number;
}

export function buildFolderTree(
  folders: ManagedFolder[],
  assignments: WorkflowAssignment[],
  workflowsById: Map<string, WorkflowSummary>,
  showArchived: boolean
): TreeNode[] {
  const countByFolder = new Map<string, number>();
  for (const a of assignments) {
    const wf = workflowsById.get(a.workflowId);
    if (!wf) continue;
    if (!showArchived && wf.isArchived) continue;
    countByFolder.set(a.folderId, (countByFolder.get(a.folderId) ?? 0) + 1);
  }

  const byParent = new Map<string | null, ManagedFolder[]>();
  for (const f of folders) {
    const list = byParent.get(f.parentId) ?? [];
    list.push(f);
    byParent.set(f.parentId, list);
  }

  const build = (parentId: string | null): TreeNode[] => {
    const items = (byParent.get(parentId) ?? []).slice().sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name);
    });
    return items.map((folder) => ({
      folder,
      children: build(folder.id),
      directCount: countByFolder.get(folder.id) ?? 0,
    }));
  };

  return build(null);
}

export function buildFolderPathLabel(folderId: string, folders: ManagedFolder[]): string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cursor: string | null = folderId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const f = byId.get(cursor);
    if (!f) break;
    parts.unshift(f.name);
    cursor = f.parentId;
  }
  return parts.join(' / ');
}
