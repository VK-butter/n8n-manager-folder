import type {
  BootstrapResponse,
  CreateFolderInput,
  CreatePinInput,
  CreateSmartGroupInput,
  DeletedFolder,
  DeleteFolderResult,
  ManagedFolder,
  PinnedItem,
  ReconcileResult,
  ReorderFoldersInput,
  SmartGroup,
  SmartGroupRule,
  UpdateFolderInput,
  UpdateSmartGroupInput,
  WorkflowAssignment,
} from '@n8n-fm/shared';
import {
  DEFAULT_PREFS,
  DEFAULT_SIDEBAR_WIDTH,
  clampColumnWidth,
  clampSidebarWidth,
  type ActiveFolderView,
  type ColumnWidths,
  type ResizableColumnKey,
  type SidebarSectionId,
  type StageViewMode,
  type ViewPreferences,
} from '../host/prefs.js';
import { buildFolderPathLabel, getFolderAncestors } from './folder-paths.js';
import {
  buildFolderRelationGraph,
  type CredentialAssetInfo,
  type RelationGraphResult,
  type WorkflowDependenciesMap,
} from './relation-graph.js';
import { folderScopeFilter, resolveFolderScope } from './folder-scope.js';
import { BUILTIN_SMART_GROUPS, deriveWorkflowPrefillFromRule } from './smart-group-eval.js';
import type { N8nTag, WorkflowSummary } from './workflows.js';

export const WORKFLOW_DRAG_MIME = 'application/x-n8n-fm-workflow';
export const FOLDER_DRAG_MIME = 'application/x-n8n-fm-folder';

export interface FolderServicePort {
  bootstrap(): Promise<BootstrapResponse>;
  createFolder(input: CreateFolderInput): Promise<ManagedFolder>;
  updateFolder(id: string, input: UpdateFolderInput): Promise<ManagedFolder>;
  reorderFolders(input: ReorderFoldersInput): Promise<ManagedFolder[]>;
  deleteFolder(id: string): Promise<DeleteFolderResult>;
  restoreFolder(id: string): Promise<ManagedFolder>;
  assignWorkflow(workflowId: string, folderId: string | null): Promise<{ assignment: WorkflowAssignment | null }>;
  deleteAssignment(workflowId: string): Promise<{ removedWorkflowIds: string[] }>;
  bulkAssign(workflowIds: string[], folderId: string | null): Promise<{ assignments: WorkflowAssignment[] }>;
  reconcile(candidateWorkflowIds: string[]): Promise<ReconcileResult>;
  createPin(input: CreatePinInput): Promise<PinnedItem>;
  deletePin(pinId: string): Promise<{ deletedId: string }>;
  createSmartGroup(input: CreateSmartGroupInput): Promise<SmartGroup>;
  updateSmartGroup(id: string, input: UpdateSmartGroupInput): Promise<SmartGroup>;
  deleteSmartGroup(id: string): Promise<{ deletedId: string }>;
}

export interface N8nHostPort {
  listTags(): Promise<N8nTag[]>;
  createTag(name: string): Promise<N8nTag>;
  listWorkflows(tagsHint?: N8nTag[]): Promise<WorkflowSummary[]>;
  createWorkflow(options: { name?: string; tagIds?: string[] }): Promise<WorkflowSummary>;
  renameWorkflow(workflowId: string, name: string, checksum?: string): Promise<void>;
  setWorkflowTags(workflowId: string, tagIds: string[]): Promise<void>;
  togglePublish(workflow: WorkflowSummary, nextActive: boolean): Promise<void>;
  duplicateWorkflow(workflowId: string): Promise<WorkflowSummary>;
  archiveWorkflow(workflow: WorkflowSummary): Promise<void>;
  unarchiveWorkflow(workflowId: string): Promise<void>;
  deleteWorkflow(workflow: WorkflowSummary): Promise<void>;
  getWorkflowDependencies(workflowIds: string[]): Promise<WorkflowDependenciesMap>;
  getMcpEnabled?(): Promise<boolean>;
  setWorkflowMcpAccess?(workflowId: string, availableInMCP: boolean, checksum?: string): Promise<void>;
  getCredentialAssets?(): Promise<Record<string, CredentialAssetInfo>>;
}

export interface PrefsPort {
  load(): ViewPreferences;
  save(next: ViewPreferences): void;
}

export interface TreeNode {
  folder: ManagedFolder;
  children: TreeNode[];
  directCount: number;
  subtreeCount: number;
}

export type CommandHubDialogState =
  | { kind: 'none' }
  | { kind: 'bulk-organizer' }
  | { kind: 'smart-group'; editing?: SmartGroup }
  | { kind: 'delete-folder'; folder: ManagedFolder; childCount: number; workflowCount: number }
  | { kind: 'trash' }
  | { kind: 'delete-workflow'; workflow: WorkflowSummary }
  | { kind: 'edit-tags'; workflow: WorkflowSummary };

export interface BreadcrumbItem {
  label: string;
  view?: ActiveFolderView;
  current?: boolean;
}

export type HubTab = 'workflow' | 'schedule';

