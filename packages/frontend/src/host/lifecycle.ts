import { Component, h, render, type ComponentChildren } from 'preact';
import { mountActopusMascot, type ActopusLauncherHandle } from '@n8n-fm/mascot';
import tokensCss from '../styles/tokens.css?inline';
import { CommandHubController, type CommandHubSnapshot, type HubTab } from '../domain/command-hub-controller.js';
import type { WorkflowSummary } from '../domain/workflows.js';
import { createScheduleTab } from '../hub/command-hub.js';
import { createTriggerRead } from '../hub/trigger-read.js';
import hubCss from '../hub/hub.css?inline';
import { coverRules, watchHostTheme } from '../hub/host-layout.js';
import { createLayers } from '../ui/layers.js';
import { PortalRoot } from '../ui/PortalRoot.js';
import { guardWindow } from './window-guard.js';
import { FolderApiClient } from './folder-api-client.js';
import { N8nRestClient } from './n8n-client.js';
import { loadPrefs, savePrefs } from './prefs.js';
import {
  detectHostVersion,
  GracefulFallbackController,
  injectShadowStyles,
  isAuthenticatedAppPath,
  PORTAL_HOST_ATTR,
  readCspNonce,
  subscribeExternalHook,
} from './host-runtime.js';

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
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const SHORTCUTS: Record<string, HubTab | undefined> = { KeyA: 'workflow', KeyS: 'schedule' };

