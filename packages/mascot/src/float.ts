// The floating figure: sits in a corner, shows what the run is doing, can be dragged, paused and hidden.
import alarm from './motions/alarm.js';
import cheer from './motions/cheer.js';
import drift from './motions/drift.js';
import hello from './motions/hello.js';
import jet from './motions/jet.js';
import sleep from './motions/sleep.js';
import think from './motions/think.js';
import work from './motions/work.js';
import type { Guard } from './guard.js';
import type { Motion } from './pose.js';
import { loadPrefs, savePrefs, type Corner } from './prefs.js';
import { createActopus, svgEl, type Actopus } from './rig.js';

const LOOPS = { idle: drift, running: work, waiting: think, success: cheer, error: alarm } satisfies Record<string, Motion>;
export type State = keyof typeof LOOPS;

const SIZE = 88;
const MARGIN = 14;
const SLEEP_AFTER = 180; // seconds without a run
const FREEZE_AFTER = 60; // seconds asleep before it stops drawing: a forgotten tab costs nothing

const CSS = `
:host { position: fixed; inset: 0; z-index: 1000; pointer-events: none; transition: opacity .25s; }
:host([data-away]) { opacity: 0; visibility: hidden; transition: opacity .25s, visibility 0s .25s; }
[hidden] { display: none !important; }
#pet { position: absolute; left: 0; top: 0; width: ${SIZE}px; height: ${SIZE}px; will-change: transform; user-select: none; }
#pet.swim { transition: transform 2s cubic-bezier(.45,.05,.25,1); }
#pet.nudge { transition: transform .6s cubic-bezier(.45,.05,.25,1); }
#body { width: 100%; height: 100%; border-radius: 28%; touch-action: none; }
/* only the figure takes the pointer, not its box, shadow or effects: the canvas behind stays usable */
#body svg { pointer-events: none; }
#body .figure { pointer-events: visiblePainted; cursor: grab; }
#pet.drag .figure { cursor: grabbing; }
/* the buttons wait a moment before they leave, so the pointer can cross the gap */
#tools {
  position: absolute; top: 50%; right: 100%; padding: 0 4px; display: grid; gap: 6px; transform: translateY(-50%);
  pointer-events: auto; opacity: 0; visibility: hidden; transition: opacity .15s .4s, visibility 0s .55s;
}
:host([data-corner$="l"]) #tools { right: auto; left: 100%; }
#pet:hover #tools, #pet:has(:focus-visible) #tools { opacity: 1; visibility: visible; transition-delay: 0s; }
#pet.drag #tools, :host([data-away]) #pet #tools { visibility: hidden; transition: none; }
button { all: unset; box-sizing: border-box; cursor: pointer; }
#tools button { width: 24px; height: 24px; border-radius: 50%; background: #23232b; box-shadow: 0 0 0 1px #ffffff40; color: #fff; }
#tools button:hover { background: #45454f; }
#tools svg { display: block; width: 100%; height: 100%; fill: currentColor; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
/* hidden, it peeks from behind the edge */
#back {
  position: absolute; right: 0; bottom: 36px; width: 24px; height: 44px; border-radius: 14px 0 0 14px; pointer-events: auto;
  background: radial-gradient(circle at 9px 19px, #fff 2.6px, #0000 3.1px), radial-gradient(circle at 18px 19px, #fff 2.6px, #0000 3.1px),
    linear-gradient(200deg, #fe8a43, #fe4a77);
}
:host([data-corner^="t"]) #back { bottom: auto; top: 36px; }
:host([data-corner$="l"]) #back { right: auto; left: 0; transform: scaleX(-1); }
#body:focus-visible, button:focus-visible { outline: 2px solid #fe5e64; outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) { :host, #pet, #tools { transition-duration: 0s !important; } }
`;

const ICONS = {
  pause: 'M9 8V16M15 8V16',
  play: 'M9.5 8L16 12L9.5 16Z',
  hide: 'M8.5 8.5L15.5 15.5M15.5 8.5L8.5 15.5',
};

export interface FloatingMascot {
  readonly host: HTMLElement;
  readonly pet: Actopus;
  readonly state: State;
  readonly corner: Corner;
  /** Where it sits, or is on its way to. */
  readonly rect: DOMRect;
  set(next: State): void;
  moveTo(corner: Corner): void;
  /** Keep to the part of the window that the Host UI leaves free: pixels from its top, right, bottom and left edge. */
  fit(edges: number[]): void;
  /** Step out of sight while the Host UI needs the spot. It starts out of sight. */
  cover(on: boolean): void;
  destroy(): void;
}

