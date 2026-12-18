import type { ManagedFolder, SmartGroup, WorkflowAssignment } from '@n8n-fm/shared';
import type { ActiveFolderView } from '../host/prefs.js';
import { collectFolderSubtreeIds } from './folder-paths.js';
import { BUILTIN_SMART_GROUPS, evaluateSmartGroup } from './smart-group-eval.js';
import type { WorkflowSummary } from './workflows.js';

/** The shared data that decides the Folder Scope. Built-in Smart Groups are known to the rule. */
export interface FolderScopeData {
  folders: readonly ManagedFolder[];
  assignments: readonly WorkflowAssignment[];
  smartGroups: readonly SmartGroup[]; // custom Smart Groups
}

export type FolderScopeWorkflow = Pick<WorkflowSummary, 'id' | 'name' | 'active' | 'isArchived' | 'tags'>;

export function findScopeSmartGroup(
  groupId: string,
  smartGroups: readonly SmartGroup[],
): SmartGroup | undefined {
  return (
    BUILTIN_SMART_GROUPS.find((g) => g.id === groupId) ?? smartGroups.find((g) => g.id === groupId)
  );
}

/** The scope itself, or all workflows when its folder or Smart Group is gone. */
export function resolveFolderScope(scope: ActiveFolderView, data: FolderScopeData): ActiveFolderView {
  if (scope.kind === 'folder' && !data.folders.some((f) => f.id === scope.folderId)) {
    return { kind: 'all' };
  }
  if (scope.kind === 'smart-group' && !findScopeSmartGroup(scope.groupId, data.smartGroups)) {
    return { kind: 'all' };
  }
  return scope;
}

/**
 * Whether a workflow belongs to the Folder Scope. Knows nothing of a page's search or its
 * Archived option: each page narrows the result further on its own.
 */
export function folderScopeFilter(
  scope: ActiveFolderView,
  data: FolderScopeData,
): (workflow: FolderScopeWorkflow) => boolean {
  const resolved = resolveFolderScope(scope, data);
  switch (resolved.kind) {
    case 'all':
      return () => true;
    case 'unassigned': {
      const assigned = new Set(data.assignments.map((a) => a.workflowId));
      return (wf) => !assigned.has(wf.id);
    }
    case 'folder': {
      const folderIds = collectFolderSubtreeIds(resolved.folderId, data.folders as ManagedFolder[]);
      const folderByWorkflow = new Map(data.assignments.map((a) => [a.workflowId, a.folderId]));
      return (wf) => {
        const folderId = folderByWorkflow.get(wf.id);
        return folderId !== undefined && folderIds.has(folderId);
      };
    }
    case 'smart-group': {
      const group = findScopeSmartGroup(resolved.groupId, data.smartGroups)!;
      return (wf) => evaluateSmartGroup(group.rule, wf);
    }
  }
}
