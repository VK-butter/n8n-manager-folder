import { useState } from 'preact/hooks';
import {
  BUILTIN_SMART_GROUPS,
  evaluateSmartGroup,
  type ManagedFolder,
  type SmartGroup,
  type WorkflowSummary,
} from '@n8n-fm/shared';
import { buildFolderPathLabel, type PluginState } from './state.js';

export interface FolderViewActions {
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
  onReconcileOrphans: (candidateIds: string[]) => Promise<void>;
  onCloseView: () => void;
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

  if (!state.activeView) return null;

  const assignmentsByWf = new Map(state.assignments.map((a) => [a.workflowId, a.folderId]));
  const workflowsById = new Map(state.workflows.map((w) => [w.id, w]));
  const orphanIds = state.assignments
    .filter((a) => !workflowsById.has(a.workflowId))
    .map((a) => a.workflowId);

  const allSmartGroups: SmartGroup[] = [...BUILTIN_SMART_GROUPS, ...state.smartGroups];
  const foldersById = new Map(state.folders.map((f) => [f.id, f]));
  const pinnedWfIds = new Set(
    state.pins.filter((p) => p.targetType === 'workflow').map((p) => p.targetId)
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

  const filtered = state.workflows
    .filter((wf) => {
      if (state.activeView?.kind === 'unassigned') {
        if (assignmentsByWf.has(wf.id)) return false;
      } else if (state.activeView?.kind === 'folder') {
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

  return (
    <div class="fm-view-container" data-testid="fm-embedded-view">
      <div class="fm-view-header">
        <h2 class="fm-view-title" data-testid="fm-view-title">
          <span>{activeSmartGroup ? '✦' : '📁'}</span>
          <span>{title}</span>
          <span class="fm-count-badge">{filtered.length}</span>
        </h2>

        <div class="fm-toolbar">
          <input
            class="fm-input"
            style={{ width: '210px' }}
            placeholder="Search workflows..."
            data-testid="fm-search-input"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
          />
          <select
            class="fm-select"
            style={{ width: '130px' }}
            value={state.prefs.sortBy}
            onChange={(e) =>
              actions.onChangeSort((e.target as HTMLSelectElement).value as 'updatedAt' | 'name')
            }
          >
            <option value="updatedAt">Sort: Updated</option>
            <option value="name">Sort: Name</option>
          </select>
          {!forceIncludeArchived && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
              <input
                type="checkbox"
                checked={state.prefs.showArchived}
                onChange={actions.onToggleShowArchived}
              />
              Show Archived
            </label>
          )}
          <button
            type="button"
            class="fm-btn"
            data-testid="fm-open-bulk-organizer"
            onClick={actions.onOpenBulkOrganizer}
          >
            Bulk Organize
          </button>
          <button
            type="button"
            class="fm-btn fm-btn-primary"
            data-testid="fm-create-workflow-btn"
            onClick={() => void actions.onCreateWorkflow()}
          >
            + New Workflow
          </button>
          <button type="button" class="fm-btn" onClick={actions.onCloseView}>
            Back to n8n
          </button>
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

      <div class="fm-table-card">
        {filtered.length === 0 ? (
          <div class="fm-empty">
            No workflows match this view yet. Drag workflows onto a folder or click{' '}
            <strong>+ New Workflow</strong>.
          </div>
        ) : (
          filtered.map((wf) => {
            const currentFolderId = assignmentsByWf.get(wf.id) ?? '';
            const isPinned = pinnedWfIds.has(wf.id);

            return (
              <div
                key={wf.id}
                class="fm-wf-row"
                data-testid={`fm-wf-row-${wf.name}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer?.setData('application/x-n8n-fm-workflow', wf.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }}
              >
                <span class="fm-drag-handle" title="Drag onto a folder in the sidebar">
                  ⋮⋮
                </span>

                <div style={{ minWidth: 0 }}>
                  {renamingWfId === wf.id ? (
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <input
                        class="fm-input"
                        value={renameText}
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
                        onClick={() =>
                          void actions.onRenameWorkflow(wf, renameText).then(() => setRenamingWfId(null))
                        }
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      class="fm-wf-link"
                      data-testid={`fm-open-wf-${wf.name}`}
                      onClick={() => actions.onOpenWorkflow(wf.id)}
                    >
                      {wf.name}
                    </button>
                  )}
                </div>

                <div>
                  {wf.tags.map((t) => (
                    <span key={t.id} class="fm-tag-pill">
                      {t.name}
                    </span>
                  ))}
                  <button
                    type="button"
                    class="fm-icon-btn"
                    title="Edit tags"
                    onClick={() => actions.onOpenTagsModal(wf)}
                  >
                    +tag
                  </button>
                </div>

                <select
                  class="fm-select"
                  data-testid={`fm-move-select-${wf.name}`}
                  value={currentFolderId}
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

                <div>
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

                <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    class="fm-icon-btn"
                    title={isPinned ? 'Unpin workflow' : 'Pin workflow'}
                    data-testid={`fm-pin-wf-btn-${wf.name}`}
                    onClick={() => void actions.onTogglePinWorkflow(wf.id)}
                  >
                    {isPinned ? '★' : '☆'}
                  </button>
                  <button
                    type="button"
                    class="fm-icon-btn"
                    title="Rename"
                    onClick={() => {
                      setRenamingWfId(wf.id);
                      setRenameText(wf.name);
                    }}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    class="fm-icon-btn"
                    title="Duplicate"
                    onClick={() => void actions.onDuplicateWorkflow(wf.id)}
                  >
                    ⧉
                  </button>
                  <button
                    type="button"
                    class="fm-icon-btn"
                    title={wf.isArchived ? 'Unarchive' : 'Archive'}
                    onClick={() => void actions.onArchiveToggle(wf)}
                  >
                    {wf.isArchived ? '↩' : '📦'}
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
                      onClick={() => setConfirmDeleteId(wf.id)}
                    >
                      🗑
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
