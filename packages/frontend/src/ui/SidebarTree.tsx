import { useState } from 'preact/hooks';
import { BUILTIN_SMART_GROUPS, type ManagedFolder, type SmartGroup } from '@n8n-fm/shared';
import type { ActiveFolderView } from '../host/prefs.js';
import { buildFolderTree, type PluginState, type TreeNode } from './state.js';

export interface SidebarActions {
  onSelectView: (view: ActiveFolderView) => void;
  onOpenWorkflow: (workflowId: string) => void;
  onToggleExpand: (folderId: string) => void;
  onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
  onRenameFolder: (folderId: string, name: string) => Promise<void>;
  onRequestDeleteFolder: (folder: ManagedFolder) => void;
  onAssignWorkflow: (workflowId: string, folderId: string | null) => Promise<void>;
  onTogglePin: (targetType: 'folder' | 'workflow', targetId: string) => Promise<void>;
  onTogglePluginHidden: () => void;
  onToggleFlyout: (open: boolean) => void;
  onOpenSmartGroupModal: (editing?: SmartGroup) => void;
}

interface SidebarTreeProps {
  state: PluginState;
  actions: SidebarActions;
  inFlyout?: boolean;
}

export function SidebarTree({ state, actions, inFlyout = false }: SidebarTreeProps) {
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  if (state.collapsedRail && !inFlyout) {
    return (
      <div class="fm-rail-wrap">
        <button
          type="button"
          class="fm-rail-btn"
          data-testid="fm-rail-trigger"
          title="Managed Folders"
          onClick={() => actions.onToggleFlyout(!state.flyoutOpen)}
        >
          📁
        </button>
      </div>
    );
  }

  if (state.prefs.pluginHidden && !inFlyout) {
    return (
      <div class="fm-sidebar-wrap">
        <div class="fm-header-bar">
          <span class="fm-header-title">Folders (Hidden)</span>
          <button
            type="button"
            class="fm-icon-btn"
            data-testid="fm-toggle-visibility"
            onClick={actions.onTogglePluginHidden}
          >
            Show
          </button>
        </div>
      </div>
    );
  }

  const workflowsById = new Map(state.workflows.map((w) => [w.id, w]));
  const assignedWfIds = new Set(state.assignments.map((a) => a.workflowId));
  const visibleWorkflows = state.workflows.filter(
    (w) => state.prefs.showArchived || !w.isArchived
  );
  const unassignedCount = visibleWorkflows.filter((w) => !assignedWfIds.has(w.id)).length;
  const treeNodes = buildFolderTree(
    state.folders,
    state.assignments,
    workflowsById,
    state.prefs.showArchived
  );
  const foldersById = new Map(state.folders.map((f) => [f.id, f]));
  const expanded = new Set(state.prefs.expandedFolderIds);
  const pinnedFolderIds = new Set(
    state.pins.filter((p) => p.targetType === 'folder').map((p) => p.targetId)
  );

  const submitCreate = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    await actions.onCreateFolder(trimmed, creatingParentId ?? null);
    setNewFolderName('');
    setCreatingParentId(undefined);
  };

  const submitRename = async (folderId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    await actions.onRenameFolder(folderId, trimmed);
    setRenamingId(null);
    setRenameValue('');
  };

  const handleDrop = async (e: DragEvent, targetFolderId: string | null, key: string) => {
    e.preventDefault();
    setDropTargetKey(null);
    const wfId = e.dataTransfer?.getData('application/x-n8n-fm-workflow');
    if (wfId) {
      await actions.onAssignWorkflow(wfId, targetFolderId);
    }
    void key;
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const isExpanded = expanded.has(node.folder.id);
    const hasKids = node.children.length > 0;
    const isActive =
      state.activeView?.kind === 'folder' && state.activeView.folderId === node.folder.id;
    const isPinned = pinnedFolderIds.has(node.folder.id);
    const dropKey = `folder:${node.folder.id}`;

    return (
      <div key={node.folder.id}>
        {renamingId === node.folder.id ? (
          <div class="fm-inline-form" style={{ paddingLeft: `${8 + depth * 14}px` }}>
            <input
              class="fm-input"
              value={renameValue}
              onInput={(e) => setRenameValue((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitRename(node.folder.id);
                if (e.key === 'Escape') setRenamingId(null);
              }}
              autoFocus
            />
            <button
              type="button"
              class="fm-btn fm-btn-sm fm-btn-primary"
              onClick={() => void submitRename(node.folder.id)}
            >
              Save
            </button>
          </div>
        ) : (
          <div
            class={`fm-tree-row ${isActive ? 'is-active' : ''} ${
              dropTargetKey === dropKey ? 'is-drop-target' : ''
            }`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            data-testid={`fm-folder-item-${node.folder.name}`}
            onClick={() => actions.onSelectView({ kind: 'folder', folderId: node.folder.id })}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTargetKey(dropKey);
            }}
            onDragLeave={() => setDropTargetKey(null)}
            onDrop={(e) => void handleDrop(e, node.folder.id, dropKey)}
          >
            <button
              type="button"
              class="fm-icon-btn"
              style={{ visibility: hasKids ? 'visible' : 'hidden' }}
              onClick={(e) => {
                e.stopPropagation();
                actions.onToggleExpand(node.folder.id);
              }}
            >
              {isExpanded ? '▾' : '▸'}
            </button>
            <span>📁</span>
            <span class="fm-row-label" title={node.folder.name}>
              {node.folder.name}
            </span>
            <span class="fm-count-badge">{node.directCount}</span>
            <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                class="fm-icon-btn"
                title={isPinned ? 'Unpin folder' : 'Pin folder'}
                onClick={() => void actions.onTogglePin('folder', node.folder.id)}
              >
                {isPinned ? '★' : '☆'}
              </button>
              <button
                type="button"
                class="fm-icon-btn"
                title="Add subfolder"
                data-testid={`fm-add-subfolder-${node.folder.name}`}
                onClick={() => {
                  setCreatingParentId(node.folder.id);
                  setNewFolderName('');
                }}
              >
                +
              </button>
              <button
                type="button"
                class="fm-icon-btn"
                title="Rename folder"
                onClick={() => {
                  setRenamingId(node.folder.id);
                  setRenameValue(node.folder.name);
                }}
              >
                ✎
              </button>
              <button
                type="button"
                class="fm-icon-btn"
                title="Delete folder"
                data-testid={`fm-delete-folder-${node.folder.name}`}
                onClick={() => actions.onRequestDeleteFolder(node.folder)}
              >
                🗑
              </button>
            </div>
          </div>
        )}

        {creatingParentId === node.folder.id && (
          <div class="fm-inline-form" style={{ paddingLeft: `${22 + depth * 14}px` }}>
            <input
              class="fm-input"
              placeholder="Subfolder name"
              data-testid="fm-new-folder-input"
              value={newFolderName}
              onInput={(e) => setNewFolderName((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitCreate();
                if (e.key === 'Escape') setCreatingParentId(undefined);
              }}
              autoFocus
            />
            <button
              type="button"
              class="fm-btn fm-btn-sm fm-btn-primary"
              data-testid="fm-new-folder-submit"
              onClick={() => void submitCreate()}
            >
              Add
            </button>
          </div>
        )}

        {isExpanded && node.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div class="fm-sidebar-wrap" data-testid="fm-sidebar-tree">
      <div class="fm-header-bar">
        <span class="fm-header-title">Folder Manager</span>
        <button
          type="button"
          class="fm-icon-btn"
          data-testid="fm-toggle-visibility"
          title="Hide Folder Manager"
          onClick={actions.onTogglePluginHidden}
        >
          Hide
        </button>
      </div>

      {state.error && (
        <div class="fm-banner" style={{ fontSize: '11.5px', padding: '5px 8px' }}>
          <span>{state.error}</span>
        </div>
      )}

      {/* Tier 1: Pinned Items */}
      <div>
        <div class="fm-section-head">
          <span>Pinned Items</span>
        </div>
        {state.pins.length === 0 ? (
          <div style={{ padding: '2px 8px', fontSize: '11.5px', opacity: 0.65 }}>
            No pinned items
          </div>
        ) : (
          state.pins.map((pin) => {
            if (pin.targetType === 'folder') {
              const folder = foldersById.get(pin.targetId);
              if (!folder) return null;
              const active =
                state.activeView?.kind === 'folder' && state.activeView.folderId === folder.id;
              return (
                <div
                  key={pin.id}
                  class={`fm-tree-row ${active ? 'is-active' : ''}`}
                  data-testid={`fm-pin-folder-${folder.name}`}
                  onClick={() => actions.onSelectView({ kind: 'folder', folderId: folder.id })}
                >
                  <span>📌</span>
                  <span class="fm-row-label">{folder.name}</span>
                  <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      class="fm-icon-btn"
                      title="Unpin"
                      onClick={() => void actions.onTogglePin('folder', folder.id)}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            }

            const wf = workflowsById.get(pin.targetId);
            if (!wf) return null;
            return (
              <div
                key={pin.id}
                class="fm-tree-row"
                data-testid={`fm-pin-workflow-${wf.name}`}
                onClick={() => actions.onOpenWorkflow(wf.id)}
              >
                <span>⚡</span>
                <span class="fm-row-label">{wf.name}</span>
                <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    class="fm-icon-btn"
                    title="Unpin"
                    onClick={() => void actions.onTogglePin('workflow', wf.id)}
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Tier 2: Managed Folder Tree */}
      <div>
        <div class="fm-section-head">
          <span>Managed Folders</span>
          <button
            type="button"
            class="fm-icon-btn"
            data-testid="fm-add-root-folder"
            title="New folder"
            onClick={() => {
              setCreatingParentId(null);
              setNewFolderName('');
            }}
          >
            + New
          </button>
        </div>

        <div
          class={`fm-tree-row ${state.activeView?.kind === 'all' ? 'is-active' : ''}`}
          data-testid="fm-view-all"
          onClick={() => actions.onSelectView({ kind: 'all' })}
        >
          <span>🗂</span>
          <span class="fm-row-label">All Workflows</span>
          <span class="fm-count-badge">{visibleWorkflows.length}</span>
        </div>

        <div
          class={`fm-tree-row ${state.activeView?.kind === 'unassigned' ? 'is-active' : ''} ${
            dropTargetKey === 'unassigned' ? 'is-drop-target' : ''
          }`}
          data-testid="fm-view-unassigned"
          onClick={() => actions.onSelectView({ kind: 'unassigned' })}
          onDragOver={(e) => {
            e.preventDefault();
            setDropTargetKey('unassigned');
          }}
          onDragLeave={() => setDropTargetKey(null)}
          onDrop={(e) => void handleDrop(e, null, 'unassigned')}
        >
          <span>📥</span>
          <span class="fm-row-label">Unassigned</span>
          <span class="fm-count-badge">{unassignedCount}</span>
        </div>

        {creatingParentId === null && (
          <div class="fm-inline-form">
            <input
              class="fm-input"
              placeholder="Folder name"
              data-testid="fm-new-folder-input"
              value={newFolderName}
              onInput={(e) => setNewFolderName((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitCreate();
                if (e.key === 'Escape') setCreatingParentId(undefined);
              }}
              autoFocus
            />
            <button
              type="button"
              class="fm-btn fm-btn-sm fm-btn-primary"
              data-testid="fm-new-folder-submit"
              onClick={() => void submitCreate()}
            >
              Add
            </button>
          </div>
        )}

        {treeNodes.map((node) => renderNode(node, 0))}
      </div>

      {/* Tier 3: Smart Groups */}
      <div>
        <div class="fm-section-head">
          <span>Smart Groups</span>
          <button
            type="button"
            class="fm-icon-btn"
            data-testid="fm-add-smart-group"
            title="New Smart Group"
            onClick={() => actions.onOpenSmartGroupModal()}
          >
            + New
          </button>
        </div>

        {[...BUILTIN_SMART_GROUPS, ...state.smartGroups].map((group) => {
          const isActive =
            state.activeView?.kind === 'smart-group' && state.activeView.groupId === group.id;
          return (
            <div
              key={group.id}
              class={`fm-tree-row ${isActive ? 'is-active' : ''}`}
              data-testid={`fm-smart-group-${group.name}`}
              onClick={() => actions.onSelectView({ kind: 'smart-group', groupId: group.id })}
            >
              <span>✦</span>
              <span class="fm-row-label">{group.name}</span>
              {!group.isBuiltin && (
                <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    class="fm-icon-btn"
                    title="Edit Smart Group"
                    onClick={() => actions.onOpenSmartGroupModal(group)}
                  >
                    ✎
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
