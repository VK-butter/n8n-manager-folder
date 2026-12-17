import { h, render } from 'preact';
import { mountActopusMascot, type ActopusLauncherHandle } from '@n8n-fm/mascot';
import {
  BUILTIN_SMART_GROUPS,
  deriveWorkflowPrefillFromRule,
  type ManagedFolder,
  type SmartGroup,
  type SmartGroupRule,
  type WorkflowSummary,
} from '@n8n-fm/shared';
import { createCommandHub } from '../hub/command-hub.js';
import { isFromCovered, watchHostTheme, wantsEscape } from '../hub/host-layout.js';
import tokensCss from '../styles/tokens.css?inline';
import { PortalRoot } from '../ui/PortalRoot.js';
import type { PluginState } from '../ui/state.js';
import { FolderApiClient } from './folder-api-client.js';
import { N8nRestClient } from './n8n-client.js';
import { loadPrefs, savePrefs, type ActiveFolderView, type SidebarSectionId, type StageViewMode } from './prefs.js';
import {
  detectHostVersion,
  GracefulFallbackController,
  injectShadowStyles,
  isAuthenticatedAppPath,
  PORTAL_HOST_ATTR,
  readCspNonce,
} from './version-and-anchors.js';

declare global {
  interface Window {
    __n8nFolderManagerDebug?: {
      openModal: () => void;
      closeModal: () => void;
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

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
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
    dependenciesByWorkflow: {},
    selectedNodeId: null,
    showDataTables: false,
    showCredentials: false,
    activeView: { kind: 'all' },
    modalOpen: false,
    mascotFallback: false,
    prefs: loadPrefs(),
    modal: { kind: 'none' },
  };

  let portalHost: HTMLElement | null = null;
  let portalShadow: ShadowRoot | null = null;
  let mascotHandle: ActopusLauncherHandle | null = null;
  let dataLoaded = false;
  let loadingPromise: Promise<void> | null = null;
  let loadAgain = false;
  let signedOut = false;

  const updateState = (patch: Partial<PluginState>) => {
    state = { ...state, ...patch };
    renderAll();
  };

  const setPref = (patch: Partial<PluginState['prefs']>) => {
    const nextPrefs = { ...state.prefs, ...patch };
    savePrefs(nextPrefs);
    updateState({ prefs: nextPrefs });
  };

  const setHubOpen = (open: boolean) => {
    if (fallback.isTriggered()) return;
    if (open && !isAuthenticatedAppPath(window.location.pathname)) return;
    if (open) commandHub.close();
    mascotHandle?.setModalOpen(open || commandHub.isOpen());
    updateState({
      modalOpen: open,
      ...(open ? {} : { modal: { kind: 'none' } }),
    });
    if (open) {
      void refreshData();
    }
  };

  /** A call during a refresh makes it run once more, because the running one may have read the older state. */
  const refreshData = async (): Promise<void> => {
    if (fallback.isTriggered()) return;
    if (loadingPromise) {
      loadAgain = true;
      return loadingPromise;
    }

    loadingPromise = (async () => {
      try {
        let loaded: boolean;
        let readFrom: number;
        do {
          loadAgain = false;
          readFrom = Date.now();
          loaded = await loadOnce();
        } while (loadAgain && !fallback.isTriggered());
        if (loaded) commandHub.sharedChanged(readFrom);
      } finally {
        loadingPromise = null;
      }
    })();

    return loadingPromise;
  };

  const loadOnce = async (): Promise<boolean> => {
    updateState({ loading: true, error: null });
    try {
      const [boot, tags] = await Promise.all([folderApi.bootstrap(), n8nApi.listTags()]);
      const workflows = await n8nApi.listWorkflows(tags);
      const dependenciesByWorkflow = await n8nApi
        .getWorkflowDependencies(workflows.map((w) => w.id))
        .catch(() => ({}));
      dataLoaded = true;
      signedOut = false;
      updateState({
        loading: false,
        error: null,
        folders: boot.folders,
        assignments: boot.assignments,
        pins: boot.pins,
        smartGroups: boot.smartGroups,
        tags,
        workflows,
        dependenciesByWorkflow,
      });
      return true;
    } catch (err) {
      const status = (err as { status?: number }).status;
      signedOut = status === 401;
      if (signedOut) {
        // User has not signed in yet; keep silent until authenticated
        updateState({ loading: false, error: null });
      } else {
        updateState({
          loading: false,
          error: err instanceof Error ? err.message : 'Unable to reach Folder Service',
        });
      }
      return false;
    }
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
    updateState({ activeView: view, selectedNodeId: null });
  };

  const openWorkflow = (workflowId: string) => {
    setHubOpen(false);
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
    onToggleSection: (section: SidebarSectionId) => {
      const set = new Set(state.prefs.collapsedSections);
      if (set.has(section)) set.delete(section);
      else set.add(section);
      setPref({ collapsedSections: Array.from(set) });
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
    onOpenSmartGroupModal: (editing?: SmartGroup) => {
      updateState({ modal: { kind: 'smart-group', editing } });
    },
  };

  const folderViewActions = {
    onSelectView: openView,
    onCreateWorkflow: async () => {
      let name: string | undefined;
      let tagIds: string[] = [];
      let targetFolderId: string | null = null;

      if (state.activeView.kind === 'folder') {
        targetFolderId = state.activeView.folderId;
      } else if (state.activeView.kind === 'smart-group') {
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
      if (state.activeView.kind === 'folder') {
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
    onChangeStageMode: (stageMode: StageViewMode) => setPref({ stageMode }),
    onSelectNode: (selectedNodeId: string | null) => updateState({ selectedNodeId }),
    onToggleDataTables: () => updateState({ showDataTables: !state.showDataTables }),
    onToggleCredentials: () => updateState({ showCredentials: !state.showCredentials }),
    onCloseHub: () => setHubOpen(false),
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
  };

  function renderAll(): void {
    if (fallback.isTriggered()) return;
    try {
      ensurePortalMounted();
      if (!portalShadow) return;
      render(
        h(PortalRoot, {
          state,
          sidebarActions,
          folderViewActions,
          onOpenHub: () => setHubOpen(true),
          onCloseHub: () => setHubOpen(false),
          onCloseModal: () => updateState({ modal: { kind: 'none' } }),
          onConfirmDeleteFolder: async (folderId) => {
            await folderApi.deleteFolder(folderId);
            const boot = await folderApi.bootstrap();
            const nextView =
              state.activeView.kind === 'folder' && state.activeView.folderId === folderId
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
              state.activeView.kind === 'smart-group' && state.activeView.groupId === id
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
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'Render exception');
    }
  }

  function ensurePortalMounted(): void {
    if (portalHost && document.contains(portalHost)) return;
    if (!document.body) return;
    portalHost = document.createElement('div');
    portalHost.setAttribute(PORTAL_HOST_ATTR, 'true');
    fallback.registerCleanup(watchHostTheme((theme) => portalHost?.setAttribute('data-theme', theme), () => {}));
    portalShadow = portalHost.attachShadow({ mode: 'open' });
    injectShadowStyles(portalShadow, tokensCss, nonce);
    document.body.appendChild(portalHost);
  }

  function checkSimulatedFallbackParam(): boolean {
    try {
      const params = new URLSearchParams(window.location.search);
      const reason = params.get('n8n_fm_simulate_fallback');
      if (reason && reason.trim().length > 0) {
        fallback.trigger(reason.trim(), { forceToast: true });
        return true;
      }
    } catch {
      // Ignore URL parse errors
    }
    return false;
  }

  const switchWorkflow = async (workflow: WorkflowSummary, on: boolean, versionId?: string) => {
    if (on && versionId) {
      await n8nApi.activateVersion(workflow.id, versionId, workflow.checksum).catch((err: Error & { status?: number }) => {
        if (err.status !== 404 || err.message !== 'Version not found') throw err;
        throw new Error(
          "The version that was running is no longer in n8n's history. Open the workflow to publish it."
        );
      });
    } else {
      await n8nApi.togglePublish(workflow, on);
    }
  };

  // Created before the key listener below, so that keys are kept from n8n before they are acted on
  const commandHub = createCommandHub({
    nonce,
    n8nApi,
    shared: () =>
      signedOut ? { ...state, error: 'n8n says that you are not signed in. Sign in again.' } : state,
    refreshShared: refreshData,
    switchWorkflow,
    openWorkflow,
    onOpenChange: (open) => {
      if (open && state.modalOpen) setHubOpen(false);
      mascotHandle?.setModalOpen(open);
    },
  });
  fallback.registerCleanup(commandHub.destroy);

  const handleKeyDown = (e: KeyboardEvent) => {
    try {
      if (fallback.isTriggered()) return;
      if (e.key === 'Escape') {
        if (state.modal.kind !== 'none') {
          e.preventDefault();
          updateState({ modal: { kind: 'none' } });
          return;
        }
        if (state.modalOpen) {
          e.preventDefault();
          setHubOpen(false);
          return;
        }
        if (commandHub.isOpen() && !wantsEscape(e)) {
          e.preventDefault();
          e.stopPropagation();
          commandHub.close();
          return;
        }
      }
      // Nobody types in a field that the Command Hub covers
      const isTyping = () => isEditableTarget(e.composedPath()[0] ?? null) && !(commandHub.isOpen() && isFromCovered(e));
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'f') {
        if (isTyping()) return;
        e.preventDefault();
        if (!e.repeat) setHubOpen(!state.modalOpen);
      }
      // e.code, because e.key is another letter on a Thai keyboard layout
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyH') {
        if (isTyping() || !isAuthenticatedAppPath(window.location.pathname)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) commandHub.toggle();
      }
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'Keyboard shortcut error');
    }
  };

  window.addEventListener('keydown', handleKeyDown, true);
  fallback.registerCleanup(() => window.removeEventListener('keydown', handleKeyDown, true));

  const bootUi = () => {
    if (fallback.isTriggered()) return;
    if (checkSimulatedFallbackParam()) return;

    ensurePortalMounted();
    if (!mascotHandle) {
      try {
        mascotHandle = mountActopusMascot({
          onActivate: () => setHubOpen(!state.modalOpen),
          onError: () => {
            mascotHandle = null;
            updateState({ mascotFallback: true });
          },
        });
        fallback.registerCleanup(() => {
          mascotHandle?.destroy();
          mascotHandle = null;
        });
      } catch {
        updateState({ mascotFallback: true });
      }
    }
    renderAll();
  };

  // Register synchronous external hooks in <head> before Vue mounts
  const hooks = (window.n8nExternalHooks = window.n8nExternalHooks || {});
  hooks.main = hooks.main || {};
  hooks.main.routeChange = hooks.main.routeChange || [];
  hooks.main.routeChange.push(() => {
    try {
      if (fallback.isTriggered()) return;
      if (checkSimulatedFallbackParam()) return;
      mascotHandle?.setPath(window.location.pathname);
      commandHub.close();
      if (state.modalOpen) {
        setHubOpen(false);
      }
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'routeChange hook failed');
    }
  });

  hooks.workflow = hooks.workflow || {};
  for (const op of ['afterUpdate', 'published', 'unpublished'] as const) {
    hooks.workflow[op] = hooks.workflow[op] || [];
    hooks.workflow[op]!.push((_store?: unknown, metadata?: unknown) => {
      try {
        if (op === 'published') commandHub.forget((metadata as { workflowId?: unknown } | null | undefined)?.workflowId);
        if (state.modalOpen || commandHub.isOpen()) {
          void refreshData();
        } else {
          dataLoaded = false;
        }
      } catch (err) {
        fallback.trigger(err instanceof Error ? err.message : `${op} hook failed`);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootUi, { once: true });
  } else {
    bootUi();
  }

  window.__n8nFolderManagerDebug = {
    openModal: () => setHubOpen(true),
    closeModal: () => setHubOpen(false),
    triggerFallback: (reason = 'manual-debug-trigger') => fallback.trigger(reason),
  };

  return {
    destroy: () => fallback.trigger('manual-destroy'),
    triggerFallback: (reason: string) => fallback.trigger(reason),
  };
}
