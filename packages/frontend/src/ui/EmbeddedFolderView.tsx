import { InlineField } from './layers.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  WORKFLOW_DRAG_MIME,
  type FolderModalController,
  type FolderModalSnapshot,
} from '../domain/folder-modal-controller.js';
import { DEFAULT_COLUMN_WIDTHS, type ResizableColumnKey } from '../host/prefs.js';
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  Folder,
  GripVertical,
  Layers,
  MoreVertical,
  Pencil,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  X,
} from './Icons.js';
import { IsometricRelationMap } from './IsometricRelationMap.js';

const RESIZABLE_COLUMNS: ReadonlyArray<{
  key: ResizableColumnKey;
  label: string;
  alignRight?: boolean;
}> = [
  { key: 'workflow', label: 'Workflow' },
  { key: 'relations', label: 'Relations' },
  { key: 'tags', label: 'Tags' },
  { key: 'folder', label: 'Folder' },
  { key: 'status', label: 'Status' },
  { key: 'actions', label: 'Actions', alignRight: true },
];

export function EmbeddedFolderView({
  snapshot,
  controller,
  onOpenWorkflowMenu,
}: {
  snapshot: FolderModalSnapshot;
  controller: FolderModalController;
  onOpenWorkflowMenu?: (workflowId: string, triggerEl: HTMLElement) => void;
}) {
  const [renamingWfId, setRenamingWfId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [draggingCol, setDraggingCol] = useState<ResizableColumnKey | null>(null);
  const colDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    colDragCleanupRef.current?.();
    colDragCleanupRef.current = null;
  }, []);

  const cw = snapshot.prefs.columnWidths;
  const tableCols = [
    '20px',
    cw.workflow != null ? `${cw.workflow}px` : 'minmax(260px, 1fr)',
    `${cw.relations ?? DEFAULT_COLUMN_WIDTHS.relations}px`,
    `${cw.tags ?? DEFAULT_COLUMN_WIDTHS.tags}px`,
    `${cw.folder ?? DEFAULT_COLUMN_WIDTHS.folder}px`,
    `${cw.status ?? DEFAULT_COLUMN_WIDTHS.status}px`,
    `${cw.actions ?? DEFAULT_COLUMN_WIDTHS.actions}px`,
  ].join(' ');

  const startColumnResize = (e: PointerEvent, col: ResizableColumnKey) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    colDragCleanupRef.current?.();

    const colEl = (e.currentTarget as HTMLElement | null)?.parentElement;
    const measured = colEl ? Math.round(colEl.getBoundingClientRect().width) : 0;
    const startWidth = measured > 0 ? measured : (cw[col] ?? DEFAULT_COLUMN_WIDTHS[col]);
    const startX = e.clientX;
    setDraggingCol(col);

    const onMove = (moveEvent: PointerEvent) => {
      controller.setColumnWidth(col, startWidth + (moveEvent.clientX - startX));
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (colDragCleanupRef.current === cleanup) {
        colDragCleanupRef.current = null;
      }
    };

    const onEnd = () => {
      cleanup();
      setDraggingCol(null);
    };

    colDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  const {
    activeSmartGroup,
    breadcrumbs,
    childFolders,
    forceIncludeArchived,
    orphanWorkflowIds,
    relationGraph,
    resolvedStageMode,
    scopeResourceCounts,
    viewTitle,
    visibleWorkflows,
  } = snapshot;
  const stageMode = snapshot.prefs.stageMode;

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
                title={crumb.current ? viewTitle : crumb.label}
                onClick={() => {
                  if (crumb.view) controller.setActiveView(crumb.view);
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
        </div>

        <div class="fm-toolbar-actions">
          <label class="fm-search-wrap">
            <Search size={13} style={{ color: 'var(--ink-icon)', flexShrink: 0 }} />
            <input
              class="fm-search-input"
              placeholder="Search workflows..."
              data-testid="fm-search-input"
              value={snapshot.searchQuery}
              onInput={(e) => controller.setSearchQuery((e.target as HTMLInputElement).value)}
            />
          </label>

          <button
            type="button"
            class="fm-btn"
            data-testid="fm-open-bulk-organizer"
            onClick={() => controller.openBulkOrganizer()}
          >
            <SlidersHorizontal size={13} />
            <span>Bulk</span>
          </button>

          <button
            type="button"
            class="fm-btn fm-btn-primary"
            data-testid="fm-create-workflow-btn"
            onClick={() => void controller.createWorkflow()}
          >
            <Plus size={13} />
            <span>New Workflow</span>
          </button>

          <button
            type="button"
            class="fm-icon-btn"
            data-testid="fm-hub-close"
            aria-label="Close Folder Manager"
            onClick={() => controller.closeHub()}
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
              onClick={() => controller.setActiveView({ kind: 'folder', folderId: cf.id })}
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
            value={snapshot.prefs.sortBy}
            onChange={(e) =>
              controller.changeSort((e.target as HTMLSelectElement).value as 'updatedAt' | 'name')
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
                checked={snapshot.prefs.showArchived}
                onChange={() => controller.toggleShowArchived()}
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
                onClick={() => controller.changeStageMode(m)}
              >
                {m === 'auto' ? 'Auto' : m === 'split' ? 'Split' : m === 'map' ? '2.5D Map' : 'List'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {snapshot.error && snapshot.modal.kind === 'none' && (
        <div
          class="fm-banner"
          role="alert"
          data-testid="fm-error-banner"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
        >
          <span>{snapshot.error}</span>
          <button
            type="button"
            class="fm-icon-btn"
            aria-label="Dismiss error"
            onClick={() => controller.dismissError()}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {orphanWorkflowIds.length > 0 && (
        <div class="fm-banner">
          <span>
            {orphanWorkflowIds.length} folder assignment(s) reference workflows no longer listed in n8n.
          </span>
          <button
            type="button"
            class="fm-btn fm-btn-sm"
            onClick={() => void controller.reconcileOrphans(orphanWorkflowIds)}
          >
            Clean up orphans
          </button>
        </div>
      )}

      {/* 2.5D Isometric Stage (Auto-opens in Split mode when workflow relations exist) */}
      {(resolvedStageMode === 'split' || resolvedStageMode === 'map') && (
        <IsometricRelationMap
          graph={relationGraph}
          selectedNodeId={snapshot.selectedNodeId}
          onSelectNode={(id) => controller.selectNode(id)}
          onOpenWorkflow={(id) => controller.openWorkflow(id)}
          showDataTables={snapshot.showDataTables}
          showCredentials={snapshot.showCredentials}
          onToggleDataTables={() => controller.toggleDataTables()}
          onToggleCredentials={() => controller.toggleCredentials()}
          dataTableCount={scopeResourceCounts.dataTables}
          credentialCount={scopeResourceCounts.credentials}
          mode={resolvedStageMode}
        />
      )}

      {/* Scannable Workflow List (visible in Split and List modes) */}
      {resolvedStageMode !== 'map' && (
        <div
          class="fm-list-section"
          style={{ '--fm-table-cols': tableCols } as Record<string, string>}
        >
          <div class="fm-list-scroll">
            <div class="fm-list-header">
              <span></span>
              {RESIZABLE_COLUMNS.map((col) => (
                <div
                  key={col.key}
                  class={`fm-list-col-head ${col.alignRight ? 'is-right' : ''}`}
                >
                  <span>{col.label}</span>
                  <div
                    class={`fm-col-resizer ${draggingCol === col.key ? 'is-dragging' : ''}`}
                    data-testid={`fm-col-resizer-${col.key}`}
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Resize ${col.label} column`}
                    title={`Drag to resize ${col.label} column (double-click to reset)`}
                    onPointerDown={(e) => startColumnResize(e, col.key)}
                    onDblClick={(e) => {
                      e.stopPropagation();
                      controller.resetColumnWidth(col.key);
                    }}
                  />
                </div>
              ))}
            </div>

            <div
              class="fm-table-card"
              onScroll={() => {
                if (snapshot.openWorkflowMenuId !== null) controller.setOpenWorkflowMenuId(null);
              }}
            >
            {visibleWorkflows.length === 0 ? (
              <div class="fm-empty">
                No workflows match this view yet. Drag workflows onto a folder or click{' '}
                <strong>New Workflow</strong>.
              </div>
            ) : (
              visibleWorkflows.map((wf) => {
                const currentFolderId = snapshot.assignmentsByWorkflow.get(wf.id) ?? '';
                const isPinned = snapshot.pinnedWorkflowIds.has(wf.id);
                const rel = relationGraph.workflowRelationCounts[wf.id];
                const breakdown = relationGraph.workflowResourceBreakdown[wf.id];
                const sysCount = breakdown ? breakdown.databases + breakdown.systems : 0;
                const credCount = breakdown ? breakdown.credentials : (rel?.credentials ?? 0);
                const isSelected = snapshot.selectedNodeId === wf.id;

                return (
                  <div
                    key={wf.id}
                    class={`fm-wf-row ${isSelected ? 'is-selected' : ''}`}
                    data-testid={`fm-wf-row-${wf.name}`}
                    draggable
                    onClick={() => controller.selectNode(wf.id)}
                    onDragStart={(e) => {
                      e.dataTransfer?.setData(WORKFLOW_DRAG_MIME, wf.id);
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
                        <InlineField style={{ display: 'flex', gap: '4px', flex: 1 }} close={() => setRenamingWfId(null)}>
                          <input
                            class="fm-input"
                            value={renameText}
                            onClick={(e) => e.stopPropagation()}
                            onInput={(e) => setRenameText((e.target as HTMLInputElement).value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                void controller.renameWorkflow(wf, renameText).then((ok) => {
                                  if (ok) setRenamingWfId(null);
                                });
                              }
                            }}
                            autoFocus
                          />
                          <button
                            type="button"
                            class="fm-btn fm-btn-sm fm-btn-primary"
                            onClick={(e) => {
                              e.stopPropagation();
                              void controller.renameWorkflow(wf, renameText).then((ok) => {
                                if (ok) setRenamingWfId(null);
                              });
                            }}
                          >
                            Save
                          </button>
                        </InlineField>
                      ) : (
                        <button
                          type="button"
                          class="fm-wf-link"
                          data-testid={`fm-open-wf-${wf.name}`}
                          title={wf.name}
                          onClick={(e) => {
                            e.stopPropagation();
                            controller.openWorkflow(wf.id);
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
                      {sysCount > 0 && (
                        <span
                          class="fm-rel-badge is-sys"
                          title={`${breakdown?.databases ?? 0} database(s), ${breakdown?.systems ?? 0} external system(s)`}
                        >
                          {sysCount} sys
                        </span>
                      )}
                      {credCount > 0 && (
                        <span class="fm-rel-badge is-cred" title={`${credCount} credential(s)`}>
                          {credCount} cred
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
                        onClick={() => controller.openTagsModal(wf)}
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
                        void controller.assignWorkflow(wf.id, nextVal || null);
                      }}
                    >
                      <option value="">Unassigned</option>
                      {snapshot.folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {snapshot.folderPathById.get(f.id) ?? f.name}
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
                          onClick={() => void controller.togglePublish(wf)}
                        >
                          {wf.active ? 'Published' : 'Draft'}
                        </button>
                      )}
                    </div>

                    <div class="fm-wf-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title={isPinned ? 'Unpin workflow' : 'Pin workflow'}
                        aria-label={isPinned ? `Unpin ${wf.name}` : `Pin ${wf.name}`}
                        data-testid={`fm-pin-wf-btn-${wf.name}`}
                        onClick={() => void controller.togglePin('workflow', wf.id)}
                      >
                        <Pin size={13} style={isPinned ? { color: 'var(--accent)' } : undefined} />
                      </button>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="Rename"
                        aria-label={`Rename ${wf.name}`}
                        data-testid={`fm-rename-wf-btn-${wf.name}`}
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
                        title={wf.isArchived ? 'Unarchive' : 'Archive'}
                        aria-label={wf.isArchived ? `Unarchive ${wf.name}` : `Archive ${wf.name}`}
                        data-testid={`fm-archive-wf-btn-${wf.name}`}
                        onClick={() => void controller.archiveToggle(wf)}
                      >
                        {wf.isArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                      </button>
                      <button
                        type="button"
                        class="fm-icon-btn"
                        title="More actions"
                        aria-label={`More actions for ${wf.name}`}
                        aria-haspopup="menu"
                        aria-expanded={snapshot.openWorkflowMenuId === wf.id}
                        data-testid={`fm-wf-menu-btn-${wf.name}`}
                        onClick={(e) => {
                          if (onOpenWorkflowMenu) {
                            onOpenWorkflowMenu(wf.id, e.currentTarget);
                          } else {
                            controller.setOpenWorkflowMenuId(
                              snapshot.openWorkflowMenuId === wf.id ? null : wf.id,
                            );
                          }
                        }}
                      >
                        <MoreVertical size={13} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
