import { createFloatingMascot, type FloatingMascot } from './float.js';
import { freeSpace, hasNoMascot, isCovered } from './free-space.js';
import { createGuard } from './guard.js';
import { watchHostUi, type HostSignalHandle } from './host-signals.js';

declare global {
  interface Window {
    /** For trying it out in the console: __n8nMascotDebug.set('error') */
    __n8nMascotDebug?: FloatingMascot;
  }
}

export interface ActopusLauncherOptions {
  onActivate: () => void;
  onError?: () => void;
  injectStyles?: (root: ShadowRoot, cssText: string) => void;
  isHiddenPath?: (path: string) => boolean;
  getExtraObstructions?: () => DOMRect[];
  externalRouteUpdates?: boolean;
}

export interface ActopusLauncherHandle {
  setModalOpen: (open: boolean) => void;
  setPath: (nextPath: string, store?: unknown) => void;
  destroy: () => void;
}

export function mountActopusMascot(options: ActopusLauncherOptions): ActopusLauncherHandle {
  let mascot: FloatingMascot | null = null;
  let signals: HostSignalHandle | null = null;
  let path = window.location.pathname;
  let modalOpen = false;
  let timer = 0;
  let destroyed = false;
  const checkHiddenPath = options.isHiddenPath ?? hasNoMascot;

  const cleanupResources = () => {
    window.clearInterval(timer);
    signals?.destroy();
    signals = null;
    mascot?.destroy();
    mascot = null;
    if (window.__n8nMascotDebug) {
      delete window.__n8nMascotDebug;
    }
  };

  const guard = createGuard(() => {
    if (destroyed) return;
    destroyed = true;
    cleanupResources();
    try {
      options.onError?.();
    } catch {
      // Ignore fallback handler error
    }
  });

  const sit = guard(() => {
    if (!mascot) return;
    const off = modalOpen || checkHiddenPath(path);
    if (!off) mascot.fit(freeSpace(mascot.corner, options.getExtraObstructions?.() ?? []));
    mascot.cover(off || isCovered(mascot.rect));
  });

  const start = guard(() => {
    if (destroyed) return;
    window.__n8nMascotDebug = mascot = createFloatingMascot(
      sit,
      guard,
      () => options.onActivate(),
      options.injectStyles,
    );
    sit();
    timer = window.setInterval(() => {
      if (!document.hidden) sit();
    }, 500);
  });

  const onDomReady = () => start();

  if (window.top === window.self) {
    guard(() => {
      signals = watchHostUi(
        {
          run: (state) => mascot?.set(state),
          page: (next) => {
            path = next;
            sit();
          },
        },
        guard,
        { listenRouteChange: !options.externalRouteUpdates },
      );
    })();
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  } else {
    try {
      options.onError?.();
    } catch {
      // Ignore fallback handler error
    }
  }

  return {
    setModalOpen(open: boolean) {
      modalOpen = open;
      sit();
    },
    setPath(nextPath: string, store?: unknown) {
      if (destroyed) return;
      if (signals) {
        signals.notifyPath(nextPath, store);
      } else {
        path = nextPath;
        sit();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      document.removeEventListener('DOMContentLoaded', onDomReady);
      cleanupResources();
    },
  };
}
