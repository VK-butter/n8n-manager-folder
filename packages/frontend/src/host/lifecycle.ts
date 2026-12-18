import { h, render } from 'preact';
import { mountActopusMascot, type ActopusLauncherHandle } from '@n8n-fm/mascot';
import tokensCss from '../styles/tokens.css?inline';
import { FolderModalController, type FolderModalSnapshot } from '../domain/folder-modal-controller.js';
import type { WorkflowSummary } from '../domain/workflows.js';
import { createCommandHub } from '../hub/command-hub.js';
import { coverRules, isFromCovered, watchHostTheme, wantsEscape } from '../hub/host-layout.js';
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

export function startPlugin(): HostController {
  const versionInfo = detectHostVersion();
  const nonce = readCspNonce();
  const fallback = new GracefulFallbackController(versionInfo, nonce);

  let portalHost: HTMLElement | null = null;
  let portalShadow: ShadowRoot | null = null;
  let mascotHandle: ActopusLauncherHandle | null = null;

  const n8nApi = new N8nRestClient(versionInfo.restEndpointPrefix);
  const layers = createLayers();
  const windowRules = coverRules(PORTAL_HOST_ATTR, { sidebarKept: false });
  const controller = new FolderModalController({
    folderService: new FolderApiClient(),
    n8nHost: n8nApi,
    prefsStorage: { load: loadPrefs, save: savePrefs },
    navigateTo,
    isAuthenticatedPath: () => isAuthenticatedAppPath(window.location.pathname),
    onModalOpenChange: (open) => {
      if (open) commandHub.close();
      mascotHandle?.setModalOpen(open || commandHub.isOpen());
    },
    onRefreshed: (readFrom) => commandHub.sharedChanged(readFrom),
  });

  const ensurePortalMounted = (): void => {
    if (portalHost && document.contains(portalHost)) return;
    if (!document.body) return;
    portalHost = document.createElement('div');
    portalHost.setAttribute(PORTAL_HOST_ATTR, 'true');
    fallback.registerCleanup(watchHostTheme((theme) => portalHost?.setAttribute('data-theme', theme), () => {}));
    portalShadow = portalHost.attachShadow({ mode: 'open' });
    injectShadowStyles(portalShadow, tokensCss, nonce);
    document.body.appendChild(portalHost);
  };

  const renderSnapshot = (snapshot: FolderModalSnapshot): void => {
    if (fallback.isTriggered()) return;
    try {
      ensurePortalMounted();
      if (!portalShadow) return;
      render(h(PortalRoot, { snapshot, controller, layers }), portalShadow);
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

  // Created before the key listener below, so that keys are kept from n8n before they are acted on
  const commandHub = createCommandHub({
    nonce,
    n8nApi,
    shared: () => {
      const snapshot = controller.getSnapshot();
      return { ...snapshot, error: snapshot.loadError };
    },
    refreshShared: async () => {
      if (!fallback.isTriggered()) await controller.refreshData();
    },
    switchWorkflow,
    openWorkflow: (id) => controller.openWorkflow(id),
    onOpenChange: (open) => {
      if (open && controller.getSnapshot().modalOpen) controller.closeHub();
      mascotHandle?.setModalOpen(open);
    },
  });
  fallback.registerCleanup(commandHub.destroy);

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
      if (e.key === 'Escape' && commandHub.isOpen() && !wantsEscape(e)) {
        e.preventDefault();
        e.stopPropagation();
        commandHub.close();
        return;
      }
      // Nobody types in a field that the Command Hub covers
      const isTyping = () =>
        isEditableTarget(e.composedPath()[0] ?? null) &&
        !(commandHub.isOpen() && isFromCovered(e)) &&
        !(isWindowOpen && windowRules.isFromCovered(e));
      // e.code, because e.key is another letter on a Thai keyboard layout
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyA') {
        if (isTyping() || !isAuthenticatedAppPath(window.location.pathname)) return;
        e.preventDefault();
        e.stopPropagation();
        // No input of a dialog is lost, and n8n's dialog stays in front
        const isBusy = controller.getSnapshot().modal.kind !== 'none' || windowRules.hasOpenLayer();
        if (!e.repeat && !isBusy) controller.toggleHub();
      }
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
        mascotHandle?.setPath(nextPath, store);
        commandHub.close();
        if (controller.getSnapshot().modalOpen) {
          controller.closeHub();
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
          if (op === 'published') commandHub.forget((metadata as { workflowId?: unknown } | null | undefined)?.workflowId);
          if (controller.getSnapshot().modalOpen || commandHub.isOpen()) {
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
