import { h, render } from 'preact';
import { mountActopusMascot, type ActopusLauncherHandle } from '@n8n-fm/mascot';
import tokensCss from '../styles/tokens.css?inline';
import { FolderModalController, type FolderModalSnapshot } from '../domain/folder-modal-controller.js';
import { PortalRoot } from '../ui/PortalRoot.js';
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

  const controller = new FolderModalController({
    folderService: new FolderApiClient(),
    n8nHost: new N8nRestClient(versionInfo.restEndpointPrefix),
    prefsStorage: { load: loadPrefs, save: savePrefs },
    navigateTo,
    isAuthenticatedPath: () => isAuthenticatedAppPath(window.location.pathname),
    onModalOpenChange: (open) => mascotHandle?.setModalOpen(open),
  });

  const syncTheme = (): void => {
    if (!portalHost) return;
    const bodyTheme = document.body?.getAttribute('data-theme');
    const htmlTheme = document.documentElement?.getAttribute('data-theme');
    const theme = bodyTheme || htmlTheme;
    const isLight =
      theme === 'light' ||
      Boolean(document.body?.classList.contains('theme-light')) ||
      (!theme &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: light)').matches);
    portalHost.setAttribute('data-theme', isLight ? 'light' : 'dark');
  };

  const ensurePortalMounted = (): void => {
    if (portalHost && document.contains(portalHost)) return;
    if (!document.body) return;
    portalHost = document.createElement('div');
    portalHost.setAttribute(PORTAL_HOST_ATTR, 'true');
    syncTheme();
    portalShadow = portalHost.attachShadow({ mode: 'open' });
    injectShadowStyles(portalShadow, tokensCss, nonce);
    document.body.appendChild(portalHost);

    if (typeof MutationObserver !== 'undefined') {
      const observer = new MutationObserver(() => syncTheme());
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      fallback.registerCleanup(() => observer.disconnect());
    }
  };

  const renderSnapshot = (snapshot: FolderModalSnapshot): void => {
    if (fallback.isTriggered()) return;
    try {
      ensurePortalMounted();
      if (!portalShadow) return;
      render(h(PortalRoot, { snapshot, controller }), portalShadow);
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

  const handleKeyDown = (e: KeyboardEvent) => {
    try {
      if (fallback.isTriggered()) return;
      if (e.key === 'Escape' && controller.handleEscapeKey()) {
        e.preventDefault();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'f') {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        controller.toggleHub();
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
      subscribeExternalHook('workflow', op, () => {
        try {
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