/** Actions of the Folder Panel, whose failure shows on whichever tab is in front. */
const FOLDER_PANEL_ACTIONS = new Set([
  'createFolder',
  'renameFolder',
  'reorderFolder',
  'confirmDeleteFolder',
  'restoreFolder',
  'assignWorkflow',
  'togglePin',
  'saveSmartGroup',
  'deleteSmartGroup',
]);

export interface CommandHubSnapshot {
  loading: boolean;
  busyAction: string | null;
  error: string | null;
  folders: ManagedFolder[];
  deletedFolders: DeletedFolder[] | null; // null until it was read
  assignments: WorkflowAssignment[];
  pins: PinnedItem[];
  smartGroups: SmartGroup[];
  workflows: WorkflowSummary[];
  tags: N8nTag[];
  dependenciesByWorkflow: WorkflowDependenciesMap;
  credentialsById: Record<string, CredentialAssetInfo>;
  selectedNodeId: string | null;
  showDataTables: boolean;
  showCredentials: boolean;
  activeView: ActiveFolderView;
  searchQuery: string;
  openWorkflowMenuId: string | null;
  mcpEnabled: boolean;
  modalOpen: boolean;
  hubTab: HubTab; // the picked tab of the Command Hub; not stored
  mascotFallback: boolean;
  prefs: ViewPreferences;
  modal: CommandHubDialogState;
  loadError: string | null; // why the last refresh failed; `error` is also about other actions, and silent on a 401
  errorOnEveryTab: boolean; // `error` comes from the Folder Panel, so it shows on every tab; else on Workflow only

  // Derived view state
  foldersById: Map<string, ManagedFolder>;
  workflowsById: Map<string, WorkflowSummary>;
  assignmentsByWorkflow: Map<string, string>;
  folderPathById: Map<string, string>;
  folderTree: TreeNode[];
  allSmartGroups: SmartGroup[];
  pinnedFolderIds: Set<string>;
  pinnedWorkflowIds: Set<string>;
  unassignedCount: number;
  allVisibleWorkflowCount: number;
  activeFolder: ManagedFolder | undefined;
  activeSmartGroup: SmartGroup | undefined;
  viewTitle: string;
  forceIncludeArchived: boolean;
  visibleWorkflows: WorkflowSummary[];
  childFolders: ManagedFolder[];
  breadcrumbs: BreadcrumbItem[];
  orphanWorkflowIds: string[];
  relationGraph: RelationGraphResult;
  scopeResourceCounts: {
    dataTables: number;
    credentials: number;
    databases?: number;
    externalSystems?: number;
  };
  resolvedStageMode: 'split' | 'list' | 'map';
}

export function buildFolderTree(
  folders: ManagedFolder[],
  assignments: WorkflowAssignment[],
  workflowsById: Map<string, WorkflowSummary>,
  showArchived: boolean,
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

  const seen = new Set<string>();
  const build = (parentId: string | null): TreeNode[] => {
    const items = (byParent.get(parentId) ?? []).slice().sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name, 'en'); // as the Folder Service sorts
    });
    const nodes: TreeNode[] = [];
    for (const folder of items) {
      if (seen.has(folder.id)) continue;
      seen.add(folder.id);
      const children = build(folder.id);
      const directCount = countByFolder.get(folder.id) ?? 0;
      const subtreeCount = children.reduce(
        (sum, child) => sum + child.subtreeCount,
        directCount,
      );
      nodes.push({
        folder,
        children,
        directCount,
        subtreeCount,
      });
    }
    return nodes;
  };

  return build(null);
}

interface RawState {
  loading: boolean;
  busyAction: string | null;
  error: string | null;
  folders: ManagedFolder[];
  deletedFolders: DeletedFolder[] | null; // null until it was read
  assignments: WorkflowAssignment[];
  pins: PinnedItem[];
  smartGroups: SmartGroup[];
  workflows: WorkflowSummary[];
  tags: N8nTag[];
  dependenciesByWorkflow: WorkflowDependenciesMap;
  credentialsById: Record<string, CredentialAssetInfo>;
  selectedNodeId: string | null;
  activeView: ActiveFolderView;
  searchQuery: string;
  openWorkflowMenuId: string | null;
  mcpEnabled: boolean;
  modalOpen: boolean;
  hubTab: HubTab; // the picked tab of the Command Hub; not stored
  mascotFallback: boolean;
  prefs: ViewPreferences;
  modal: CommandHubDialogState;
  loadError: string | null;
  errorOnEveryTab: boolean;
}

export interface CommandHubControllerOptions {
  folderService: FolderServicePort;
  n8nHost: N8nHostPort;
  prefsStorage: PrefsPort;
  navigateTo?: (path: string) => void;
  openInNewTab?: (path: string) => void;
  isAuthenticatedPath?: () => boolean;
  onModalOpenChange?: (open: boolean) => void;
  onRefreshed?: (readFrom: number) => void; // readFrom: when the reading of the new data began
}

