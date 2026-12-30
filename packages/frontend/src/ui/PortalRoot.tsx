import { Component, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { CommandHubController, CommandHubSnapshot, HubTab } from '../domain/command-hub-controller.js';
import { ScheduleTabView, type ScheduleTab } from '../hub/command-hub.js';
import type { WorkflowSummary } from '../domain/workflows.js';
import { BulkOrganizerModal } from './BulkOrganizerModal.js';
import { EmbeddedFolderView } from './EmbeddedFolderView.js';
import { ActopusMark, Check, X } from './Icons.js';
import { SidebarTree } from './SidebarTree.js';
import { createLayers, Dialog, LayersContext, type Layers } from './layers.js';
import { SmartGroupModal } from './SmartGroupModal.js';
import { TrashDialog } from './TrashDialog.js';
import { WorkflowActionMenu, type MenuAnchor } from './WorkflowActionMenu.js';

/** The tab row has room for four: Workflow, Schedule, Form & Webhook, Dashboard. A tab shows only when its page works. */
const HUB_TABS: Array<{ id: HubTab; label: string; key: string }> = [
  { id: 'workflow', label: 'Workflow', key: 'Alt+A' },
  { id: 'schedule', label: 'Schedule', key: 'Alt+S' },
];

/** An error while a page is drawn stays on its tab, with Try again. */
class PageBoundary extends Component<{ onRetry(): void; banner?: ComponentChildren; children: ComponentChildren }, { failed: boolean }> {
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(err: unknown) {
    console.warn('[n8n-manager-folder] A page of the Command Hub stopped after an error:', err);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div class="fm-page-failed">
        {this.props.banner}
        <div class="fm-banner" role="alert">
          <span>This page stopped after an error.</span>
          <button
            type="button"
            class="fm-btn fm-btn-sm"
            onClick={() => {
              this.setState({ failed: false });
              this.props.onRetry();
            }}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }
}

interface PortalRootProps {
  snapshot: CommandHubSnapshot;
  controller: CommandHubController;
  schedule?: ScheduleTab; // tests that draw the window alone leave it out
  layers?: Layers; // tests that draw the window alone leave it out
  launcherHidden?: boolean; // on the sign-in and set-up pages, like the Mascot
}

function ErrorBanner({ error, onDismiss }: { error: string; onDismiss: () => void }) {
  return (
    <div
      class="fm-banner"
      role="alert"
      data-testid="fm-error-banner"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
    >
      <span>{error}</span>
      <button
        type="button"
        class="fm-icon-btn"
        aria-label="Dismiss error"
        onClick={onDismiss}
      >
        <X size={12} />
      </button>
    </div>
  );
}

function TagsEditorModal({
  workflow,
  allTags,
  error,
  busy,
  onDismissError,
  onClose,
  onSave,
}: {
  workflow: WorkflowSummary;
  allTags: Array<{ id: string; name: string }>;
  error: string | null;
  busy: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onSave: (tagNames: string[]) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<string[]>(workflow.tags.map((t) => t.name));
  const [newTag, setNewTag] = useState('');

  const allNames = Array.from(new Set([...allTags.map((t) => t.name), ...selected])).sort();

  const toggle = (name: string) => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    );
  };

  const addNew = () => {
    const trimmed = newTag.trim();
    if (!trimmed) return;
    if (!selected.includes(trimmed)) setSelected([...selected, trimmed]);
    setNewTag('');
  };

  return (
    <Dialog data-testid="fm-tags-modal" onClose={onClose}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Tags: {workflow.name}</h3>
          <button type="button" class="fm-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {error && <ErrorBanner error={error} onDismiss={onDismissError} />}

        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            class="fm-input"
            style={{ flex: 1 }}
            placeholder="Create or add tag..."
            value={newTag}
            onInput={(e) => setNewTag((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addNew();
            }}
          />
          <button type="button" class="fm-btn" onClick={addNew}>
            Add
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {allNames.map((name) => {
            const active = selected.includes(name);
            return (
              <button
                key={name}
                type="button"
                class={`fm-btn fm-btn-sm ${active ? 'fm-btn-primary' : ''}`}
                onClick={() => toggle(name)}
              >
                {active && <Check size={12} />}
                <span>{name}</span>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button type="button" class="fm-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            class="fm-btn fm-btn-primary"
            disabled={busy}
            onClick={() => void onSave(selected)}
          >
            Save Tags
          </button>
        </div>
    </Dialog>
  );
}

export function PortalRoot({ snapshot, controller, schedule, layers: given, launcherHidden }: PortalRootProps) {
  const [own] = useState(createLayers);
  const layers = given ?? own;
  const { modal } = snapshot;
  const [draggingSidebar, setDraggingSidebar] = useState(false);
  const sidebarDragCleanupRef = useRef<(() => void) | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element | null>(null);

  const tabRef = useRef<HTMLButtonElement>(null);
  const focusBefore = useRef<HTMLElement | null>(null);
  const pickedTab = snapshot.hubTab;
  const tabs = HUB_TABS.filter((t) => t.id !== 'schedule' || schedule);
  // A page is drawn from the first time it comes to the front in an opening, and then kept, so that it keeps its state
  const drawn = useRef(new Set<HubTab>());
  if (!snapshot.modalOpen) drawn.current.clear();
  else drawn.current.add(pickedTab);
  const isDrawn = (tab: HubTab) => drawn.current.has(tab);
  // What the Folder Panel was refused shows on every page, any other error on Workflow only. Schedule has its own
  // message when the shared data cannot be read.
  const banner = (page: HubTab) =>
    snapshot.error && snapshot.modal.kind === 'none' && (page === 'workflow' || snapshot.errorOnEveryTab) ? (
      <ErrorBanner error={snapshot.error} onDismiss={() => controller.dismissError()} />
    ) : null;

  const onTabKey = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === pickedTab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    controller.pickHubTab(tabs[(to + tabs.length) % tabs.length]!.id);
    tabRef.current?.focus();
  };

  useLayoutEffect(() => {
    layers.setHome(() => tabRef.current?.focus({ preventScroll: true }));
    return () => layers.setHome(null);
  }, [layers]);

  // Opening puts focus on the picked tab, closing gives it back to where it was
  useLayoutEffect(() => {
    if (!snapshot.modalOpen) return;
    let before = document.activeElement as HTMLElement | null;
    while (before?.shadowRoot?.activeElement) before = before.shadowRoot.activeElement as HTMLElement;
    focusBefore.current = before;
    tabRef.current?.focus({ preventScroll: true });
    return () => {
      const root = windowRef.current?.getRootNode() as ShadowRoot | undefined;
      const now = document.activeElement;
      const isLost = now === document.body || now === null || (root && now === root.host && (!root.activeElement || windowRef.current?.contains(root.activeElement)));
      const target = focusBefore.current;
      focusBefore.current = null;
      if (isLost && target?.isConnected && target !== document.body) target.focus({ preventScroll: true });
    };
  }, [snapshot.modalOpen]);

  // When the control with focus is gone, for example a folder that was deleted, focus stays in the window
  useLayoutEffect(() => {
    const el = windowRef.current;
    if (!el) return;
    const root = el.getRootNode() as ShadowRoot;
    const track = (e: Event) => void (lastFocus.current = e.composedPath()[0] as Element);
    root.addEventListener('focusin', track);
    return () => root.removeEventListener('focusin', track);
  }, [snapshot.modalOpen]);
  useLayoutEffect(() => {
    const el = windowRef.current;
    if (!el || !lastFocus.current || lastFocus.current.isConnected) return;
    lastFocus.current = null;
    const root = el.getRootNode() as ShadowRoot;
    const isLost = document.activeElement === document.body || (document.activeElement === root.host && !root.activeElement);
    if (isLost) layers.focusHome();
  });

  useEffect(() => () => {
    sidebarDragCleanupRef.current?.();
    sidebarDragCleanupRef.current = null;
  }, []);

  const startSidebarResize = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sidebarDragCleanupRef.current?.();

    const startX = e.clientX;
    const startWidth = snapshot.prefs.sidebarWidth;
    setDraggingSidebar(true);

    const onMove = (moveEvent: PointerEvent) => {
      controller.setSidebarWidth(startWidth + (moveEvent.clientX - startX));
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (sidebarDragCleanupRef.current === cleanup) {
        sidebarDragCleanupRef.current = null;
      }
    };

    const onEnd = () => {
      cleanup();
      setDraggingSidebar(false);
    };

    sidebarDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  const menuWorkflow =
    snapshot.modalOpen && snapshot.openWorkflowMenuId
      ? snapshot.workflowsById.get(snapshot.openWorkflowMenuId)
      : undefined;

  const handleOpenWorkflowMenu = (workflowId: string, triggerEl: HTMLElement) => {
    if (snapshot.openWorkflowMenuId === workflowId) {
      setMenuAnchor(null);
      controller.setOpenWorkflowMenuId(null);
      return;
    }
    const r = triggerEl.getBoundingClientRect();
    setMenuAnchor({
      workflowId,
      rect: {
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
        width: r.width,
        height: r.height,
      },
      triggerEl,
    });
    controller.setOpenWorkflowMenuId(workflowId);
  };

  return (
    <LayersContext.Provider value={layers}>
      {snapshot.mascotFallback && !launcherHidden && !snapshot.modalOpen && (
        <button
          type="button"
          class="fm-static-launcher"
          data-testid="fm-static-launcher"
          title="Command Hub (Alt+A)"
          aria-label="Open the Command Hub"
          onClick={() => controller.openHub()}
        >
          <ActopusMark size={22} />
        </button>
      )}

      {snapshot.modalOpen && (
        <div
          class="fm-hub-backdrop"
          data-testid="fm-hub-backdrop"
          onClick={() => controller.closeHub()}
        >
          <div
            ref={windowRef}
            class={`fm-hub-modal is-${pickedTab}`}
            role="dialog"
            aria-modal="true"
            aria-label="Command Hub"
            data-testid="fm-hub-modal"
            style={{ '--fm-sidebar-width': `${snapshot.prefs.sidebarWidth}px` } as Record<string, string>}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="fm-panel-card">
              <SidebarTree snapshot={snapshot} controller={controller} />
            </div>
            <div
              class={`fm-sidebar-resizer ${draggingSidebar ? 'is-dragging' : ''}`}
              data-testid="fm-sidebar-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Folder Panel"
              title="Drag to resize the Folder Panel (double-click to reset)"
              onPointerDown={startSidebarResize}
              onDblClick={(e) => {
                e.stopPropagation();
                controller.resetSidebarWidth();
              }}
            />
            <div class="fm-hub-stack">
              <div class="fm-hub-frame" data-testid="fm-hub-frame">
                <div class="fm-hub-tabs" role="tablist" aria-label="Pages" onKeyDown={onTabKey}>
                  {tabs.map((tab) => (
                    <button
                      key={tab.id}
                      ref={tab.id === pickedTab ? tabRef : undefined}
                      type="button"
                      role="tab"
                      id={`fm-tab-${tab.id}`}
                      class="fm-hub-tab"
                      aria-selected={tab.id === pickedTab}
                      aria-controls={`fm-page-${tab.id}`}
                      tabIndex={tab.id === pickedTab ? 0 : -1}
                      title={`${tab.label} (${tab.key})`}
                      onClick={() => controller.pickHubTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <div class="fm-hub-frame-tools">
                  <span class="fm-hub-name">Command Hub</span>
                  <button
                    type="button"
                    class="fm-icon-btn"
                    aria-label="Close Command Hub"
                    title="Close (Esc)"
                    onClick={() => controller.closeHub()}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
              <div
                class={`fm-hub-main fm-hub-sheet is-${pickedTab}`}
                data-testid="fm-embedded-view-pane"
              >
                <div
                  class="fm-hub-page"
                  role="tabpanel"
                  id="fm-page-workflow"
                  aria-labelledby="fm-tab-workflow"
                  hidden={pickedTab !== 'workflow'}
                >
                  <PageBoundary onRetry={() => void controller.refreshData()} banner={banner('workflow')}>
                    <EmbeddedFolderView
                      snapshot={snapshot}
                      controller={controller}
                      onOpenWorkflowMenu={handleOpenWorkflowMenu}
                    />
                  </PageBoundary>
                </div>
                {schedule && isDrawn('schedule') && (
                  <div
                    class="fm-hub-page"
                    role="tabpanel"
                    id="fm-page-schedule"
                    aria-labelledby="fm-tab-schedule"
                    data-testid="fm-schedule-page"
                    hidden={pickedTab !== 'schedule'}
                  >
                    {banner('schedule')}
                    <PageBoundary onRetry={() => schedule.reload()}>
                      <ScheduleTabView schedule={schedule} />
                    </PageBoundary>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {menuWorkflow && (
        <WorkflowActionMenu
          workflow={menuWorkflow}
          mcpEnabled={snapshot.mcpEnabled}
          anchor={menuAnchor}
          controller={controller}
          onClose={() => {
            setMenuAnchor(null);
            controller.setOpenWorkflowMenuId(null);
          }}
        />
      )}

      {modal.kind === 'bulk-organizer' && (
        <BulkOrganizerModal snapshot={snapshot} controller={controller} />
      )}

      {modal.kind === 'smart-group' && (
        <SmartGroupModal
          editing={modal.editing}
          snapshot={snapshot}
          controller={controller}
        />
      )}

      {modal.kind === 'delete-folder' && (
        <Dialog data-testid="fm-delete-folder-dialog" onClose={() => controller.closeModal()}>
            <h3 style={{ margin: 0 }}>Delete Managed Folder “{modal.folder.name}”?</h3>
            {snapshot.error && (
              <ErrorBanner
                error={snapshot.error}
                onDismiss={() => controller.dismissError()}
              />
            )}
            <p style={{ margin: 0 }}>
              This will promote <strong>{modal.childCount}</strong> child folder(s) and{' '}
              <strong>{modal.workflowCount}</strong> workflow assignment(s){' '}
              {modal.folder.parentId ? 'to its parent folder' : 'to Unassigned'}. Workflows in
              n8n will <strong>not</strong> be deleted. You can restore the folder from the Trash for 30 days.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" class="fm-btn" onClick={() => controller.closeModal()}>
                Cancel
              </button>
              <button
                type="button"
                class="fm-btn fm-btn-danger"
                data-testid="fm-confirm-delete-folder"
                disabled={snapshot.busyAction !== null}
                onClick={() => void controller.confirmDeleteFolder(modal.folder.id)}
              >
                Delete Folder
              </button>
            </div>
        </Dialog>
      )}

      {modal.kind === 'trash' && <TrashDialog snapshot={snapshot} controller={controller} />}

      {modal.kind === 'delete-workflow' && (
        <Dialog data-testid="fm-delete-workflow-modal" onClose={() => controller.closeModal()}>
            <h3 style={{ margin: 0 }}>Delete Workflow “{modal.workflow.name}”?</h3>
            {snapshot.error && (
              <ErrorBanner
                error={snapshot.error}
                onDismiss={() => controller.dismissError()}
              />
            )}
            <p style={{ margin: 0 }}>
              This will permanently delete this archived workflow from n8n and remove any Managed
              Folder assignment. This action cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" class="fm-btn" onClick={() => controller.closeModal()}>
                Cancel
              </button>
              <button
                type="button"
                class="fm-btn fm-btn-danger"
                data-testid="fm-confirm-delete-workflow"
                disabled={snapshot.busyAction !== null}
                onClick={() => void controller.deleteWorkflow(modal.workflow)}
              >
                Delete Workflow
              </button>
            </div>
        </Dialog>
      )}

      {modal.kind === 'edit-tags' && (
        <TagsEditorModal
          workflow={modal.workflow}
          allTags={snapshot.tags}
          error={snapshot.error}
          busy={snapshot.busyAction !== null}
          onDismissError={() => controller.dismissError()}
          onClose={() => controller.closeModal()}
          onSave={(tagNames) => controller.saveWorkflowTags(modal.workflow, tagNames)}
        />
      )}
    </LayersContext.Provider>
  );
}
