import { useMemo, useState } from 'preact/hooks';
import {
  BUILTIN_SMART_GROUPS,
  buildFolderRelationGraph,
  evaluateSmartGroup,
  type ManagedFolder,
  type SmartGroup,
  type WorkflowSummary,
} from '@n8n-fm/shared';
import type { ActiveFolderView, StageViewMode } from '../host/prefs.js';
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  Copy,
  Crosshair,
  Folder,
  GripVertical,
  Layers,
  Pencil,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  X,
} from './Icons.js';
import { IsometricRelationMap } from './IsometricRelationMap.js';
import { buildFolderPathLabel, type PluginState } from './state.js';

export interface FolderViewActions {
  onSelectView: (view: ActiveFolderView) => void;
  onCreateWorkflow: () => Promise<void>;
  onOpenWorkflow: (workflowId: string) => void;
  onAssignWorkflow: (workflowId: string, folderId: string | null) => Promise<void>;
  onTogglePublish: (workflow: WorkflowSummary) => Promise<void>;
  onRenameWorkflow: (workflow: WorkflowSummary, name: string) => Promise<void>;
  onDuplicateWorkflow: (workflowId: string) => Promise<void>;
  onArchiveToggle: (workflow: WorkflowSummary) => Promise<void>;
  onDeleteWorkflow: (workflow: WorkflowSummary) => Promise<void>;
  onTogglePinWorkflow: (workflowId: string) => Promise<void>;
  onOpenBulkOrganizer: () => void;
  onOpenTagsModal: (workflow: WorkflowSummary) => void;
  onToggleShowArchived: () => void;
  onChangeSort: (sortBy: 'updatedAt' | 'name') => void;
  onChangeStageMode: (mode: StageViewMode) => void;
  onSelectNode: (nodeId: string | null) => void;
  onToggleDataTables: () => void;
  onToggleCredentials: () => void;
  onReconcileOrphans: (candidateIds: string[]) => Promise<void>;
  onCloseHub: () => void;
}

function getFolderAncestors(folderId: string, foldersById: Map<string, ManagedFolder>): ManagedFolder[] {
  const trail: ManagedFolder[] = [];
  const seen = new Set<string>();
  let cur: string | null | undefined = folderId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const folder = foldersById.get(cur);
    if (!folder) break;
    trail.unshift(folder);
    cur = folder.parentId;
  }
  return trail;
}