function computeSnapshot(raw: RawState): CommandHubSnapshot {
  const foldersById = new Map(raw.folders.map((f) => [f.id, f]));
  const workflowsById = new Map(raw.workflows.map((w) => [w.id, w]));
  const assignmentsByWorkflow = new Map(raw.assignments.map((a) => [a.workflowId, a.folderId]));
  const folderPathById = new Map(
    raw.folders.map((f) => [f.id, buildFolderPathLabel(f.id, foldersById)]),
  );

  const pinnedFolderIds = new Set(
    raw.pins.filter((p) => p.targetType === 'folder').map((p) => p.targetId),
  );
  const pinnedWorkflowIds = new Set(
    raw.pins.filter((p) => p.targetType === 'workflow').map((p) => p.targetId),
  );

  const folderTree = buildFolderTree(
    raw.folders,
    raw.assignments,
    workflowsById,
    raw.prefs.showArchived,
  );
  const allSmartGroups: SmartGroup[] = [...BUILTIN_SMART_GROUPS, ...raw.smartGroups];

  const nonArchivedScope = raw.workflows.filter((w) => raw.prefs.showArchived || !w.isArchived);
  const allVisibleWorkflowCount = nonArchivedScope.length;
  const unassignedCount = nonArchivedScope.filter((w) => !assignmentsByWorkflow.has(w.id)).length;
  const orphanWorkflowIds = raw.assignments
    .filter((a) => !workflowsById.has(a.workflowId))
    .map((a) => a.workflowId);

  let viewTitle = 'All Workflows';
  let activeFolder: ManagedFolder | undefined;
  let activeSmartGroup: SmartGroup | undefined;

  if (raw.activeView.kind === 'unassigned') {
    viewTitle = 'Unassigned Workflows';
  } else if (raw.activeView.kind === 'folder') {
    activeFolder = foldersById.get(raw.activeView.folderId);
    viewTitle = activeFolder
      ? folderPathById.get(activeFolder.id) || activeFolder.name
      : 'Managed Folder';
  } else if (raw.activeView.kind === 'smart-group') {
    const groupId = raw.activeView.groupId;
    activeSmartGroup = allSmartGroups.find((g) => g.id === groupId);
    viewTitle = activeSmartGroup ? `Smart Group: ${activeSmartGroup.name}` : 'Smart Group';
  }

  const forceIncludeArchived = activeSmartGroup?.rule.status === 'archived';
  const q = raw.searchQuery.trim().toLowerCase();
  const inFolderScope = folderScopeFilter(raw.activeView, raw);

  const visibleWorkflows = raw.workflows
    .filter((wf) => {
      if (!inFolderScope(wf)) return false;

      if (!forceIncludeArchived && !raw.prefs.showArchived && wf.isArchived) {
        return false;
      }

      if (q && !wf.name.toLowerCase().includes(q) && !wf.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (raw.prefs.sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

  const childFolders =
    raw.activeView.kind === 'folder'
      ? raw.folders.filter((f) => f.parentId === (raw.activeView as { kind: 'folder'; folderId: string }).folderId)
      : raw.activeView.kind === 'all'
        ? raw.folders.filter((f) => f.parentId === null)
        : [];

  const breadcrumbs: BreadcrumbItem[] = [{ label: 'All Workflows', view: { kind: 'all' } }];
  if (raw.activeView.kind === 'unassigned') {
    breadcrumbs.push({ label: 'Unassigned', current: true });
  } else if (raw.activeView.kind === 'smart-group') {
    breadcrumbs.push({ label: activeSmartGroup?.name ?? 'Smart Group', current: true });
  } else if (activeFolder) {
    const trail = getFolderAncestors(activeFolder.id, foldersById);
    trail.forEach((f, idx) => {
      breadcrumbs.push({
        label: f.name,
        view: { kind: 'folder', folderId: f.id },
        current: idx === trail.length - 1,
      });
    });
  } else {
    breadcrumbs[0].current = true;
  }

  const relationGraph = buildFolderRelationGraph({
    visibleWorkflows,
    allWorkflows: raw.workflows,
    dependenciesByWorkflow: raw.dependenciesByWorkflow,
    folders: raw.folders,
    assignments: raw.assignments,
    includeDataTables: raw.prefs.showDataTables,
    includeCredentials: raw.prefs.showCredentials,
    credentialsById: raw.credentialsById,
  });

  const dtIds = new Set<string>();
  const credIds = new Set<string>();
  for (const wf of visibleWorkflows) {
    for (const dep of raw.dependenciesByWorkflow[wf.id]?.dependencies ?? []) {
      if (dep.type === 'dataTableId') dtIds.add(dep.id);
      else if (dep.type === 'credentialId') credIds.add(dep.id);
    }
  }
  let databases = 0;
  let externalSystems = 0;
  for (const credId of credIds) {
    const cat = raw.credentialsById[credId]?.category;
    if (cat === 'database') databases += 1;
    else if (cat === 'external-system') externalSystems += 1;
  }

  const stageMode = raw.prefs.stageMode;
  const resolvedStageMode: 'split' | 'list' | 'map' =
    stageMode === 'auto'
      ? relationGraph.hasWorkflowRelations
        ? 'split'
        : 'list'
      : stageMode;

  return {
    ...raw,
    showDataTables: raw.prefs.showDataTables,
    showCredentials: raw.prefs.showCredentials,
    foldersById,
    workflowsById,
    assignmentsByWorkflow,
    folderPathById,
    folderTree,
    allSmartGroups,
    pinnedFolderIds,
    pinnedWorkflowIds,
    unassignedCount,
    allVisibleWorkflowCount,
    activeFolder,
    activeSmartGroup,
    viewTitle,
    forceIncludeArchived,
    visibleWorkflows,
    childFolders,
    breadcrumbs,
    orphanWorkflowIds,
    relationGraph,
    scopeResourceCounts: {
      dataTables: dtIds.size,
      credentials: credIds.size,
      databases,
      externalSystems,
    },
    resolvedStageMode,
  };
}

export class CommandHubController {
  private raw: RawState;
  private snapshot: CommandHubSnapshot;
  private listeners = new Set<(snapshot: CommandHubSnapshot) => void>();
  private loadingPromise: Promise<void> | null = null;
  private loadAgain = false;
  private mutationsDone = 0;
  private credentialsLoading = false;

  constructor(private readonly opts: CommandHubControllerOptions) {
    this.raw = {
      loading: false,
      busyAction: null,
      error: null,
      folders: [],
      deletedFolders: null,
      assignments: [],
      pins: [],
      smartGroups: [],
      workflows: [],
      tags: [],
      dependenciesByWorkflow: {},
      credentialsById: {},
      selectedNodeId: null,
      activeView: { kind: 'all' },
      searchQuery: '',
      openWorkflowMenuId: null,
      mcpEnabled: false,
      modalOpen: false,
      hubTab: 'workflow',
      mascotFallback: false,
      prefs: (() => {
        const loaded = opts.prefsStorage.load();
        return {
          ...DEFAULT_PREFS,
          ...loaded,
          showDataTables: Boolean(loaded.showDataTables),
          showCredentials: Boolean(loaded.showCredentials),
          sidebarWidth: clampSidebarWidth(loaded.sidebarWidth ?? DEFAULT_SIDEBAR_WIDTH),
          columnWidths: loaded.columnWidths ? { ...loaded.columnWidths } : {},
        };
      })(),
      modal: { kind: 'none' },
      loadError: null,
      errorOnEveryTab: false,
    };
    this.snapshot = computeSnapshot(this.raw);
  }

  getSnapshot(): CommandHubSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: CommandHubSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(patch: Partial<RawState>): void {
    const raw = { ...this.raw, ...patch };
    if ('error' in patch && !('errorOnEveryTab' in patch)) raw.errorOnEveryTab = false;
    const scope = resolveFolderScope(raw.activeView, raw);
    if (scope !== raw.activeView) {
      // The picked folder or Smart Group is gone, for example deleted by a colleague.
      raw.activeView = scope;
      raw.selectedNodeId = null;
      raw.openWorkflowMenuId = null;
    }
    this.snapshot = computeSnapshot(raw); // throws on data it cannot use, which must not stay in this.raw
    this.raw = raw;
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  private updatePrefs(patch: Partial<ViewPreferences>): ViewPreferences {
    const nextPrefs = { ...this.raw.prefs, ...patch };
    this.opts.prefsStorage.save(nextPrefs);
    return nextPrefs;
  }

  private async runMutation(actionName: string, fn: () => Promise<void>): Promise<boolean> {
    this.commit({ busyAction: actionName, error: null });
    try {
      await fn();
      this.mutationsDone += 1;
      this.commit({ busyAction: null });
      return true;
    } catch (err) {
      this.mutationsDone += 1; // it may have changed something before it failed
      this.commit({
        busyAction: null,
        error: err instanceof Error ? err.message : 'Action failed',
        errorOnEveryTab: FOLDER_PANEL_ACTIONS.has(actionName),
      });
      return false;
    }
  }

  dismissError(): void {
    if (this.raw.error !== null) {
      this.commit({ error: null });
    }
  }

  setMascotFallback(mascotFallback: boolean): void {
    this.commit({ mascotFallback });
  }

  setSearchQuery(searchQuery: string): void {
    this.commit({ searchQuery });
  }

  setOpenWorkflowMenuId(openWorkflowMenuId: string | null): void {
    this.commit({ openWorkflowMenuId });
  }

  setActiveView(activeView: ActiveFolderView): void {
    this.commit({
      activeView,
      selectedNodeId: null,
      openWorkflowMenuId: null,
    });
  }

  selectNode(selectedNodeId: string | null): void {
    this.commit({ selectedNodeId });
  }

  toggleDataTables(): void {
    this.commit({ prefs: this.updatePrefs({ showDataTables: !this.raw.prefs.showDataTables }) });
  }

  toggleCredentials(): void {
    this.commit({ prefs: this.updatePrefs({ showCredentials: !this.raw.prefs.showCredentials }) });
  }

  toggleShowArchived(): void {
    this.commit({ prefs: this.updatePrefs({ showArchived: !this.raw.prefs.showArchived }) });
  }

  changeSort(sortBy: 'updatedAt' | 'name'): void {
    this.commit({ prefs: this.updatePrefs({ sortBy }) });
  }

  changeStageMode(stageMode: StageViewMode): void {
    this.commit({ prefs: this.updatePrefs({ stageMode }) });
  }

  toggleExpand(folderId: string): void {
    const set = new Set(this.raw.prefs.expandedFolderIds);
    if (set.has(folderId)) set.delete(folderId);
    else set.add(folderId);
    this.commit({ prefs: this.updatePrefs({ expandedFolderIds: Array.from(set) }) });
  }

  toggleSection(section: SidebarSectionId): void {
    const set = new Set(this.raw.prefs.collapsedSections);
    if (set.has(section)) set.delete(section);
    else set.add(section);
    this.commit({ prefs: this.updatePrefs({ collapsedSections: Array.from(set) }) });
  }

  setSidebarWidth(width: number): void {
    const nextWidth = clampSidebarWidth(width);
    this.commit({ prefs: this.updatePrefs({ sidebarWidth: nextWidth }) });
  }

  resetSidebarWidth(): void {
    this.commit({ prefs: this.updatePrefs({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH }) });
  }

  setColumnWidth(column: ResizableColumnKey, width: number): void {
    const nextWidth = clampColumnWidth(column, width);
    const columnWidths: ColumnWidths = {
      ...this.raw.prefs.columnWidths,
      [column]: nextWidth,
    };
    this.commit({ prefs: this.updatePrefs({ columnWidths }) });
  }

  resetColumnWidth(column: ResizableColumnKey): void {
    const columnWidths: ColumnWidths = { ...this.raw.prefs.columnWidths };
    delete columnWidths[column];
    this.commit({ prefs: this.updatePrefs({ columnWidths }) });
  }

  /** Opens the Command Hub on a tab, the Workflow tab unless told otherwise. */
  openHub(hubTab: HubTab = 'workflow'): void {
    if (this.opts.isAuthenticatedPath && !this.opts.isAuthenticatedPath()) return;
    this.opts.onModalOpenChange?.(true);
    void this.refreshData(true); // first, so that a page drawn by the opening can wait for it
    this.commit({ modalOpen: true, hubTab });
  }

  /** Brings a tab of the open Command Hub to the front. An open workflow menu closes. */
  pickHubTab(hubTab: HubTab): void {
    if (!this.raw.modalOpen || this.raw.hubTab === hubTab) return;
    this.commit({ hubTab, openWorkflowMenuId: null });
  }

  /** Ends when no refresh is running, without starting one. */
  whenRefreshed(): Promise<void> {
    return this.loadingPromise ?? Promise.resolve();
  }

  closeHub(): void {
    this.opts.onModalOpenChange?.(false);
    this.commit({
      modalOpen: false,
      modal: { kind: 'none' },
      openWorkflowMenuId: null,
    });
  }

  toggleHub(): void {
    if (this.raw.modalOpen) this.closeHub();
    else this.openHub();
  }

  closeModal(): void {
    this.commit({ modal: { kind: 'none' }, error: null });
  }

  openWorkflow(workflowId: string): void {
    this.closeHub();
    this.opts.navigateTo?.(`/workflow/${encodeURIComponent(workflowId)}`);
  }

  openWorkflowInNewTab(workflowId: string): void {
    const path = `/workflow/${encodeURIComponent(workflowId)}`;
    if (this.opts.openInNewTab) {
      this.opts.openInNewTab(path);
    } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(path, '_blank', 'noopener,noreferrer');
    }
    this.commit({ openWorkflowMenuId: null });
  }

  focusWorkflowOnMap(workflowId: string): void {
    const nextPrefs =
      this.snapshot.resolvedStageMode === 'list'
        ? this.updatePrefs({ stageMode: 'split' })
        : this.raw.prefs;
    this.commit({
      selectedNodeId: workflowId,
      openWorkflowMenuId: null,
      prefs: nextPrefs,
    });
  }

  openBulkOrganizer(): void {
    this.commit({ modal: { kind: 'bulk-organizer' }, error: null, openWorkflowMenuId: null });
  }

  openSmartGroupModal(editing?: SmartGroup): void {
    this.commit({ modal: { kind: 'smart-group', editing }, error: null, openWorkflowMenuId: null });
  }

  openTrash(): void {
    this.commit({ modal: { kind: 'trash' }, error: null, openWorkflowMenuId: null });
  }

  openTagsModal(workflow: WorkflowSummary): void {
    this.commit({ modal: { kind: 'edit-tags', workflow }, error: null, openWorkflowMenuId: null });
  }

  requestDeleteFolder(folder: ManagedFolder): void {
    const childCount = this.raw.folders.filter((f) => f.parentId === folder.id).length;
    const workflowCount = this.raw.assignments.filter((a) => a.folderId === folder.id).length;
    this.commit({
      error: null,
      openWorkflowMenuId: null,
      modal: { kind: 'delete-folder', folder, childCount, workflowCount },
    });
  }

  requestDeleteWorkflow(workflow: WorkflowSummary): void {
    if (!workflow.isArchived) {
      this.commit({
        openWorkflowMenuId: null,
        error: 'Only archived workflows can be deleted',
      });
      return;
    }
    this.commit({
      openWorkflowMenuId: null,
      error: null,
      modal: { kind: 'delete-workflow', workflow },
    });
  }

  /**
   * A call during a refresh makes it run once more, because the running one may have read the older state.
   * `opening`: the Command Hub opens with this refresh, before the open state is committed.
   */
  async refreshData(opening = false): Promise<void> {
    if (this.loadingPromise) {
      this.loadAgain = true;
      return this.loadingPromise;
    }

    this.loadingPromise = (async () => {
      try {
        let loaded: boolean;
        let readFrom: number;
        do {
          this.loadAgain = false;
          readFrom = Date.now();
          loaded = await this.loadOnce(opening || this.raw.modalOpen);
        } while (this.loadAgain);
        if (loaded) this.opts.onRefreshed?.(readFrom);
      } finally {
        this.loadingPromise = null;
      }
    })();

    return this.loadingPromise;
  }

  private async loadOnce(hubOpen: boolean): Promise<boolean> {
    this.commit({ loading: true, error: null });
    try {
      let readAfter = this.mutationsDone;
      const [firstBoot, tags, mcpEnabled] = await Promise.all([
        this.opts.folderService.bootstrap(),
        this.opts.n8nHost.listTags(),
        hubOpen && this.opts.n8nHost.getMcpEnabled
          ? this.opts.n8nHost.getMcpEnabled().catch(() => false)
          : Promise.resolve(this.raw.mcpEnabled),
      ]);
      const workflows = await this.opts.n8nHost.listWorkflows(tags);
      let dependenciesByWorkflow: WorkflowDependenciesMap = {};
      let dependencyError: string | null = null;
      try {
        dependenciesByWorkflow = await this.opts.n8nHost.getWorkflowDependencies(
          workflows.map((w) => w.id),
        );
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 401) {
          throw err;
        }
        if (status !== 404) {
          dependencyError =
            err instanceof Error ? err.message : 'Unable to load workflow dependencies';
        }
      }
      // The workflows can take seconds. Somebody who changed a folder meanwhile must not see the change undone.
      let boot = firstBoot;
      while (readAfter !== this.mutationsDone) {
        readAfter = this.mutationsDone;
        boot = await this.opts.folderService.bootstrap();
      }
      this.commit({
        loading: false,
        // Without one, the message of an action that failed meanwhile stays
        ...(dependencyError !== null && { error: dependencyError }),
        loadError: null,
        folders: boot.folders,
        deletedFolders: boot.deletedFolders ?? [], // an older Folder Service sends none
        assignments: boot.assignments,
        pins: boot.pins,
        smartGroups: boot.smartGroups,
        tags,
        workflows,
        dependenciesByWorkflow,
        mcpEnabled,
      });
      void this.loadCredentials();
      return true;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        this.commit({
          loading: false,
          error: null,
          loadError: 'n8n says that you are not signed in. Sign in again.',
        });
      } else {
        const error = err instanceof Error ? err.message : 'Unable to reach Folder Service';
        this.commit({ loading: false, error, loadError: error });
      }
      return false;
    }
  }

  /**
   * The credentials, with the kind of system each is for. Not awaited by a refresh: the first time, it reads n8n's
   * node type list (about 17 MB of JSON), which took seconds before any workflow showed.
   */
  private async loadCredentials(): Promise<void> {
    if (this.credentialsLoading || !this.raw.modalOpen || !this.opts.n8nHost.getCredentialAssets) return;
    this.credentialsLoading = true;
    try {
      this.commit({ credentialsById: await this.opts.n8nHost.getCredentialAssets().catch(() => ({})) });
    } finally {
      this.credentialsLoading = false;
    }
  }

  private async resolveTagIdsByName(tagNames: string[]): Promise<string[]> {
    const existingByName = new Map(this.raw.tags.map((t) => [t.name.toLowerCase(), t]));
    const ids: string[] = [];
    for (const rawName of tagNames) {
      const name = rawName.trim();
      if (!name) continue;
      let tag = existingByName.get(name.toLowerCase());
      if (!tag) {
        tag = await this.opts.n8nHost.createTag(name);
        existingByName.set(name.toLowerCase(), tag);
      }
      ids.push(tag.id);
    }
    return ids;
  }

  createFolder(name: string, parentId: string | null): Promise<boolean> {
    return this.runMutation('createFolder', async () => {
      const created = await this.opts.folderService.createFolder({ name, parentId });
      const expanded = new Set(this.raw.prefs.expandedFolderIds);
      if (parentId) expanded.add(parentId);
      const nextPrefs = this.updatePrefs({ expandedFolderIds: Array.from(expanded) });
      this.commit({
        folders: [...this.raw.folders, created],
        prefs: nextPrefs,
      });
    });
  }

  renameFolder(folderId: string, name: string): Promise<boolean> {
    return this.runMutation('renameFolder', async () => {
      const updated = await this.opts.folderService.updateFolder(folderId, { name });
      this.commit({
        folders: this.raw.folders.map((f) => (f.id === folderId ? updated : f)),
      });
    });
  }

  reorderFolder(
    folderId: string,
    targetParentId: string | null,
    orderedSiblingIds: string[],
  ): Promise<boolean> {
    return this.runMutation('reorderFolder', async () => {
      const folders = await this.opts.folderService.reorderFolders({
        folderId,
        targetParentId,
        orderedSiblingIds,
      });
      let nextPrefs = this.raw.prefs;
      if (targetParentId) {
        const expanded = new Set(this.raw.prefs.expandedFolderIds);
        if (!expanded.has(targetParentId)) {
          expanded.add(targetParentId);
          nextPrefs = this.updatePrefs({ expandedFolderIds: Array.from(expanded) });
        }
      }
      this.commit({ folders, prefs: nextPrefs });
    });
  }

  confirmDeleteFolder(folderId: string): Promise<boolean> {
    return this.runMutation('confirmDeleteFolder', async () => {
      await this.opts.folderService.deleteFolder(folderId);
      const boot = await this.opts.folderService.bootstrap();
      const nextView =
        this.raw.activeView.kind === 'folder' && this.raw.activeView.folderId === folderId
          ? ({ kind: 'all' } as const)
          : this.raw.activeView;
      this.commit({
        folders: boot.folders,
        deletedFolders: boot.deletedFolders ?? [],
        assignments: boot.assignments,
        pins: boot.pins,
        activeView: nextView,
        modal: { kind: 'none' },
      });
    });
  }

  restoreFolder(folderId: string): Promise<boolean> {
    return this.runMutation('restoreFolder', async () => {
      let refused: unknown = null;
      await this.opts.folderService.restoreFolder(folderId).catch((err: unknown) => (refused = err));
      // Also read after a refusal: a colleague may have restored it already
      const boot = await this.opts.folderService.bootstrap().catch((err: unknown) => {
        throw refused ?? err;
      });
      const expanded = new Set(this.raw.prefs.expandedFolderIds);
      for (const above of getFolderAncestors(folderId, boot.folders)) {
        if (above.id !== folderId) expanded.add(above.id);
      }
      this.commit({
        folders: boot.folders,
        deletedFolders: boot.deletedFolders ?? [],
        assignments: boot.assignments,
        pins: boot.pins,
        prefs: this.updatePrefs({ expandedFolderIds: Array.from(expanded) }),
      });
      if (refused) throw refused;
      if (this.raw.loadError !== null && !this.raw.loading) void this.refreshData(); // the service answers again
    });
  }

  assignWorkflow(workflowId: string, folderId: string | null): Promise<boolean> {
    return this.runMutation('assignWorkflow', async () => {
      const res = await this.opts.folderService.assignWorkflow(workflowId, folderId);
      const filtered = this.raw.assignments.filter((a) => a.workflowId !== workflowId);
      this.commit({
        assignments: res.assignment ? [...filtered, res.assignment] : filtered,
      });
    });
  }

  togglePin(targetType: 'folder' | 'workflow', targetId: string): Promise<boolean> {
    return this.runMutation('togglePin', async () => {
      const existing = this.raw.pins.find(
        (p) => p.targetType === targetType && p.targetId === targetId,
      );
      if (existing) {
        await this.opts.folderService.deletePin(existing.id);
        this.commit({ pins: this.raw.pins.filter((p) => p.id !== existing.id) });
      } else {
        const created = await this.opts.folderService.createPin({ targetType, targetId });
        this.commit({ pins: [...this.raw.pins, created] });
      }
    });
  }

  createWorkflow(): Promise<boolean> {
    return this.runMutation('createWorkflow', async () => {
      let name: string | undefined;
      let tagIds: string[] = [];
      let targetFolderId: string | null = null;

      if (this.raw.activeView.kind === 'folder') {
        targetFolderId = this.raw.activeView.folderId;
      } else if (this.raw.activeView.kind === 'smart-group') {
        const sg = this.snapshot.activeSmartGroup;
        if (sg) {
          const prefill = deriveWorkflowPrefillFromRule(sg.rule);
          if (prefill.namePrefix) {
            name = `${prefill.namePrefix}workflow_${Date.now().toString(36)}`;
          }
          if (prefill.tagNames.length > 0) {
            tagIds = await this.resolveTagIdsByName(prefill.tagNames);
          }
        }
      }

      const created = await this.opts.n8nHost.createWorkflow({ name, tagIds });
      if (targetFolderId) {
        await this.opts.folderService.assignWorkflow(created.id, targetFolderId);
      }
      await this.refreshData();
      this.openWorkflow(created.id);
    });
  }

  togglePublish(workflow: WorkflowSummary): Promise<boolean> {
    if (this.raw.openWorkflowMenuId !== null) this.commit({ openWorkflowMenuId: null });
    return this.runMutation('togglePublish', async () => {
      await this.opts.n8nHost.togglePublish(workflow, !workflow.active);
      await this.refreshData();
    });
  }

  toggleMcpAccess(workflow: WorkflowSummary): Promise<boolean> {
    if (this.raw.openWorkflowMenuId !== null) this.commit({ openWorkflowMenuId: null });
    return this.runMutation('toggleMcpAccess', async () => {
      if (!this.opts.n8nHost.setWorkflowMcpAccess) {
        throw new Error('MCP access toggle is not supported');
      }
      await this.opts.n8nHost.setWorkflowMcpAccess(
        workflow.id,
        !workflow.availableInMCP,
        workflow.checksum,
      );
      await this.refreshData();
    });
  }

  renameWorkflow(workflow: WorkflowSummary, name: string): Promise<boolean> {
    if (!name.trim()) return Promise.resolve(false);
    return this.runMutation('renameWorkflow', async () => {
      await this.opts.n8nHost.renameWorkflow(workflow.id, name, workflow.checksum);
      await this.refreshData();
    });
  }

  duplicateWorkflow(workflowId: string): Promise<boolean> {
    if (this.raw.openWorkflowMenuId !== null) this.commit({ openWorkflowMenuId: null });
    return this.runMutation('duplicateWorkflow', async () => {
      const sourceFolderId = this.snapshot.assignmentsByWorkflow.get(workflowId) ?? null;
      const targetFolderId =
        sourceFolderId ??
        (this.raw.activeView.kind === 'folder' ? this.raw.activeView.folderId : null);
      const created = await this.opts.n8nHost.duplicateWorkflow(workflowId);
      if (targetFolderId) {
        await this.opts.folderService.assignWorkflow(created.id, targetFolderId);
      }
      await this.refreshData();
    });
  }

  archiveToggle(workflow: WorkflowSummary): Promise<boolean> {
    if (this.raw.openWorkflowMenuId !== null) this.commit({ openWorkflowMenuId: null });
    return this.runMutation('archiveToggle', async () => {
      if (workflow.isArchived) {
        await this.opts.n8nHost.unarchiveWorkflow(workflow.id);
      } else {
        await this.opts.n8nHost.archiveWorkflow(workflow);
      }
      await this.refreshData();
    });
  }

  deleteWorkflow(workflow: WorkflowSummary): Promise<boolean> {
    if (!workflow.isArchived) {
      this.commit({
        openWorkflowMenuId: null,
        error: 'Only archived workflows can be deleted',
      });
      return Promise.resolve(false);
    }
    return this.runMutation('deleteWorkflow', async () => {
      await this.opts.n8nHost.deleteWorkflow(workflow);
      await this.opts.folderService.deleteAssignment(workflow.id);
      this.commit({
        modal: { kind: 'none' },
        openWorkflowMenuId: null,
      });
      await this.refreshData();
    });
  }

  reconcileOrphans(candidateIds: string[]): Promise<boolean> {
    return this.runMutation('reconcileOrphans', async () => {
      const res = await this.opts.folderService.reconcile(candidateIds);
      if (res.removedWorkflowIds.length > 0) {
        const removed = new Set(res.removedWorkflowIds);
        this.commit({
          assignments: this.raw.assignments.filter((a) => !removed.has(a.workflowId)),
          pins: this.raw.pins.filter(
            (p) => !(p.targetType === 'workflow' && removed.has(p.targetId)),
          ),
        });
      }
    });
  }

  saveSmartGroup(name: string, rule: SmartGroupRule, existingId?: string): Promise<boolean> {
    return this.runMutation('saveSmartGroup', async () => {
      if (existingId) {
        const updated = await this.opts.folderService.updateSmartGroup(existingId, { name, rule });
        this.commit({
          smartGroups: this.raw.smartGroups.map((g) => (g.id === existingId ? updated : g)),
          modal: { kind: 'none' },
        });
      } else {
        const created = await this.opts.folderService.createSmartGroup({ name, rule });
        this.commit({
          smartGroups: [...this.raw.smartGroups, created],
          modal: { kind: 'none' },
        });
      }
    });
  }

  deleteSmartGroup(id: string): Promise<boolean> {
    return this.runMutation('deleteSmartGroup', async () => {
      await this.opts.folderService.deleteSmartGroup(id);
      const nextView =
        this.raw.activeView.kind === 'smart-group' && this.raw.activeView.groupId === id
          ? ({ kind: 'all' } as const)
          : this.raw.activeView;
      this.commit({
        smartGroups: this.raw.smartGroups.filter((g) => g.id !== id),
        activeView: nextView,
        modal: { kind: 'none' },
      });
    });
  }

  bulkMove(workflowIds: string[], folderId: string | null): Promise<boolean> {
    return this.runMutation('bulkMove', async () => {
      await this.opts.folderService.bulkAssign(workflowIds, folderId);
      const boot = await this.opts.folderService.bootstrap();
      this.commit({
        assignments: boot.assignments,
        modal: { kind: 'none' },
      });
    });
  }

  bulkArchive(workflowIds: string[], archive: boolean): Promise<boolean> {
    return this.runMutation('bulkArchive', async () => {
      const byId = this.snapshot.workflowsById;
      for (const id of workflowIds) {
        const wf = byId.get(id);
        if (!wf) continue;
        if (archive && !wf.isArchived) await this.opts.n8nHost.archiveWorkflow(wf);
        if (!archive && wf.isArchived) await this.opts.n8nHost.unarchiveWorkflow(wf.id);
      }
      this.commit({ modal: { kind: 'none' } });
      await this.refreshData();
    });
  }

  bulkAddTag(workflowIds: string[], tagName: string): Promise<boolean> {
    return this.runMutation('bulkAddTag', async () => {
      const [tagId] = await this.resolveTagIdsByName([tagName]);
      if (!tagId) return;
      const byId = this.snapshot.workflowsById;
      for (const id of workflowIds) {
        const wf = byId.get(id);
        if (!wf) continue;
        const nextIds = Array.from(new Set([...wf.tags.map((t) => t.id), tagId]));
        await this.opts.n8nHost.setWorkflowTags(wf.id, nextIds);
      }
      this.commit({ modal: { kind: 'none' } });
      await this.refreshData();
    });
  }

  saveWorkflowTags(workflow: WorkflowSummary, tagNames: string[]): Promise<boolean> {
    return this.runMutation('saveWorkflowTags', async () => {
      const ids = await this.resolveTagIdsByName(tagNames);
      await this.opts.n8nHost.setWorkflowTags(workflow.id, ids);
      this.commit({ modal: { kind: 'none' } });
      await this.refreshData();
    });
  }
}
