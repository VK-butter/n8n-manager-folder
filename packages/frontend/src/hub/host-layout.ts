// The only file of the hub that knows n8n's page: its dialogs, menus and theme. It never changes a node of n8n's.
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
 * The rules for keys and focus while a window of ours lies over n8n (ADR-0006, 3 and 4). `hostAttr` marks the element of the
 * document that holds it.
 */
export function coverRules(hostAttr: string) {
  /** Our surface is above this element at the middle of its part in the window, or no part of it is there. */
  const isBehindPage = (el: Element): boolean => {
    const middle = middleOf(el);
    if (!middle) return true;
    const stack = document.elementsFromPoint(...middle); // all, because a dialog can lie over both
    const page = stack.findIndex((n) => n.hasAttribute(hostAttr));
    return page !== -1 && !stack.slice(0, page).some((n) => el.contains(n) || n.contains(el));
  };
  const kept = `[${hostAttr}]`;

  /**
   * An element of n8n's that we cover. What is in a dialog or menu above us is not:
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
