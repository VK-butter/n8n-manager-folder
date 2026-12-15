import { h, render } from 'preact';
import {
  BUILTIN_SMART_GROUPS,
  deriveWorkflowPrefillFromRule,
  type ManagedFolder,
  type SmartGroup,
  type SmartGroupRule,
  type WorkflowSummary,
} from '@n8n-fm/shared';
import tokensCss from '../styles/tokens.css?inline';
import { EmbeddedFolderView } from '../ui/EmbeddedFolderView.js';
import { PortalRoot } from '../ui/PortalRoot.js';
import { SidebarTree } from '../ui/SidebarTree.js';
import type { PluginState } from '../ui/state.js';
import { FolderApiClient } from './folder-api-client.js';
import { N8nRestClient } from './n8n-client.js';
import {
  consumePendingView,
  loadPrefs,
  savePendingView,
  savePrefs,
  type ActiveFolderView,
} from './prefs.js';
import {
  detectHostVersion,
  GracefulFallbackController,
  HIDDEN_ATTR,
  injectShadowStyles,
  isSidebarBearingPath,
  PORTAL_HOST_ATTR,
  readCspNonce,
  resolveHostAnchors,
  restoreNativeMainContent,
  TREE_HOST_ATTR,
  VIEW_HOST_ATTR,
} from './version-and-anchors.js';

interface ExternalHooksRegistry {
  main?: {
    routeChange?: Array<(store: unknown, metadata?: unknown) => void | Promise<void>>;
  };
  workflow?: {
    afterUpdate?: Array<(store: unknown, metadata?: unknown) => void | Promise<void>>;
    published?: Array<(store: unknown, metadata?: unknown) => void | Promise<void>>;
    unpublished?: Array<(store: unknown, metadata?: unknown) => void | Promise<void>>;
  };
  [key: string]: Record<string, Array<(store: unknown, metadata?: unknown) => void | Promise<void>>> | undefined;
}

declare global {
  interface Window {
    n8nExternalHooks?: ExternalHooksRegistry;
    __n8nFolderManagerDebug?: {
      triggerFallback: (reason?: string) => void;
    };
  }
}

export interface HostController {
  destroy: () => void;
  triggerFallback: (reason: string) => void;
}

function getVueRouter(): { push: (path: string) => Promise<unknown> | void } | null {
  const el = document.getElementById('app') as
    | (HTMLElement & {
        __vue_app__?: { config?: { globalProperties?: { $router?: { push: (p: string) => void } } } };
      })
    | null;
  return el?.__vue_app__?.config?.globalProperties?.$router ?? null;
}

function navigateTo(path: string): void {
  const router = getVueRouter();
  if (router?.push) {
    try {
      void router.push(path);
      return;
    } catch {
      // Fallback to hard navigation below
    }
  }
  window.location.assign(path);
}

function ensureGlobalHideStyle(nonce: string): HTMLStyleElement {
  const existing = document.querySelector<HTMLStyleElement>('style[data-n8n-fm-global="true"]');
  if (existing) return existing;
  const style = document.createElement('style');
  style.setAttribute('data-n8n-fm-global', 'true');
  if (nonce) style.nonce = nonce;
  style.textContent = `[${HIDDEN_ATTR}="true"] { display: none !important; }`;
  (document.head || document.documentElement).appendChild(style);
  return style;
}

