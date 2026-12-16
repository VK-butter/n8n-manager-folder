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

let mascot: FloatingMascot | null = null;
let path = window.location.pathname;
let timer = 0;

const guard = createGuard(() => {
  window.clearInterval(timer);
  mascot?.destroy();
});

const sit = guard(() => {
  if (!mascot) return;
  const off = hasNoMascot(path);
  if (!off) mascot.fit(freeSpace(mascot.corner));
  mascot.cover(off || isCovered(mascot.rect));
});

const start = guard(() => {
  window.__n8nMascotDebug = mascot = createFloatingMascot(sit, guard);
  sit();
  // ponytail: looks at the layout twice a second instead of observing five n8n panels whose names change between versions
  timer = window.setInterval(() => {
    if (!document.hidden) sit();
  }, 500);
});

// n8n also previews workflows in an iframe of itself: one mascot is enough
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
