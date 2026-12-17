// The only file of the hub that knows n8n's page: its sidebar, its canvas and its theme. It never changes a node of n8n's.
import { h, render } from 'preact';
import { HUB_ENTRY_ATTR, injectShadowStyles, isAuthenticatedAppPath } from '../host/version-and-anchors.js';
import { ActopusMark } from '../ui/Icons.js';

const HOME_ITEM = '[data-test-id="project-home-menu-item"]';
const CONTROLS = 'input, textarea, select, [contenteditable], [role="dialog"], .el-overlay, [data-test-id="ndv"]';
const CANVAS = '[data-test-id="canvas-wrapper"]';

export const warn = (err: unknown) => console.warn('[n8n-manager-folder] Command Hub stopped after an error:', err);

/** For code that runs in n8n's events and timers: an error leaves one warning, and `onError` cleans up. */
export function contained<A extends unknown[]>(fn: (...args: A) => void, onError: () => void): (...args: A) => void {
  return (...args) => {
    try {
      fn(...args);
    } catch (err) {
      warn(err);
      onError();
    }
  };
}

/** A field or a dialog of n8n's. What is typed there is n8n's. Ours are in Shadow Roots. */
export const inHostControl = (target: EventTarget | null): boolean =>
  target instanceof Element && target.getRootNode() === document && target.closest(CONTROLS) !== null;

/** The canvas itself, where keys delete, copy and add nodes. */
export const inHostCanvas = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(CANVAS) !== null && !inHostControl(target);

// Sizes and colours follow n8n's own menu items: 3.x tokens, then 2.x tokens, then safe values.
const ENTRY_CSS = `
  :host { display: block; flex: none; width: 100%; }
  div { container-type: inline-size; padding: 6px; }
  button {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    height: 32px;
    padding: 4px;
    border: 0;
    border-radius: var(--radius, 4px);
    background: none;
    color: var(--text-color, var(--color--text, #71747a));
    font: 400 var(--font-size--sm, 14px)/1.2 var(--font-family, system-ui, sans-serif);
    text-align: left;
    cursor: pointer;
  }
  button:hover, button[aria-current] {
    background: var(--color--background--light-1, rgba(127, 127, 127, 0.16));
    color: var(--color--text--shade-1, inherit);
  }
  button:focus-visible { outline: 2px solid var(--focus--outline-color, currentColor); outline-offset: -1px; }
  svg { flex: none; width: 24px; }
  span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  @container (max-width: 64px) {
    button { gap: 0; justify-content: center; }
    span { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); }
  }
`;

export function mountSidebarEntry({ nonce, onClick, onHostNavigation }: {
  nonce: string;
  onClick(): void;
  onHostNavigation(): void;
}): { setCurrent(open: boolean): void; destroy(): void } {
  const host = document.createElement('div');
  let timer: ReturnType<typeof setInterval> | undefined;
  let belowHome = false;

  const destroy = () => {
    clearInterval(timer);
    document.removeEventListener('click', watchClick, true);
    host.remove();
  };

  const place = contained(() => {
    if (!isAuthenticatedAppPath(window.location.pathname)) return host.remove();
    if (host.isConnected && belowHome) return;
    const menu = document.getElementById('side-menu');
    if (!menu) return;
    let item = menu.querySelector(HOME_ITEM);
    while (item && item.parentElement !== menu) item = item.parentElement;
    belowHome = item !== null;
    if (item) item.after(host);
    else if (!host.isConnected) menu.append(host);
  }, destroy);

  // Going to the page that is already open fires no routeChange. This only listens.
  const watchClick = contained((e: MouseEvent) => {
    const item = e.target instanceof Element && e.target.closest('a[href], [role="menuitem"]');
    if (item && item.closest('#sidebar, #side-menu')) onHostNavigation();
  }, destroy);

  const setCurrent = contained((open: boolean) => {
    if (!host.shadowRoot) return;
    const button = { type: 'button', title: 'Command Hub (Alt+H)', 'aria-current': open ? 'page' : undefined, onClick } as const;
    render(h('div', null, h('button', button, h(ActopusMark, { size: 16 }), h('span', null, 'Command Hub'))), host.shadowRoot);
  }, destroy);

  document.addEventListener('click', watchClick, true);
  // n8n builds a new sidebar when it goes from the overview to the editor and back.
  timer = setInterval(place, 1000);
  contained(() => {
    host.setAttribute(HUB_ENTRY_ATTR, 'true');
    injectShadowStyles(host.attachShadow({ mode: 'open' }), ENTRY_CSS, nonce);
    setCurrent(false);
    place();
  }, destroy)();
  return { setCurrent, destroy };
}

/** Where the page goes: from the right edge and the top of the sidebar, or the whole window without one. */
export function watchPageArea(onChange: (area: { left: number; top: number }) => void): () => void {
  let sidebar: HTMLElement | null = null;
  const update = () => {
    const found = document.getElementById('sidebar');
    if (found !== sidebar) {
      sizes?.disconnect();
      if (found) sizes?.observe(found);
      sidebar = found;
    }
    const box = found?.getBoundingClientRect();
    onChange(box?.width ? { left: box.right, top: box.top } : { left: 0, top: 0 });
  };
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
  window.addEventListener('resize', update);
  update();
  return () => {
    window.removeEventListener('resize', update);
    sizes?.disconnect();
  };
}

/** Calls back with n8n's theme now, and again whenever n8n changes it. */
export function watchHostTheme(onChange: (theme: 'dark' | 'light') => void): () => void {
  const update = () => {
    const theme = document.body.getAttribute('data-theme') || document.documentElement.getAttribute('data-theme');
    const isLight =
      theme === 'light' ||
      document.body.classList.contains('theme-light') ||
      (!theme &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: light)').matches);
    onChange(isLight ? 'light' : 'dark');
  };
  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update);
  for (const node of [document.body, document.documentElement]) {
    observer?.observe(node, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  }
  update();
  return () => observer?.disconnect();
}
