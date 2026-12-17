import { createFloatingMascot, type FloatingMascot } from './float.js';
import { freeSpace, hasNoMascot, isCovered } from './free-space.js';
import { createGuard } from './guard.js';
import { watchHostUi } from './host-signals.js';

declare global {
  interface Window {
    /** For trying it out in the console: __n8nMascotDebug.set('error') */
    __n8nMascotDebug?: FloatingMascot;
  }
}

export interface ActopusLauncherOptions {
  onActivate: () => void;
  onError?: () => void;
}

export interface ActopusLauncherHandle {
  setModalOpen: (open: boolean) => void;
  setPath: (nextPath: string) => void;
  destroy: () => void;
}

export function mountActopusMascot(options: ActopusLauncherOptions): ActopusLauncherHandle {
  let mascot: FloatingMascot | null = null;
  let path = window.location.pathname;
  let modalOpen = false;
  let timer = 0;
  let destroyed = false;

  const guard = createGuard(() => {
    if (destroyed) return;
    destroyed = true;
    window.clearInterval(timer);
    mascot?.destroy();
    mascot = null;
    try {
      options.onError?.();
    } catch {
      // Ignore fallback handler error
    }
  });

  const sit = guard(() => {
    if (!mascot) return;
    const off = modalOpen || hasNoMascot(path);
    if (!off) mascot.fit(freeSpace(mascot.corner));
    mascot.cover(off || isCovered(mascot.rect));
  });

  const start = guard(() => {
    if (destroyed) return;
    window.__n8nMascotDebug = mascot = createFloatingMascot(sit, guard, () => {
      options.onActivate();
    });
    sit();
    timer = window.setInterval(() => {
      if (!document.hidden) sit();
    }, 500);
  });

  if (window.top === window.self) {
    guard(() =>
      watchHostUi(
        {
          run: (state) => mascot?.set(state),
          page: (next) => {
            path = next;
            sit();
          },
        },
        guard,
      ),
    )();
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
  }

  return {
    setModalOpen(open: boolean) {
      modalOpen = open;
      sit();
    },
    setPath(nextPath: string) {
      path = nextPath;
      sit();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.clearInterval(timer);
      mascot?.destroy();
      mascot = null;
    },
  };
}