export function EmbeddedFolderView({
  state,
  actions,
}: {
  state: PluginState;
  actions: FolderViewActions;
}) {
  const [search, setSearch] = useState('');
  const [renamingWfId, setRenamingWfId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const assignmentsByWf = useMemo(
    () => new Map(state.assignments.map((a) => [a.workflowId, a.folderId])),
    [state.assignments],
  );
  const workflowsById = useMemo(
    () => new Map(state.workflows.map((w) => [w.id, w])),
    [state.workflows],
  );
  const orphanIds = state.assignments
    .filter((a) => !workflowsById.has(a.workflowId))
    .map((a) => a.workflowId);

  const allSmartGroups: SmartGroup[] = [...BUILTIN_SMART_GROUPS, ...state.smartGroups];
  const foldersById = useMemo(
    () => new Map(state.folders.map((f) => [f.id, f])),
    [state.folders],
  );
  const pinnedWfIds = useMemo(
    () => new Set(state.pins.filter((p) => p.targetType === 'workflow').map((p) => p.targetId)),
    [state.pins],
  );

  let title = 'All Workflows';
  let activeSmartGroup: SmartGroup | undefined;
  let activeFolder: ManagedFolder | undefined;

  if (state.activeView.kind === 'unassigned') {
    title = 'Unassigned Workflows';
  } else if (state.activeView.kind === 'folder') {
    activeFolder = foldersById.get(state.activeView.folderId);
    title = activeFolder
      ? buildFolderPathLabel(activeFolder.id, state.folders)
      : 'Managed Folder';
  } else if (state.activeView.kind === 'smart-group') {
    const groupId = state.activeView.groupId;
    activeSmartGroup = allSmartGroups.find((g) => g.id === groupId);
    title = activeSmartGroup ? `Smart Group: ${activeSmartGroup.name}` : 'Smart Group';
  }

  const forceIncludeArchived = activeSmartGroup?.rule.status === 'archived';

  const filtered = useMemo(() => {
    return state.workflows
      .filter((wf) => {
        if (state.activeView.kind === 'unassigned') {
          if (assignmentsByWf.has(wf.id)) return false;
        } else if (state.activeView.kind === 'folder') {
          if (assignmentsByWf.get(wf.id) !== state.activeView.folderId) return false;
        } else if (activeSmartGroup) {
          if (!evaluateSmartGroup(activeSmartGroup.rule, wf)) return false;
        }

        if (!forceIncludeArchived && !state.prefs.showArchived && wf.isArchived) {
          return false;
        }

        const q = search.trim().toLowerCase();
        if (q && !wf.name.toLowerCase().includes(q) && !wf.id.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (state.prefs.sortBy === 'name') {
          return a.name.localeCompare(b.name);
        }
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [state.workflows, state.activeView, state.prefs.showArchived, state.prefs.sortBy, assignmentsByWf, activeSmartGroup, forceIncludeArchived, search]);

  const relationGraph = useMemo(
    () =>
      buildFolderRelationGraph({
        visibleWorkflows: filtered,
        allWorkflows: state.workflows,
        dependenciesByWorkflow: state.dependenciesByWorkflow,
        folders: state.folders,
        assignments: state.assignments,
        includeDataTables: state.showDataTables,
        includeCredentials: state.showCredentials,
      }),
    [
      filtered,
      state.workflows,
      state.dependenciesByWorkflow,
      state.folders,
      state.assignments,
      state.showDataTables,
      state.showCredentials,
    ],
  );

  // Total available Data Table / Credential deps for current scope toggle badges
  const scopeResourceCounts = useMemo(() => {
    const dtIds = new Set<string>();
    const credIds = new Set<string>();
    for (const wf of filtered) {
      for (const dep of state.dependenciesByWorkflow[wf.id]?.dependencies ?? []) {
        if (dep.type === 'dataTableId') dtIds.add(dep.id);
        else if (dep.type === 'credentialId') credIds.add(dep.id);
      }
    }
    return { dataTables: dtIds.size, credentials: credIds.size };
  }, [filtered, state.dependenciesByWorkflow]);

  // Direct subfolders when viewing a Managed Folder or root folders on "All Workflows"
  const childFolders = useMemo(() => {
    if (state.activeView.kind === 'folder') {
      const folderId = state.activeView.folderId;
      return state.folders.filter((f) => f.parentId === folderId);
    }
    if (state.activeView.kind === 'all') {
      return state.folders.filter((f) => f.parentId === null);
    }
    return [];
  }, [state.activeView, state.folders]);

  const stageMode = state.prefs.stageMode;
  const resolvedStageMode: 'split' | 'list' | 'map' =
    stageMode === 'auto'
      ? relationGraph.hasWorkflowRelations
        ? 'split'
        : 'list'
      : stageMode;

  const breadcrumbs: Array<{ label: string; view?: ActiveFolderView; current?: boolean }> = [
    { label: 'All Workflows', view: { kind: 'all' } },
  ];
  if (state.activeView.kind === 'unassigned') {
    breadcrumbs.push({ label: 'Unassigned', current: true });
  } else if (state.activeView.kind === 'smart-group') {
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

  return (
    <div class="fm-view-container" data-testid="fm-embedded-view">
      {/* Top Breadcrumb & Primary Toolbar */}
      <div class="fm-breadcrumb-bar">
        <div class="fm-breadcrumbs" data-testid="fm-breadcrumb">
          {breadcrumbs.map((crumb, idx) => (
            <span
              key={`${crumb.label}-${idx}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                minWidth: crumb.current ? 'auto' : 0,
                flexShrink: crumb.current ? 0 : 1,
              }}
            >
              {idx > 0 && (
                <span class="fm-crumb-sep">
                  <ChevronRight size={13} />
                </span>
              )}
              <button
                type="button"
                class={`fm-crumb-btn ${crumb.current ? 'is-current' : ''}`}
                data-testid={crumb.current ? 'fm-view-title' : undefined}
                title={crumb.current ? title : crumb.label}
                onClick={() => {
                  if (crumb.view) actions.onSelectView(crumb.view);
                }}
              >
                {idx === 0 ? (
                  <Layers size={13} />
                ) : activeSmartGroup ? (
                  <Sparkles size={13} />
                ) : (
                  <Folder size={13} />
                )}
                <span>{crumb.label}</span>
              </button>
            </span>
          ))}
          <span class="fm-count-badge">{filtered.length}</span>
        </div>

        <div class="fm-header-controls">
          <label class="fm-search-box">
            <Search size={13} />
            <input
              class="fm-search-input"
              placeholder="Search workflows..."
              data-testid="fm-search-input"
              value={search}
              onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            />
          </label>

          <button
            type="button"
            class="fm-btn"
            data-testid="fm-open-bulk-organizer"
            onClick={actions.onOpenBulkOrganizer}
          >
            <SlidersHorizontal size={13} />
            <span>Bulk</span>
          </button>

          <button
            type="button"
            class="fm-btn fm-btn-primary"
            data-testid="fm-create-workflow-btn"
            onClick={() => void actions.onCreateWorkflow()}
          >
            <Plus size={13} />
            <span>New Workflow</span>
          </button>

          <button
            type="button"
            class="fm-icon-btn"
            data-testid="fm-hub-close"
            aria-label="Close Folder Manager"
            onClick={actions.onCloseHub}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Subfolder Pills + Sort/Archive + Split/List/Map Mode Switcher */}
      <div class="fm-subbar">
        <div class="fm-pill-row">
          {childFolders.map((cf) => (
            <button
              key={cf.id}
              type="button"
              class="fm-subfolder-pill"
              data-testid={`fm-subfolder-pill-${cf.name}`}
              onClick={() => actions.onSelectView({ kind: 'folder', folderId: cf.id })}
            >
              <Folder size={12} />
              <span>{cf.name}</span>
            </button>
          ))}
        </div>

        <div class="fm-toolbar-actions">
          <select
            class="fm-select"
            style={{ width: '122px', height: '26px' }}
            value={state.prefs.sortBy}
            onChange={(e) =>
              actions.onChangeSort((e.target as HTMLSelectElement).value as 'updatedAt' | 'name')
            }
          >
            <option value="updatedAt">Sort: Updated</option>
            <option value="name">Sort: Name</option>
          </select>

          {!forceIncludeArchived && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '11.5px',
                color: 'var(--ink-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={state.prefs.showArchived}
                onChange={actions.onToggleShowArchived}
              />
              Archived
            </label>
          )}

          <div class="fm-segment-control" role="group" aria-label="Stage view mode">
            {(['auto', 'split', 'map', 'list'] as const).map((m) => (
              <button
                key={m}
                type="button"
                class={`fm-segment-btn ${stageMode === m ? 'is-active' : ''}`}
                data-testid={`fm-stage-mode-${m}`}
                onClick={() => actions.onChangeStageMode(m)}
              >
                {m === 'auto' ? 'Auto' : m === 'split' ? 'Split' : m === 'map' ? '2.5D Map' : 'List'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {orphanIds.length > 0 && (
        <div class="fm-banner">
          <span>
            {orphanIds.length} folder assignment(s) reference workflows no longer listed in n8n.
          </span>
          <button
            type="button"
            class="fm-btn fm-btn-sm"
            onClick={() => void actions.onReconcileOrphans(orphanIds)}
          >
            Clean up orphans
          </button>
        </div>
      )}

      {/* 2.5D Isometric Stage (Auto-opens in Split mode when workflow relations exist) */}
      {(resolvedStageMode === 'split' || resolvedStageMode === 'map') && (
        <IsometricRelationMap
          graph={relationGraph}
          selectedNodeId={state.selectedNodeId}
          onSelectNode={actions.onSelectNode}
          onOpenWorkflow={actions.onOpenWorkflow}
          showDataTables={state.showDataTables}
          showCredentials={state.showCredentials}
          onToggleDataTables={actions.onToggleDataTables}
          onToggleCredentials={actions.onToggleCredentials}
          dataTableCount={scopeResourceCounts.dataTables}
          credentialCount={scopeResourceCounts.credentials}
          mode={resolvedStageMode}
        />
      )}

      {/* Scannable Workflow List (visible in Split and List modes) */}
      {resolvedStageMode !== 'map' && (
        <div class="fm-list-section">
          <div class="fm-list-header">
            <span></span>
            <span>Workflow</span>
            <span>Relations</span>
            <span>Tags</span>
            <span>Folder</span>
            <span>Status</span>
            <span style={{ textAlign: 'right' }}>Actions</span>
          </div>

          <div class="fm-table-card">
            {filtered.length === 0 ? (
              <div class="fm-empty">
                No workflows match this view yet. Drag workflows onto a folder or click{' '}
                <strong>New Workflow</strong>.
              </div>
            ) : (
              filtered.map((wf) => {
                const currentFolderId = assignmentsByWf.get(wf.id) ?? '';
                const isPinned = pinnedWfIds.has(wf.id);
                const rel = relationGraph.workflowRelationCounts[wf.id];
                const isSelected = state.selectedNodeId === wf.id;

                return (
                  <div
                    key={wf.id}
                    class={`fm-wf-row ${isSelected ? 'is-selected' : ''}`}
                    data-testid={`fm-wf-row-${wf.name}`}
                    draggable
                    onClick={() => actions.onSelectNode(wf.id)}
                    onDragStart={(e) => {
                      e.dataTransfer?.setData('application/x-n8n-fm-workflow', wf.id);
                      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                    }}
                  >
                    <span class="fm-drag-handle" title="Drag onto a folder in the sidebar">
                      <GripVertical size={13} />
                    </span>

                    <div class="fm-wf-name-cell">
                      <span
                        class={`fm-status-dot ${
                          wf.isArchived ? 'dot-paused' : wf.active ? 'dot-healthy' : 'dot-idle'
                        }`}
                      />
                      {renamingWfId === wf.id ? (
                        <div style={{ display: 'flex', gap: '4px', flex: 1 }}>
                          <input
                            class="fm-input"
                            value={renameText}
                            onClick={(e) => e.stopPropagation()}
                            onInput={(e) => setRenameText((e.target as HTMLInputElement).value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                void actions.onRenameWorkflow(wf, renameText).then(() => setRenamingWfId(null));
                              }
                              if (e.key === 'Escape') setRenamingWfId(null);
                            }}
                            autoFocus
                          />
                          <button
                            type="button"
                            class="fm-btn fm-btn-sm fm-btn-primary"
                            onClick={(e) => {
                              e.stopPropagation();
                              void actions.onRenameWorkflow(wf, renameText).then(() => setRenamingWfId(null));
                            }}
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          class="fm-wf-link"
                          data-testid={`fm-open-wf-${wf.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            actions.onOpenWorkflow(wf.id);
                          }}
                        >
                          {wf.name}
                        </button>
                      )}
                    </div>

                    <div class="fm-rel-badges">
                      {rel && rel.callers > 0 && (
                        <span class="fm-rel-badge" title={`${rel.callers} upstream caller(s)`}>
                          {rel.callers} in
                        </span>
                      )}
                      {rel && rel.callees > 0 && (
                        <span class="fm-rel-badge" title={`${rel.callees} downstream call(s)`}>
                          {rel.callees} out
                        </span>
                      )}
                      {rel && rel.dataTables > 0 && (
                        <span class="fm-rel-badge is-err" title={`${rel.dataTables} data table(s)`}>
                          {rel.dataTables} tbl
                        </span>
                      )}
                      {(!rel || rel.total === 0) && (
                        <span style={{ color: 'var(--ink-icon)', fontSize: '11px' }}>—</span>
                      )}
                    </div>

                    <div class="fm-tag-cell" onClick={(e) => e.stopPropagation()}>
                      {wf.tags.map((t) => (
                        <span key={t.id} class="fm-tag-pill">
                          {t.name}
                        </span>
                      ))}
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="Edit tags"
                        aria-label={`Edit tags for ${wf.name}`}
                        onClick={() => actions.onOpenTagsModal(wf)}
                      >
                        <Tag size={12} />
                      </button>
                    </div>

                    <select
                      class="fm-select"
                      data-testid={`fm-move-select-${wf.name}`}
                      value={currentFolderId}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const nextVal = (e.target as HTMLSelectElement).value;
                        void actions.onAssignWorkflow(wf.id, nextVal || null);
                      }}
                    >
                      <option value="">Unassigned</option>
                      {state.folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {buildFolderPathLabel(f.id, state.folders)}
                        </option>
                      ))}
                    </select>

                    <div onClick={(e) => e.stopPropagation()}>
                      {wf.isArchived ? (
                        <span class="fm-status-pill is-archived">Archived</span>
                      ) : (
                        <button
                          type="button"
                          class={`fm-status-pill ${wf.active ? 'is-active' : ''}`}
                          data-testid={`fm-publish-toggle-${wf.name}`}
                          onClick={() => void actions.onTogglePublish(wf)}
                        >
                          {wf.active ? 'Published' : 'Draft'}
                        </button>
                      )}
                    </div>

                    <div class="fm-wf-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="Focus on 2.5D map"
                        aria-label={`Focus ${wf.name} on map`}
                        onClick={() => actions.onSelectNode(wf.id)}
                      >
                        <Crosshair size={13} />
                      </button>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title={isPinned ? 'Unpin workflow' : 'Pin workflow'}
                        aria-label={isPinned ? `Unpin ${wf.name}` : `Pin ${wf.name}`}
                        data-testid={`fm-pin-wf-btn-${wf.name}`}
                        onClick={() => void actions.onTogglePinWorkflow(wf.id)}
                      >
                        <Pin size={13} style={isPinned ? { color: 'var(--accent)' } : undefined} />
                      </button>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="Rename"
                        aria-label={`Rename ${wf.name}`}
                        onClick={() => {
                          setRenamingWfId(wf.id);
                          setRenameText(wf.name);
                        }}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="Duplicate"
                        aria-label={`Duplicate ${wf.name}`}
                        onClick={() => void actions.onDuplicateWorkflow(wf.id)}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title={wf.isArchived ? 'Unarchive' : 'Archive'}
                        aria-label={wf.isArchived ? `Unarchive ${wf.name}` : `Archive ${wf.name}`}
                        onClick={() => void actions.onArchiveToggle(wf)}
                      >
                        {wf.isArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                      </button>
                      {confirmDeleteId === wf.id ? (
                        <button
                          type="button"
                          class="fm-btn fm-btn-sm fm-btn-danger"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void actions.onDeleteWorkflow(wf);
                          }}
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          class="fm-icon-btn"
                          title="Delete permanently"
                          aria-label={`Delete ${wf.name}`}
                          onClick={() => setConfirmDeleteId(wf.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
