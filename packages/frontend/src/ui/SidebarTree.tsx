import { useState } from 'preact/hooks';
import {
  WORKFLOW_DRAG_MIME,
  type FolderModalController,
  type FolderModalSnapshot,
  type TreeNode,
} from '../domain/folder-modal-controller.js';
import {
  ActopusMark,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Inbox,
  Layers,
  Pencil,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  X,
  Zap,
} from './Icons.js';

interface SidebarTreeProps {
  snapshot: FolderModalSnapshot;
  controller: FolderModalController;
}

function hasActiveDescendant(node: TreeNode, activeFolderId: string | null): boolean {
  if (!activeFolderId) return false;
  for (const child of node.children) {
    if (child.folder.id === activeFolderId || hasActiveDescendant(child, activeFolderId)) {
      return true;
    }
  }
  return false;
}

export function SidebarTree({ snapshot, controller }: SidebarTreeProps) {
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  const expanded = new Set(snapshot.prefs.expandedFolderIds);
  const collapsedSections = new Set(snapshot.prefs.collapsedSections);
  const activeFolderId =
    snapshot.activeView.kind === 'folder' ? snapshot.activeView.folderId : null;

  const submitCreate = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const ok = await controller.createFolder(trimmed, creatingParentId ?? null);
    if (ok) {
      setNewFolderName('');
      setCreatingParentId(undefined);
    }
  };

  const submitRename = async (folderId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    const ok = await controller.renameFolder(folderId, trimmed);
    if (ok) {
      setRenamingId(null);
      setRenameValue('');
    }
  };

  const handleDrop = async (e: DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    setDropTargetKey(null);
    const wfId = e.dataTransfer?.getData(WORKFLOW_DRAG_MIME);
    if (wfId) {
      await controller.assignWorkflow(wfId, targetFolderId);
    }
  };

  const renderNode = (node: TreeNode) => {
    const isExpanded = expanded.has(node.folder.id);
    const hasKids = node.children.length > 0;
    const isActive = activeFolderId === node.folder.id;
    const branchHasActive = isActive || hasActiveDescendant(node, activeFolderId);
    const isPinned = snapshot.pinnedFolderIds.has(node.folder.id);
    const dropKey = `folder:${node.folder.id}`;

    return (
      <div
        key={node.folder.id}
        class={`fm-tree-branch ${branchHasActive ? 'has-active-descendant' : ''}`}
      >
        {renamingId === node.folder.id ? (
          <div class="fm-inline-form">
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
            data-testid={`fm-folder-item-${node.folder.name}`}
            onClick={() => controller.setActiveView({ kind: 'folder', folderId: node.folder.id })}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTargetKey(dropKey);
            }}
            onDragLeave={() => setDropTargetKey(null)}
            onDrop={(e) => void handleDrop(e, node.folder.id)}
          >
            <span class="fm-tree-chevron-slot">
              {hasKids && (
                <button
                  type="button"
                  class="fm-icon-btn"
                  style={{ minWidth: '18px', width: '18px', height: '18px', padding: 0 }}
                  aria-label={isExpanded ? `Collapse ${node.folder.name}` : `Expand ${node.folder.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    controller.toggleExpand(node.folder.id);
                  }}
                >
                  {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
              )}
            </span>
            <span class="fm-row-icon">
              {isActive || isExpanded ? <FolderOpen size={14} /> : <Folder size={14} />}
            </span>
            <span class="fm-row-label" title={node.folder.name}>
              {node.folder.name}
            </span>
            <span class="fm-count-badge">{node.subtreeCount}</span>
            <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                class="fm-icon-btn"
                title={isPinned ? 'Unpin folder' : 'Pin folder'}
                aria-label={isPinned ? `Unpin ${node.folder.name}` : `Pin ${node.folder.name}`}
                onClick={() => void controller.togglePin('folder', node.folder.id)}
              >
                <Pin size={12} style={isPinned ? { color: 'var(--accent)' } : undefined} />
              </button>
              <button
                type="button"
                class="fm-icon-btn"
                title="Add subfolder"
                aria-label={`Add subfolder under ${node.folder.name}`}
                data-testid={`fm-add-subfolder-${node.folder.name}`}
                onClick={() => {
                  setCreatingParentId(node.folder.id);
                  setNewFolderName('');
                }}
              >
                <Plus size={12} />
              </button>
              <button
                type="button"
                class="fm-icon-btn"
                title="Rename folder"
                aria-label={`Rename ${node.folder.name}`}
                onClick={() => {
                  setRenamingId(node.folder.id);
                  setRenameValue(node.folder.name);
                }}
              >
                <Pencil size={12} />
              </button>
              <button
                type="button"
                class="fm-icon-btn"
                title="Delete folder"
                aria-label={`Delete ${node.folder.name}`}
                data-testid={`fm-delete-folder-${node.folder.name}`}
                onClick={() => controller.requestDeleteFolder(node.folder)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        )}

        {creatingParentId === node.folder.id && (
          <div class="fm-tree-children">
            <div class="fm-inline-form">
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
          </div>
        )}

        {isExpanded && hasKids && (
          <div class="fm-tree-children">{node.children.map((child) => renderNode(child))}</div>
        )}
      </div>
    );
  };

  return (
    <aside class="fm-hub-sidebar" data-testid="fm-sidebar-tree" aria-label="Folder Navigation">
      <div class="fm-sidebar-header">
        <div class="fm-brand-lockup">
          <span class="fm-mark-tile" aria-hidden="true">
            <ActopusMark size={16} />
          </span>
          <span class="fm-brand-name">actopus</span>
        </div>
        <span class="fm-kbd">Alt+F</span>
      </div>

      <div class="fm-sidebar-scroll">
        <div class="fm-nav-static" data-testid="fm-static-nav">
          <div
            class={`fm-tree-row ${snapshot.activeView.kind === 'all' ? 'is-active' : ''}`}
            data-testid="fm-view-all"
            onClick={() => controller.setActiveView({ kind: 'all' })}
          >
            <span class="fm-row-icon">
              <Layers size={14} />
            </span>
            <span class="fm-row-label">All Workflows</span>
            <span class="fm-count-badge">{snapshot.allVisibleWorkflowCount}</span>
          </div>

          <div
            class={`fm-tree-row ${snapshot.activeView.kind === 'unassigned' ? 'is-active' : ''} ${
              dropTargetKey === 'unassigned' ? 'is-drop-target' : ''
            }`}
            data-testid="fm-view-unassigned"
            onClick={() => controller.setActiveView({ kind: 'unassigned' })}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTargetKey('unassigned');
            }}
            onDragLeave={() => setDropTargetKey(null)}
            onDrop={(e) => void handleDrop(e, null)}
          >
            <span class="fm-row-icon">
              <Inbox size={14} />
            </span>
            <span class="fm-row-label">Unassigned</span>
            <span class="fm-count-badge">{snapshot.unassignedCount}</span>
          </div>
        </div>

        {/* Section 1: Pinned Items */}
        <section class={`fm-nav-group ${collapsedSections.has('pinned') ? 'is-collapsed' : ''}`}>
          <div class="fm-group-header">
            <button
              type="button"
              class="fm-group-toggle"
              data-testid="fm-section-toggle-pinned"
              aria-expanded={!collapsedSections.has('pinned')}
              onClick={() => controller.toggleSection('pinned')}
            >
              <span class="fm-group-chevron">
                <ChevronDown size={12} />
              </span>
              <span>Pinned Items</span>
            </button>
          </div>
          <div class="fm-group-items">
            {snapshot.pins.length === 0 ? (
              <div style={{ padding: '3px 8px', fontSize: '11.5px', color: 'var(--ink-icon)' }}>
                No pinned items
              </div>
            ) : (
              snapshot.pins.map((pin) => {
                if (pin.targetType === 'folder') {
                  const folder = snapshot.foldersById.get(pin.targetId);
                  if (!folder) return null;
                  const active = activeFolderId === folder.id;
                  return (
                    <div
                      key={pin.id}
                      class={`fm-tree-row ${active ? 'is-active' : ''}`}
                      data-testid={`fm-pin-folder-${folder.name}`}
                      onClick={() => controller.setActiveView({ kind: 'folder', folderId: folder.id })}
                    >
                      <span class="fm-row-icon">
                        <Pin size={13} />
                      </span>
                      <span class="fm-row-label">{folder.name}</span>
                      <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          class="fm-icon-btn"
                          title="Unpin"
                          aria-label={`Unpin ${folder.name}`}
                          onClick={() => void controller.togglePin('folder', folder.id)}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  );
                }

                const wf = snapshot.workflowsById.get(pin.targetId);
                if (!wf) return null;
                return (
                  <div
                    key={pin.id}
                    class="fm-tree-row"
                    data-testid={`fm-pin-workflow-${wf.name}`}
                    onClick={() => controller.openWorkflow(wf.id)}
                  >
                    <span class="fm-row-icon">
                      <Zap size={13} />
                    </span>
                    <span class="fm-row-label">{wf.name}</span>
                    <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="Unpin"
                        aria-label={`Unpin ${wf.name}`}
                        onClick={() => void controller.togglePin('workflow', wf.id)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Section 2: Managed Folders */}
        <section class={`fm-nav-group ${collapsedSections.has('folders') ? 'is-collapsed' : ''}`}>
          <div class="fm-group-header">
            <button
              type="button"
              class="fm-group-toggle"
              data-testid="fm-section-toggle-folders"
              aria-expanded={!collapsedSections.has('folders')}
              onClick={() => controller.toggleSection('folders')}
            >
              <span class="fm-group-chevron">
                <ChevronDown size={12} />
              </span>
              <span>Managed Folders</span>
            </button>
            <button
              type="button"
              class="fm-icon-btn"
              data-testid="fm-add-root-folder"
              title="New folder"
              aria-label="New root folder"
              onClick={() => {
                setCreatingParentId(null);
                setNewFolderName('');
              }}
            >
              <Plus size={13} />
            </button>
          </div>

          <div class="fm-group-items">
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

            {snapshot.folderTree.map((node) => renderNode(node))}
          </div>
        </section>

        {/* Section 3: Smart Groups */}
        <section class={`fm-nav-group ${collapsedSections.has('smart') ? 'is-collapsed' : ''}`}>
          <div class="fm-group-header">
            <button
              type="button"
              class="fm-group-toggle"
              data-testid="fm-section-toggle-smart"
              aria-expanded={!collapsedSections.has('smart')}
              onClick={() => controller.toggleSection('smart')}
            >
              <span class="fm-group-chevron">
                <ChevronDown size={12} />
              </span>
              <span>Smart Groups</span>
            </button>
            <button
              type="button"
              class="fm-icon-btn"
              data-testid="fm-add-smart-group"
              title="New Smart Group"
              aria-label="New Smart Group"
              onClick={() => controller.openSmartGroupModal()}
            >
              <Plus size={13} />
            </button>
          </div>

          <div class="fm-group-items">
            {snapshot.allSmartGroups.map((group) => {
              const isActive =
                snapshot.activeView.kind === 'smart-group' && snapshot.activeView.groupId === group.id;
              return (
                <div
                  key={group.id}
                  class={`fm-tree-row ${isActive ? 'is-active' : ''}`}
                  data-testid={`fm-smart-group-${group.name}`}
                  onClick={() => controller.setActiveView({ kind: 'smart-group', groupId: group.id })}
                >
                  <span class="fm-row-icon">
                    <Sparkles size={13} />
                  </span>
                  <span class="fm-row-label">{group.name}</span>
                  {!group.isBuiltin && (
                    <div class="fm-row-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="Edit Smart Group"
                        aria-label={`Edit ${group.name}`}
                        onClick={() => controller.openSmartGroupModal(group)}
                      >
                        <Pencil size={12} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <div class="fm-sidebar-footer">
        <span>{snapshot.allVisibleWorkflowCount} workflows</span>
        <span>{snapshot.folders.length} folders</span>
      </div>
    </aside>
  );
}