/** An error in the frame, the Folder Panel or a dialog, whatever started the redraw. A page catches its own. */
class WindowBoundary extends Component<{ onError(err: unknown): void; children?: ComponentChildren }, { failed: boolean }> {
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(err: unknown) {
    queueMicrotask(() => this.props.onError(err)); // not in the middle of the redraw that the Fallback ends
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function startPlugin(): HostController {
  const versionInfo = detectHostVersion();
  const nonce = readCspNonce();
  const fallback = new GracefulFallbackController(versionInfo, nonce);

  let portalHost: HTMLElement | null = null;
  let portalShadow: ShadowRoot | null = null;
  let mascotHandle: ActopusLauncherHandle | null = null;
  let path = window.location.pathname; // the router tells it before the address changes

  const n8nApi = new N8nRestClient(versionInfo.restEndpointPrefix);
  const layers = createLayers();
  const windowRules = coverRules(PORTAL_HOST_ATTR);
  const controller = new CommandHubController({
    folderService: new FolderApiClient(),
    n8nHost: n8nApi,
    prefsStorage: { load: loadPrefs, save: savePrefs },
    navigateTo,
    isAuthenticatedPath: () => isAuthenticatedAppPath(window.location.pathname),
    onModalOpenChange: (open) => {
      if (!open) schedule.close();
      mascotHandle?.setModalOpen(open);
    },
    onRefreshed: (readFrom) => schedule.sharedChanged(readFrom),
  });

  const ensurePortalMounted = (): void => {
    if (portalHost && document.contains(portalHost)) return;
    if (!document.body) return;
    portalHost = document.createElement('div');
    portalHost.setAttribute(PORTAL_HOST_ATTR, 'true');
    portalHost.className = 'ignore-key-press-canvas'; // n8n looks for it on the focused element, and sees only this one
    fallback.registerCleanup(
      watchHostTheme((theme) => {
        portalHost?.setAttribute('data-theme', theme);
        schedule.setTheme(theme);
      }, () => {}),
    );
    portalShadow = portalHost.attachShadow({ mode: 'open' });
    // Every selector of the Schedule page starts with a ch- class, and the window's own rules leave .ch-root alone
    injectShadowStyles(portalShadow, `${tokensCss}\n${hubCss}`, nonce);
    const shadow = portalShadow;
    // Ends the timers, animations and listeners of the pages
    fallback.registerCleanup(() => render(null, shadow));
    document.body.appendChild(portalHost);
  };

  const renderSnapshot = (snapshot: CommandHubSnapshot): void => {
    if (fallback.isTriggered()) return;
    try {
      ensurePortalMounted();
      if (!portalShadow) return;
      const onError = (err: unknown) => fallback.trigger(err instanceof Error ? err.message : 'Render exception');
      const launcherHidden = !isAuthenticatedAppPath(path);
      render(h(WindowBoundary, { onError }, h(PortalRoot, { snapshot, controller, layers, schedule, launcherHidden })), portalShadow);
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'Render exception');
    }
  };

  fallback.registerCleanup(controller.subscribe(renderSnapshot));

  const checkSimulatedFallbackParam = (): boolean => {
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
  };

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

  const readTriggers = createTriggerRead((workflows) => n8nApi.listTriggers(workflows));

  const schedule = createScheduleTab({
    n8nApi,
    readTriggers,
    shared: () => {
      const snapshot = controller.getSnapshot();
      return { ...snapshot, error: snapshot.loadError };
    },
    refreshShared: async () => {
      if (!fallback.isTriggered()) await controller.refreshData();
    },
    whenRefreshed: () => controller.whenRefreshed(),
    clearScope: () => controller.setActiveView({ kind: 'all' }),
    switchWorkflow,
    openWorkflow: (id) => controller.openWorkflow(id),
    focusHome: () => layers.focusHome(),
  });

  const handleKeyDown = (e: KeyboardEvent) => {
    try {
      if (fallback.isTriggered()) return;
      const isWindowOpen = controller.getSnapshot().modalOpen;
      if (e.key === 'Escape' && isWindowOpen && windowRules.wantsEscape(e)) return; // n8n's dialog above the window
      if (e.key === 'Escape' && layers.closeOne(controller)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Nobody types in a field that the Command Hub covers
      const isTyping = () => isEditableTarget(e.composedPath()[0] ?? null) && !(isWindowOpen && windowRules.isFromCovered(e));
      // e.code, because e.key is another letter on a Thai keyboard layout
      const tab = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey ? SHORTCUTS[e.code] : undefined;
      if (tab) {
        if (isTyping() || !isAuthenticatedAppPath(window.location.pathname)) return;
        e.preventDefault();
        e.stopPropagation();
        // No input of a dialog is lost, and n8n's dialog stays in front
        const { modal, modalOpen, hubTab } = controller.getSnapshot();
        if (e.repeat || modal.kind !== 'none' || windowRules.hasOpenLayer()) return;
        if (!modalOpen) controller.openHub(tab);
        else if (hubTab === tab) controller.closeHub();
        else {
          controller.pickHubTab(tab);
          layers.focusHome();
        }
      }
    } catch (err) {
      fallback.trigger(err instanceof Error ? err.message : 'Keyboard shortcut error');
    }
  };

  fallback.registerCleanup(
    guardWindow({
      rules: windowRules,
      shadow: () => portalShadow,
      frame: () =>
        controller.getSnapshot().modalOpen ? (portalShadow?.querySelector<HTMLElement>('[data-testid="fm-hub-modal"]') ?? null) : null,
      focusHome: () => layers.focusHome(),
      onError: (err) => fallback.trigger(err instanceof Error ? err.message : 'Command Hub key error'),
    }),
  );
  window.addEventListener('keydown', handleKeyDown, true);
  fallback.registerCleanup(() => window.removeEventListener('keydown', handleKeyDown, true));

  const bootUi = () => {
    if (fallback.isTriggered()) return;
    if (checkSimulatedFallbackParam()) return;

    ensurePortalMounted();
    if (!mascotHandle) {
      try {
        mascotHandle = mountActopusMascot({
          onActivate: () => controller.toggleHub(),
          onError: () => {
            mascotHandle = null;
            controller.setMascotFallback(true);
          },
          injectStyles: (root, css) => injectShadowStyles(root, css, nonce),
          isHiddenPath: (p) => !isAuthenticatedAppPath(p),
          getExtraObstructions: () => {
            const rect = fallback.getToastRect();
            return rect ? [rect] : [];
          },
          externalRouteUpdates: true,
        });
        fallback.registerCleanup(() => {
          mascotHandle?.destroy();
          mascotHandle = null;
        });
      } catch {
        controller.setMascotFallback(true);
      }
    }
    renderSnapshot(controller.getSnapshot());
  };

  // Register synchronous external hooks in <head> before Vue mounts
  fallback.registerCleanup(
    subscribeExternalHook('main', 'routeChange', (store, metadata) => {
      try {
        if (fallback.isTriggered()) return;
        if (checkSimulatedFallbackParam()) return;
        const nextPath =
          (metadata as { to?: { path?: string } } | undefined)?.to?.path ??
          window.location.pathname;
        path = nextPath;
        mascotHandle?.setPath(nextPath, store);
        if (controller.getSnapshot().modalOpen) {
          controller.closeHub();
        } else {
          renderSnapshot(controller.getSnapshot());
        }
      } catch (err) {
        fallback.trigger(err instanceof Error ? err.message : 'routeChange hook failed');
      }
    }),
  );

  for (const op of ['afterUpdate', 'published', 'unpublished'] as const) {
    fallback.registerCleanup(
      subscribeExternalHook('workflow', op, (_store, metadata) => {
        try {
          if (op === 'published') schedule.forget((metadata as { workflowId?: unknown } | null | undefined)?.workflowId);
          if (controller.getSnapshot().modalOpen) {
            void controller.refreshData();
          }
        } catch (err) {
          fallback.trigger(err instanceof Error ? err.message : `${op} hook failed`);
        }
      }),
    );
  }

  if (document.readyState === 'loading') {
    const onReady = () => bootUi();
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
    fallback.registerCleanup(() => document.removeEventListener('DOMContentLoaded', onReady));
  } else {
    bootUi();
  }

  window.__n8nFolderManagerDebug = {
    openModal: () => controller.openHub(),
    closeModal: () => controller.closeHub(),
    triggerFallback: (reason = 'manual-debug-trigger') => fallback.trigger(reason),
  };
  fallback.registerCleanup(() => {
    delete window.__n8nFolderManagerDebug;
  });

  return {
    destroy: () => fallback.trigger('manual-destroy'),
    triggerFallback: (reason: string) => fallback.trigger(reason),
  };
}
