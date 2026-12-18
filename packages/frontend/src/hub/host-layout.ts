// The only file of the hub that knows n8n's page: its sidebar, dialogs, menus and theme. It never changes a node of n8n's.
import { h, render } from 'preact';
import { HUB_ENTRY_ATTR, HUB_HOST_ATTR, injectShadowStyles, isAuthenticatedAppPath } from '../host/host-runtime.js';
import { ActopusMark } from '../ui/Icons.js';

const HOME_ITEM = '[data-test-id="project-home-menu-item"]';
const DIALOGS = 'dialog, [role="dialog"], [role="alertdialog"], .el-overlay';
const CONTROLS = `input, textarea, select, [contenteditable], ${DIALOGS}`;
const MENUS = '[role="menu"], [role="menuitem"], [role="listbox"], [role="option"]';
const LAYERS = `${DIALOGS}, [role="menu"], [role="listbox"], .el-popover`;
const MENU_KEYS = new Set(['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab', 'Escape']);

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

/** The element of the document that an event comes from: for one inside a Shadow Root, its host. */
const sourceOf = (e: Event): Element | undefined =>
  e.composedPath().find((n): n is Element => n instanceof Element && n.getRootNode() === document);

/** A closed dialog still says display: flex; it is the overlay around it that is not displayed. */
const isShown = (el: Element): boolean => {
  for (let n: Element | null = el; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false;
  return getComputedStyle(el).visibility !== 'hidden';
};

/** The middle of the part of this element that is inside the window, or null when no part is. */
const middleOf = (el: Element): [number, number] | null => {
  const box = el.getBoundingClientRect();
  const [left, right] = [Math.max(box.left, 0), Math.min(box.right, window.innerWidth)];
  const [top, bottom] = [Math.max(box.top, 0), Math.min(box.bottom, window.innerHeight)];
  return left < right && top < bottom ? [(left + right) / 2, (top + bottom) / 2] : null;
};

/**
 * The rules for keys and focus while a surface of ours lies over n8n (ADR-0006, 3 and 4). `hostAttr` marks the element of the
 * document that holds it. While n8n's sidebar is kept, it keeps its keys and focus; a window that covers it does not.
 */
export function coverRules(hostAttr: string, { sidebarKept }: { sidebarKept: boolean }) {
  /** Our surface is above this element at the middle of its part in the window, or no part of it is there. */
  const isBehindPage = (el: Element): boolean => {
    const middle = middleOf(el);
    if (!middle) return true;
    const stack = document.elementsFromPoint(...middle); // all, because a dialog can lie over both
    const page = stack.findIndex((n) => n.hasAttribute(hostAttr));
    return page !== -1 && !stack.slice(0, page).some((n) => el.contains(n) || n.contains(el));
  };
  const kept = sidebarKept ? `#sidebar, [${hostAttr}]` : `[${hostAttr}]`;

  /**
   * An element of n8n's that we cover. What is in a kept sidebar, or in a dialog or menu above us, is not:
   * it may be scrolled out of sight, or be a field without a size that n8n draws itself.
   */
  const isCovered = (el: Element): boolean => {
    if (el.closest(kept)) return false;
    for (let layer = el.closest(LAYERS); layer; layer = layer.parentElement?.closest(LAYERS) ?? null) {
      if (!isBehindPage(layer)) return false;
    }
    return isBehindPage(el);
  };

  /**
   * A dialog, menu or popover of n8n's is open above us. n8n keeps closed ones in the document. The menu of its sidebar is
   * always there, and is never above us.
   */
  const hasOpenLayer = (): boolean =>
    [...document.querySelectorAll(LAYERS)].some((el) => !el.closest('#sidebar') && isShown(el) && !isBehindPage(el));

  /** The event comes from something of n8n's that nobody can see. */
  const isFromCovered = (e: Event): boolean => {
    const source = sourceOf(e);
    return source !== undefined && isCovered(source);
  };

  return {
    hasOpenLayer,
    isFromCovered,
    /**
     * Focus has moved to something that we cover, and has to go back.
     * A dialog or menu takes focus before n8n has put it in its place, so one that is nowhere in the window keeps it.
     */
    isFocusLost(e: FocusEvent): boolean {
      const source = sourceOf(e);
      // n8n's own focus trap may have moved it on already
      if (!source || document.activeElement !== source || !isCovered(source)) return false;
      const layer = source.closest(LAYERS);
      return !layer || middleOf(layer) !== null;
    },
    /** Escape belongs to n8n's field, dialog, menu or popover, and not to us. */
    wantsEscape: (e: Event): boolean => (Boolean(sourceOf(e)?.closest(CONTROLS)) && !isFromCovered(e)) || hasOpenLayer(),
    /** n8n hears only what happens in its own fields and dialogs, and the keys that move in its menus. */
    isForHost(e: Event): boolean {
      // n8n sends these to itself: its search button opens the command bar with a Cmd+K. A person's key never has this target.
      if (e.target === document) return true;
      if ((e as KeyboardEvent).key === 'Escape' && hasOpenLayer()) return true;
      const source = sourceOf(e);
      if (!source?.closest(`${CONTROLS}, ${MENUS}`) || isCovered(source)) return false;
      if (source.closest(CONTROLS)) return true;
      const { key, ctrlKey, metaKey, altKey } = e as KeyboardEvent;
      return MENU_KEYS.has(key) && !ctrlKey && !metaKey && !altKey; // Ctrl+Enter runs the workflow on the canvas
    },
  };
}

export type CoverRules = ReturnType<typeof coverRules>;

/** The separate Schedule page, beside n8n's sidebar. */
export const { isFromCovered, isFocusLost, wantsEscape, isForHost } = coverRules(HUB_HOST_ATTR, { sidebarKept: true });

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

export function mountSidebarEntry({ nonce, onClick, onHostNavigation, onCheck }: {
  nonce: string;
  onClick(): void;
  onHostNavigation(): void;
  onCheck(): void; // once a second, after the entry was checked
}): { host: HTMLElement; setCurrent(open: boolean): void; focus(): boolean; destroy(): void } {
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
  timer = setInterval(() => {
    place();
    onCheck();
  }, 1000);
  contained(() => {
    host.setAttribute(HUB_ENTRY_ATTR, 'true');
    injectShadowStyles(host.attachShadow({ mode: 'open' }), ENTRY_CSS, nonce);
    setCurrent(false);
    place();
  }, destroy)();
  return {
    host,
    setCurrent,
    /** False when there is no entry to go to. */
    focus() {
      host.shadowRoot?.querySelector('button')?.focus();
      return document.activeElement === host;
    },
    destroy,
  };
}

/**
 * Where the page goes: from the right edge and the top of the sidebar, or the whole window without one.
 * `update` looks again, for a sidebar that n8n added later.
 */
export function watchPageArea(
  onChange: (area: { left: number; top: number }) => void,
  onError: () => void,
): { update(): void; stop(): void } {
  let sidebar: HTMLElement | null = null;
  const update = contained(() => {
    const found = document.getElementById('sidebar');
    if (found !== sidebar) {
      sizes?.disconnect();
      if (found) sizes?.observe(found);
      sidebar = found;
    }
    const box = found?.getBoundingClientRect();
    onChange(box?.width ? { left: box.right, top: box.top } : { left: 0, top: 0 });
  }, onError);
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
  window.addEventListener('resize', update);
  update();
  return {
    update,
    stop() {
      window.removeEventListener('resize', update);
      sizes?.disconnect();
    },
  };
}

/** Calls back with n8n's theme now, and again whenever n8n changes it. */
export function watchHostTheme(onChange: (theme: 'dark' | 'light') => void, onError: () => void): () => void {
  const update = contained(() => {
    const theme = document.body.getAttribute('data-theme') || document.documentElement.getAttribute('data-theme');
    const isLight =
      theme === 'light' ||
      document.body.classList.contains('theme-light') ||
      (!theme &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: light)').matches);
    onChange(isLight ? 'light' : 'dark');
  }, onError);
  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update);
  for (const node of [document.body, document.documentElement]) {
    observer?.observe(node, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  }
  update();
  return () => observer?.disconnect();
}