export function startPlugin(): HostController {
  const versionInfo = detectHostVersion();
  const nonce = readCspNonce();
  const fallback = new GracefulFallbackController(versionInfo, nonce);
  const folderApi = new FolderApiClient();
  const n8nApi = new N8nRestClient(versionInfo.restEndpointPrefix);

  let state: PluginState = {
    loading: false,
    error: null,
    folders: [],
    assignments: [],
    pins: [],
    smartGroups: [],
    workflows: [],
    tags: [],
    activeView: null,
    collapsedRail: false,
    flyoutOpen: false,
    prefs: loadPrefs(),
    modal: { kind: 'none' },
  };

  let treeHost: HTMLElement | null = null;
  let treeShadow: ShadowRoot | null = null;
  let viewHost: HTMLElement | null = null;
  let viewShadow: ShadowRoot | null = null;
  let portalHost: HTMLElement | null = null;
  let portalShadow: ShadowRoot | null = null;
  let currentSideMenu: HTMLElement | null = null;
  let currentMainContent: HTMLElement | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let domObserver: MutationObserver | null = null;
  let preflightTimer: number | null = null;
  let dataLoaded = false;
  let loadingPromise: Promise<void> | null = null;
  let pendingRouteView: ActiveFolderView | null = consumePendingView();

  const updateState = (patch: Partial<PluginState>) => {
    state = { ...state, ...patch };
    renderAll();
  };

  const setPref = (patch: Partial<PluginState['prefs']>) => {
    const nextPrefs = { ...state.prefs, ...patch };
    savePrefs(nextPrefs);
    updateState({ prefs: nextPrefs });
  };

  const syncMainContentVisibility = () => {
    if (!currentMainContent || !document.contains(currentMainContent)) return;
    if (!state.activeView || state.prefs.pluginHidden) {
      restoreNativeMainContent(currentMainContent);
      if (viewHost) viewHost.style.display = 'none';
      return;
    }

    ensureGlobalHideStyle(nonce);
    Array.from(currentMainContent.children).forEach((child) => {
      if (child !== viewHost) {
        child.setAttribute(HIDDEN_ATTR, 'true');
      }
    });

    if (!viewHost || !currentMainContent.contains(viewHost)) {
      viewHost = document.createElement('div');
      viewHost.setAttribute(VIEW_HOST_ATTR, 'true');
      viewHost.style.width = '100%';
      viewHost.style.height = '100%';
      viewHost.style.flex = '1';
      viewHost.style.minHeight = '0';
      viewShadow = viewHost.attachShadow({ mode: 'open' });
      injectShadowStyles(viewShadow, tokensCss, nonce);
      currentMainContent.appendChild(viewHost);
    }
    viewHost.style.display = 'flex';
  };

  const refreshData = async (): Promise<void> => {
    if (fallback.isTriggered()) return;
    if (loadingPromise) return loadingPromise;

    loadingPromise = (async () => {
      updateState({ loading: true, error: null });
      try {
        const [boot, tags] = await Promise.all([folderApi.bootstrap(), n8nApi.listTags()]);
        const workflows = await n8nApi.listWorkflows(tags);
        dataLoaded = true;
        updateState({
          loading: false,
          error: null,
          folders: boot.folders,
          assignments: boot.assignments,
          pins: boot.pins,
          smartGroups: boot.smartGroups,
          tags,
          workflows,
        });
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 401) {
          // User has not signed in yet; remain silent until login completes
          updateState({ loading: false, error: null });
        } else {
          updateState({
            loading: false,
            error: err instanceof Error ? err.message : 'Unable to reach Folder Service',
          });
        }
      } finally {
        loadingPromise = null;
      }
    })();

    return loadingPromise;
  };

  const resolveTagIdsByName = async (tagNames: string[]): Promise<string[]> => {
    const existingByName = new Map(state.tags.map((t) => [t.name.toLowerCase(), t]));
    const ids: string[] = [];
    for (const raw of tagNames) {
      const name = raw.trim();
      if (!name) continue;
      let tag = existingByName.get(name.toLowerCase());
      if (!tag) {
        tag = await n8nApi.createTag(name);
        existingByName.set(name.toLowerCase(), tag);
      }
      ids.push(tag.id);
    }
    return ids;
  };

  const openView = (view: ActiveFolderView) => {
    if (window.location.pathname.startsWith('/workflow/')) {
      pendingRouteView = view;
      savePendingView(view);
      updateState({ flyoutOpen: false });
      navigateTo('/home/workflows');
      return;
    }
    updateState({ activeView: view, flyoutOpen: false });
    syncMainContentVisibility();
  };

  const openWorkflow = (workflowId: string) => {
    updateState({ activeView: null, flyoutOpen: false });
    syncMainContentVisibility();
    navigateTo(`/workflow/${encodeURIComponent(workflowId)}`);
  };

  const sidebarActions = {
    onSelectView: openView,
    onOpenWorkflow: openWorkflow,
    onToggleExpand: (folderId: string) => {
      const set = new Set(state.prefs.expandedFolderIds);
      if (set.has(folderId)) set.delete(folderId);
      else set.add(folderId);
      setPref({ expandedFolderIds: Array.from(set) });
    },
    onCreateFolder: async (name: string, parentId: string | null) => {
      const created = await folderApi.createFolder({ name, parentId });
      const expanded = new Set(state.prefs.expandedFolderIds);
      if (parentId) expanded.add(parentId);
      savePrefs({ ...state.prefs, expandedFolderIds: Array.from(expanded) });
      updateState({
        folders: [...state.folders, created],
        prefs: { ...state.prefs, expandedFolderIds: Array.from(expanded) },
      });
    },
    onRenameFolder: async (folderId: string, name: string) => {
      const updated = await folderApi.updateFolder(folderId, { name });
      updateState({
        folders: state.folders.map((f) => (f.id === folderId ? updated : f)),
      });
    },
    onRequestDeleteFolder: (folder: ManagedFolder) => {
      const childCount = state.folders.filter((f) => f.parentId === folder.id).length;
      const workflowCount = state.assignments.filter((a) => a.folderId === folder.id).length;
      updateState({
        modal: { kind: 'delete-folder', folder, childCount, workflowCount },
      });
    },
    onAssignWorkflow: async (workflowId: string, folderId: string | null) => {
      const res = await folderApi.assignWorkflow(workflowId, folderId);
      const filtered = state.assignments.filter((a) => a.workflowId !== workflowId);
      updateState({
        assignments: res.assignment ? [...filtered, res.assignment] : filtered,
      });
    },
    onTogglePin: async (targetType: 'folder' | 'workflow', targetId: string) => {
      const existing = state.pins.find(
        (p) => p.targetType === targetType && p.targetId === targetId
      );
      if (existing) {
        await folderApi.deletePin(existing.id);
        updateState({ pins: state.pins.filter((p) => p.id !== existing.id) });
      } else {
        const created = await folderApi.createPin({ targetType, targetId });
        updateState({ pins: [...state.pins, created] });
      }
    },
    onTogglePluginHidden: () => {
      const nextHidden = !state.prefs.pluginHidden;
      const nextPrefs = { ...state.prefs, pluginHidden: nextHidden };
      savePrefs(nextPrefs);
      updateState({
        prefs: nextPrefs,
        activeView: nextHidden ? null : state.activeView,
        flyoutOpen: false,
      });
      syncMainContentVisibility();
    },
    onToggleFlyout: (open: boolean) => {
      updateState({ flyoutOpen: open });
    },
    onOpenSmartGroupModal: (editing?: SmartGroup) => {
      updateState({ modal: { kind: 'smart-group', editing }, flyoutOpen: false });
    },
  };

  const folderViewActions = {
    onCreateWorkflow: async () => {
      let name: string | undefined;
      let tagIds: string[] = [];
      let targetFolderId: string | null = null;

      if (state.activeView?.kind === 'folder') {
        targetFolderId = state.activeView.folderId;
      } else if (state.activeView?.kind === 'smart-group') {
        const allGroups = [...BUILTIN_SMART_GROUPS, ...state.smartGroups];
        const groupId = state.activeView.groupId;
        const sg = allGroups.find((g) => g.id === groupId);
        if (sg) {
          const prefill = deriveWorkflowPrefillFromRule(sg.rule);
          if (prefill.namePrefix) {
            name = `${prefill.namePrefix}workflow_${Date.now().toString(36)}`;
          }
          if (prefill.tagNames.length > 0) {
            tagIds = await resolveTagIdsByName(prefill.tagNames);
          }
        }
      }

      const created = await n8nApi.createWorkflow({ name, tagIds });
      if (targetFolderId) {
        await folderApi.assignWorkflow(created.id, targetFolderId);
      }
      await refreshData();
      openWorkflow(created.id);
    },
    onOpenWorkflow: openWorkflow,
    onAssignWorkflow: sidebarActions.onAssignWorkflow,
    onTogglePublish: async (workflow: WorkflowSummary) => {
      await n8nApi.togglePublish(workflow, !workflow.active);
      await refreshData();
    },
    onRenameWorkflow: async (workflow: WorkflowSummary, name: string) => {
      if (!name.trim()) return;
      await n8nApi.renameWorkflow(workflow.id, name, workflow.checksum);
      await refreshData();
    },
    onDuplicateWorkflow: async (workflowId: string) => {
      const created = await n8nApi.duplicateWorkflow(workflowId);
      if (state.activeView?.kind === 'folder') {
        await folderApi.assignWorkflow(created.id, state.activeView.folderId);
      }
      await refreshData();
    },
    onArchiveToggle: async (workflow: WorkflowSummary) => {
      if (workflow.isArchived) {
        await n8nApi.unarchiveWorkflow(workflow.id);
      } else {
        await n8nApi.archiveWorkflow(workflow);
      }
      await refreshData();
    },
    onDeleteWorkflow: async (workflow: WorkflowSummary) => {
      await n8nApi.deleteWorkflow(workflow);
      await folderApi.deleteAssignment(workflow.id);
      await refreshData();
    },
    onTogglePinWorkflow: (workflowId: string) => sidebarActions.onTogglePin('workflow', workflowId),
    onOpenBulkOrganizer: () => updateState({ modal: { kind: 'bulk-organizer' } }),
    onOpenTagsModal: (workflow: WorkflowSummary) =>
      updateState({ modal: { kind: 'edit-tags', workflow } }),
    onToggleShowArchived: () => setPref({ showArchived: !state.prefs.showArchived }),
    onChangeSort: (sortBy: 'updatedAt' | 'name') => setPref({ sortBy }),
    onReconcileOrphans: async (candidateIds: string[]) => {
      const res = await folderApi.reconcile(candidateIds);
      if (res.removedWorkflowIds.length > 0) {
        const removed = new Set(res.removedWorkflowIds);
        updateState({
          assignments: state.assignments.filter((a) => !removed.has(a.workflowId)),
          pins: state.pins.filter(
            (p) => !(p.targetType === 'workflow' && removed.has(p.targetId))
          ),
        });
      }
    },
    onCloseView: () => {
      updateState({ activeView: null });
      syncMainContentVisibility();
    },
  };

  function renderAll(): void {
    if (fallback.isTriggered()) return;
    try {
      syncMainContentVisibility();
      if (treeShadow) {
        render(h(SidebarTree, { state, actions: sidebarActions }), treeShadow);
      }
      if (viewShadow && state.activeView && !state.prefs.pluginHidden) {
        render(h(EmbeddedFolderView, { state, actions: folderViewActions }), viewShadow);
      }
      if (portalShadow) {
        render(
          h(PortalRoot, {
            state,
            sidebarActions,
            onCloseModal: () => updateState({ modal: { kind: 'none' } }),
            onConfirmDeleteFolder: async (folderId) => {
              await folderApi.deleteFolder(folderId);
              const boot = await folderApi.bootstrap();
              const nextView =
                state.activeView?.kind === 'folder' && state.activeView.folderId === folderId
                  ? ({ kind: 'all' } as const)
                  : state.activeView;
              updateState({
                folders: boot.folders,
                assignments: boot.assignments,
                pins: boot.pins,
                activeView: nextView,
              });
            },
            onSaveSmartGroup: async (name, rule: SmartGroupRule, existingId?: string) => {
              if (existingId) {
                const updated = await folderApi.updateSmartGroup(existingId, { name, rule });
                updateState({
                  smartGroups: state.smartGroups.map((g) => (g.id === existingId ? updated : g)),
                });
              } else {
                const created = await folderApi.createSmartGroup({ name, rule });
                updateState({ smartGroups: [...state.smartGroups, created] });
              }
            },
            onDeleteSmartGroup: async (id) => {
              await folderApi.deleteSmartGroup(id);
              const nextView =
                state.activeView?.kind === 'smart-group' && state.activeView.groupId === id
                  ? ({ kind: 'all' } as const)
                  : state.activeView;
              updateState({
                smartGroups: state.smartGroups.filter((g) => g.id !== id),
                activeView: nextView,
              });
            },
            onBulkMove: async (workflowIds, folderId) => {
              await folderApi.bulkAssign(workflowIds, folderId);
              const boot = await folderApi.bootstrap();
              updateState({ assignments: boot.assignments });
            },
            onBulkArchive: async (workflowIds, archive) => {
              const byId = new Map(state.workflows.map((w) => [w.id, w]));
              for (const id of workflowIds) {
                const wf = byId.get(id);
                if (!wf) continue;
                if (archive && !wf.isArchived) await n8nApi.archiveWorkflow(wf);
                if (!archive && wf.isArchived) await n8nApi.unarchiveWorkflow(wf.id);
              }
              await refreshData();
            },
            onBulkAddTag: async (workflowIds, tagName) => {
              const [tagId] = await resolveTagIdsByName([tagName]);
              if (!tagId) return;
              const byId = new Map(state.workflows.map((w) => [w.id, w]));
              for (const id of workflowIds) {
                const wf = byId.get(id);
                if (!wf) continue;
                const nextIds = Array.from(new Set([...wf.tags.map((t) => t.id), tagId]));
                await n8nApi.setWorkflowTags(wf.id, nextIds);
              }
              await refreshData();
            },
            onSaveWorkflowTags: async (workflow, tagNames) => {
              const ids = await resolveTagIdsByName(tagNames);
              await n8nApi.setWorkflowTags(workflow.id, ids);
              await refreshData();
            },
          }),
          portalShadow
        );
      }
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'Render exception');
    }
  }

  function ensurePortalMounted(): void {
    if (portalHost && document.contains(portalHost)) return;
    if (!document.body) return;
    portalHost = document.createElement('div');
    portalHost.setAttribute(PORTAL_HOST_ATTR, 'true');
    portalShadow = portalHost.attachShadow({ mode: 'open' });
    injectShadowStyles(portalShadow, tokensCss, nonce);
    document.body.appendChild(portalHost);
  }

  function mountToAnchorsIfReady(): boolean {
    if (fallback.isTriggered()) return false;
    const anchors = resolveHostAnchors();
    if (!anchors) return false;

    if (preflightTimer !== null) {
      window.clearTimeout(preflightTimer);
      preflightTimer = null;
    }

    ensurePortalMounted();
    const { sideMenu, mainContent } = anchors;
    currentMainContent = mainContent;

    if (currentSideMenu !== sideMenu || !treeHost || !sideMenu.contains(treeHost)) {
      currentSideMenu = sideMenu;

      if (resizeObserver) resizeObserver.disconnect();
      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const collapsed = entry.contentRect.width <= 64;
          if (collapsed !== state.collapsedRail) {
            updateState({ collapsedRail: collapsed, flyoutOpen: collapsed ? state.flyoutOpen : false });
          }
        }
      });
      resizeObserver.observe(sideMenu);

      const initialCollapsed = sideMenu.getBoundingClientRect().width > 0 && sideMenu.getBoundingClientRect().width <= 64;

      treeHost = document.createElement('div');
      treeHost.setAttribute(TREE_HOST_ATTR, 'true');
      treeHost.style.flex = '1 1 auto';
      treeHost.style.minHeight = '0';
      treeHost.style.display = 'flex';
      treeHost.style.flexDirection = 'column';
      treeShadow = treeHost.attachShadow({ mode: 'open' });
      injectShadowStyles(treeShadow, tokensCss, nonce);

      // Insert after scroll area containing project-home-menu-item when present, or before bottom menu
      const projectHomeItem = sideMenu.querySelector('[data-test-id="project-home-menu-item"]');
      let insertAfter: Element | null = null;
      if (projectHomeItem) {
        let cur: Element | null = projectHomeItem;
        while (cur && cur.parentElement !== sideMenu) {
          cur = cur.parentElement;
        }
        insertAfter = cur;
      }

      if (insertAfter && insertAfter.parentElement === sideMenu) {
        insertAfter.insertAdjacentElement('afterend', treeHost);
      } else {
        sideMenu.appendChild(treeHost);
      }

      const handleNativeNavClick = (ev: Event) => {
        const target = ev.target as Element | null;
        if (!target) return;
        if (treeHost && treeHost.contains(target)) return;
        if (target.closest('a[href], [role="menuitem"], [data-test-id$="-menu-item"]')) {
          if (state.activeView) {
            updateState({ activeView: null, flyoutOpen: false });
            syncMainContentVisibility();
          }
        }
      };
      sideMenu.addEventListener('click', handleNativeNavClick, true);
      fallback.registerCleanup(() => sideMenu.removeEventListener('click', handleNativeNavClick, true));

      if (initialCollapsed !== state.collapsedRail) {
        state = { ...state, collapsedRail: initialCollapsed };
      }
    }

    if (pendingRouteView && !window.location.pathname.startsWith('/workflow/')) {
      const next = pendingRouteView;
      pendingRouteView = null;
      state = { ...state, activeView: next };
    }

    renderAll();

    if (!dataLoaded) {
      void refreshData();
    }
    return true;
  }

  function checkSimulatedFallbackParam(): boolean {
    try {
      const params = new URLSearchParams(window.location.search);
      const reason = params.get('n8n_fm_simulate_fallback');
      if (reason && reason.trim().length > 0) {
        fallback.trigger(reason.trim());
        return true;
      }
    } catch {
      // Ignore URL parse errors
    }
    return false;
  }

  function schedulePreflightCheck(): void {
    if (fallback.isTriggered()) return;
    if (checkSimulatedFallbackParam()) return;
    if (!isSidebarBearingPath(window.location.pathname)) {
      if (preflightTimer !== null) {
        window.clearTimeout(preflightTimer);
        preflightTimer = null;
      }
      return;
    }

    if (mountToAnchorsIfReady()) return;

    if (preflightTimer === null) {
      preflightTimer = window.setTimeout(() => {
        preflightTimer = null;
        if (!fallback.isTriggered() && isSidebarBearingPath(window.location.pathname)) {
          if (!resolveHostAnchors()) {
            fallback.trigger('Required #side-menu / #content DOM anchors not found');
          }
        }
      }, 5000);
    }
  }

  const handlePopState = () => {
    try {
      if (state.activeView) {
        updateState({ activeView: null });
        syncMainContentVisibility();
      }
      schedulePreflightCheck();
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'popstate error');
    }
  };
  window.addEventListener('popstate', handlePopState);
  fallback.registerCleanup(() => window.removeEventListener('popstate', handlePopState));

  fallback.registerCleanup(() => {
    if (resizeObserver) resizeObserver.disconnect();
    if (domObserver) domObserver.disconnect();
    if (preflightTimer !== null) window.clearTimeout(preflightTimer);
  });

  // Register synchronous external hooks in <head> before Vue mounts
  window.n8nExternalHooks = window.n8nExternalHooks || {};
  window.n8nExternalHooks.main = window.n8nExternalHooks.main || {};
  window.n8nExternalHooks.main.routeChange = window.n8nExternalHooks.main.routeChange || [];
  window.n8nExternalHooks.main.routeChange.push(() => {
    try {
      if (state.activeView && !pendingRouteView) {
        state = { ...state, activeView: null, flyoutOpen: false };
      }
      syncMainContentVisibility();
      schedulePreflightCheck();
      if (isSidebarBearingPath(window.location.pathname)) {
        void refreshData();
      }
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'routeChange hook failed');
    }
  });

  window.n8nExternalHooks.workflow = window.n8nExternalHooks.workflow || {};
  for (const op of ['afterUpdate', 'published', 'unpublished'] as const) {
    window.n8nExternalHooks.workflow[op] = window.n8nExternalHooks.workflow[op] || [];
    window.n8nExternalHooks.workflow[op]!.push(() => {
      try {
        if (dataLoaded) void refreshData();
      } catch (err) {
        fallback.trigger(err instanceof Error ? err.message : `${op} hook failed`);
      }
    });
  }

  const startObserver = () => {
    if (!document.body || domObserver || fallback.isTriggered()) return;
    domObserver = new MutationObserver(() => {
      try {
        if (!fallback.isTriggered() && isSidebarBearingPath(window.location.pathname)) {
          mountToAnchorsIfReady();
        }
      } catch (err) {
        fallback.trigger(err instanceof Error ? err.message : 'MutationObserver error');
      }
    });
    domObserver.observe(document.body, { childList: true, subtree: true });
    schedulePreflightCheck();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }

  window.__n8nFolderManagerDebug = {
    triggerFallback: (reason = 'manual-debug-trigger') => fallback.trigger(reason),
  };

  return {
    destroy: () => fallback.trigger('manual-destroy'),
    triggerFallback: (reason: string) => fallback.trigger(reason),
  };
}