function applyDefaultShadowStyles(root: ShadowRoot, cssText: string): void {
  try {
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in root) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(cssText);
      root.adoptedStyleSheets = [sheet];
      return;
    }
  } catch {
    // Fallback to <style>
  }
  const style = document.createElement('style');
  const nonce = document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce;
  if (nonce) style.nonce = nonce;
  style.textContent = cssText;
  root.appendChild(style);
}

export function createFloatingMascot(
  onCorner: () => void,
  guard: Guard,
  onActivate?: () => void,
  injectStyles?: (root: ShadowRoot, cssText: string) => void,
): FloatingMascot {
  const prefs = loadPrefs();
  const listeners = new AbortController();
  const listen = <K extends keyof GlobalEventHandlersEventMap>(
    target: EventTarget,
    type: K,
    fn: (e: GlobalEventHandlersEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) => target.addEventListener(type, guard(fn) as EventListener, { ...options, signal: listeners.signal });

  const host = document.createElement('div');
  host.setAttribute('data-n8n-mascot-host', '');
  host.setAttribute('data-away', '');
  const root = host.attachShadow({ mode: 'open' });
  (injectStyles ?? applyDefaultShadowStyles)(root, CSS);

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, parent: ParentNode, label?: string) => {
    const e = document.createElement(tag);
    e.id = id;
    if (label) e.setAttribute('aria-label', label);
    parent.append(e);
    return e;
  };
  const wrap = make('div', 'pet', root);
  // not a <button>: some browsers do not pass pointer events on to what is drawn inside one
  const body = make('div', 'body', wrap, onActivate ? 'Open the Command Hub' : 'Wave to Actopus');
  if (onActivate) body.title = 'Command Hub (Alt+A)';
  body.tabIndex = 0;
  body.setAttribute('role', 'button');
  const tools = make('div', 'tools', wrap);
  const pauseButton = make('button', 'pause', tools);
  const hideButton = make('button', 'hide', tools, 'Hide Actopus');
  const backButton = make('button', 'back', root, 'Show Actopus');
  const pauseIcon = svgEl('path', {}, svgEl('svg', { viewBox: '0 0 24 24' }, pauseButton));
  svgEl('path', { d: ICONS.hide }, svgEl('svg', { viewBox: '0 0 24 24' }, hideButton));
  hideButton.title = 'Hide';
  backButton.title = 'Show Actopus';
  document.body.append(host);

  const pet = createActopus(body, drift, guard);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let state: State = 'idle';
  let covered = true;
  let inset = '';
  let timer = 0;
  let x = 0;
  let y = 0;

  // ---------- what it plays ----------
  const later = (fn: () => void, seconds: number) => {
    clearTimeout(timer);
    timer = window.setTimeout(guard(fn), seconds * 1000);
  };
  const show = (loop: Motion, fade?: number) => {
    if (covered || prefs.hidden) return pet.pause();
    pet.resume();
    pet.play(loop, fade);
  };
  /** Show what the state asks for, until the next state or until it has been idle for long. */
  const settle = () => {
    clearTimeout(timer);
    show(LOOPS[state]);
    if (state === 'success') later(() => enter('idle'), cheer.seconds);
    if (state === 'idle') later(doze, SLEEP_AFTER);
  };
  const enter = (next: State) => {
    state = next;
    settle();
  };
  const doze = () => {
    show(sleep, 1.4);
    later(() => pet.pause(), FREEZE_AFTER);
  };
  const once = (loop: Motion, seconds = loop.seconds) => {
    show(loop, 0.35);
    later(settle, seconds);
  };

  // ---------- paused and hidden, remembered in this browser ----------
  const apply = () => {
    const calm = prefs.paused ?? reducedMotion.matches;
    pet.setCalm(calm);
    pauseIcon.setAttribute('d', calm ? ICONS.play : ICONS.pause);
    pauseButton.title = calm ? 'Play' : 'Pause';
    pauseButton.setAttribute('aria-label', `${pauseButton.title} Actopus`);
    wrap.hidden = prefs.hidden;
    backButton.hidden = !prefs.hidden;
    settle();
  };
  listen(reducedMotion, 'change', apply);
  listen(pauseButton, 'click', () => {
    prefs.paused = !(prefs.paused ?? reducedMotion.matches);
    savePrefs(prefs);
    apply();
  });
  const hide = (hidden: boolean) => {
    const focused = root.activeElement !== null; // by keyboard, see the mousedown listener below
    prefs.hidden = hidden;
    savePrefs(prefs);
    apply();
    if (focused) (hidden ? backButton : body).focus();
  };
  listen(hideButton, 'click', () => hide(true));
  listen(backButton, 'click', () => {
    hide(false);
    greet();
  });

  // ---------- where it sits ----------
  const place = (how: 'swim' | 'nudge' | 'drag' | '') => {
    wrap.className = how;
    wrap.style.transform = `translate(${x}px, ${y}px)`;
  };
  const spot = (corner: Corner): [number, number] => [
    corner[1] === 'r' ? host.clientWidth - SIZE - MARGIN : MARGIN,
    corner[0] === 'b' ? host.clientHeight - SIZE - MARGIN : MARGIN,
  ];
  const moveTo = (corner: Corner) => {
    const [toX, toY] = spot(corner);
    const far = Math.hypot(toX - x, toY - y);
    [x, y] = [toX, toY];
    host.dataset.corner = prefs.corner = corner;
    savePrefs(prefs);
    place('swim');
    if (far > SIZE) once(jet, 1.85); // a little less than the swim itself
    else settle();
    onCorner();
  };
  // the free space changed (window, log panel, a toast): slide along, except on the very first look
  let placed = false;
  const resized = new ResizeObserver(guard(() => {
    if (grab || !host.clientWidth) return;
    const [toX, toY] = spot(prefs.corner);
    if (toX !== x || toY !== y) {
      [x, y] = [toX, toY];
      place(placed ? 'nudge' : '');
    }
    placed = true;
  }));

  // ---------- drag and click ----------
  let grab: { dx: number; dy: number; fromX: number; fromY: number; moved: boolean } | null = null;
  let dragged = false; // swallow the click that ends a drag
  listen(body, 'pointerdown', (e) => {
    if (e.button !== 0) return;
    grab = { dx: e.clientX - x, dy: e.clientY - y, fromX: e.clientX, fromY: e.clientY, moved: false };
    dragged = false;
    body.setPointerCapture(e.pointerId);
  });
  listen(body, 'pointermove', (e) => {
    if (!grab || (!grab.moved && Math.hypot(e.clientX - grab.fromX, e.clientY - grab.fromY) < 6)) return;
    if (!grab.moved) {
      grab.moved = dragged = true;
      clearTimeout(timer);
      show(jet, 0.3);
    }
    x = e.clientX - grab.dx;
    y = e.clientY - grab.dy;
    place('drag');
  });
  const drop = () => {
    const moved = grab?.moved;
    grab = null;
    if (!moved) return;
    const low = y + SIZE / 2 > host.clientHeight / 2;
    const right = x + SIZE / 2 > host.clientWidth / 2;
    moveTo(`${low ? 'b' : 't'}${right ? 'r' : 'l'}`);
  };
  listen(body, 'pointerup', drop);
  listen(body, 'pointercancel', drop);
  /** It waves back; a click also acknowledges how the last run ended. */
  const greet = () => {
    if (state === 'error' || state === 'success') state = 'idle';
    once(hello);
  };
  listen(body, 'click', () => {
    if (!dragged) {
      greet();
      onActivate?.();
    }
    dragged = false;
  });
  listen(body, 'keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    greet();
    onActivate?.();
  });
  // The mouse never takes the focus away from what the person was doing in n8n. Once the keyboard is on the Mascot,
  // the keys that work its controls are not canvas shortcuts (in n8n Tab adds a node); every other key stays n8n's.
  listen(root, 'mousedown', (e) => e.preventDefault());
  for (const type of ['keydown', 'keyup'] as const) {
    listen(root, type, (e) => {
      if (['Tab', 'Enter', ' '].includes(e.key)) e.stopPropagation();
    });
  }
  listen(window, 'pointermove', (e) => pet.lookAt(e.clientX, e.clientY), { capture: true, passive: true });

  [x, y] = spot(prefs.corner);
  host.dataset.corner = prefs.corner;
  place('');
  resized.observe(host);
  apply();

  return {
    host,
    pet,
    get state() {
      return state;
    },
    get corner() {
      return prefs.corner;
    },
    get rect() {
      const h = host.getBoundingClientRect();
      return new DOMRect(h.left + x, h.top + y, SIZE, SIZE);
    },
    set(next) {
      if (next !== state || next === 'idle') enter(next);
    },
    moveTo,
    fit(edges) {
      const next = edges.map((v) => `${Math.round(v)}px`).join(' ');
      if (next !== inset) host.style.inset = inset = next;
    },
    cover(on) {
      if (on === covered) return;
      covered = on;
      host.toggleAttribute('data-away', on);
      settle();
    },
    destroy() {
      clearTimeout(timer);
      listeners.abort();
      resized.disconnect();
      pet.pause();
      host.remove();
    },
  };
}
