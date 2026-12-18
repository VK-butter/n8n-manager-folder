// Keys, clipboard and focus of the Command Hub window, by the rules of ADR-0006 (3, 4) as ADR-0007 changes them:
// the window covers n8n's sidebar, and Tab goes round inside it.
import type { CoverRules } from '../hub/host-layout.js';

const KEY_EVENTS = ['keydown', 'keyup', 'copy', 'cut', 'paste'];
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]';
const codeOf = (e: Event) => (e as KeyboardEvent).code || (e as KeyboardEvent).key;

export function guardWindow({ rules, shadow, frame, focusHome, onError }: {
  rules: CoverRules;
  shadow(): ShadowRoot | null;
  frame(): HTMLElement | null; // the window while it is open, else null
  focusHome(): void; // the picked tab
  onError(err: unknown): void;
}): () => void {
  const contained = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    try {
      fn(...args);
    } catch (err) {
      onError(err);
    }
  };
  const heldInHost = new Set<string>(); // keys that n8n saw go down and not yet come up
  let lastFocus: HTMLElement | null = null; // in the window
  let movingFocus = false;

  const holdInHost = (e: KeyboardEvent) => void heldInHost.add(codeOf(e));

  /** Tab and Shift+Tab go round: from the last control to the first and back. */
  const goRound = (e: KeyboardEvent, root: ShadowRoot, win: HTMLElement) => {
    const controls = [...win.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
    if (controls.length === 0) return;
    const at = controls.indexOf(root.activeElement as HTMLElement);
    const next = e.shiftKey ? (at <= 0 ? controls.at(-1) : null) : at === -1 || at === controls.length - 1 ? controls[0] : null;
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  /**
   * n8n listens on document in both phases, so keys and the clipboard are stopped on window, before document. The browser's
   * default action is not affected. Inside the window a copy of the key is sent to where it was pressed: it is not
   * composed, so it cannot leave the Shadow Root.
   */
  const shield = contained((e: Event) => {
    if (e.type === 'keyup' && heldInHost.delete(codeOf(e))) return; // n8n saw it go down, and waits for this
    const win = frame();
    if (!win || rules.isForHost(e)) return;
    e.stopPropagation();
    if (e.type === 'keydown' && !(e as KeyboardEvent).repeat) heldInHost.delete(codeOf(e)); // a repeat is still the press that n8n saw
    const root = shadow();
    const path = e.composedPath();
    if (e.type !== 'keydown' || !root) return;
    const { key, code, location, repeat, isComposing, ctrlKey, shiftKey, altKey, metaKey } = e as KeyboardEvent;
    if (path.includes(root)) {
      const held = { key, code, location, repeat, isComposing, ctrlKey, shiftKey, altKey, metaKey };
      const isFree = path[0]!.dispatchEvent(new KeyboardEvent('keydown', { ...held, bubbles: true, cancelable: true }));
      if (!isFree) return e.preventDefault();
    }
    if (key === 'Tab' && !(ctrlKey || altKey || metaKey) && (!path.includes(root) || win.contains(root.activeElement))) {
      goRound(e as KeyboardEvent, root, win);
    }
  });

  /**
   * Takes focus back from what the window covers, where Enter and Space would press a button that nobody sees: to where it
   * was in the window, or else the picked tab. Once per focus event, after n8n's own listeners, so that a focus trap of n8n's
   * has the last word.
   */
  const keepFocus = contained((e: FocusEvent) => {
    if (!frame() || movingFocus || !rules.isFocusLost(e)) return;
    movingFocus = true;
    try {
      if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
      else focusHome();
    } finally {
      movingFocus = false;
    }
  });

  const track = (e: Event) => {
    const target = e.composedPath()[0];
    if (target instanceof HTMLElement && frame()?.getRootNode() === target.getRootNode()) lastFocus = target;
  };

  for (const type of KEY_EVENTS) window.addEventListener(type, shield, true);
  document.addEventListener('keydown', holdInHost, true); // hears only what the shield and our shortcuts let through
  window.addEventListener('focusin', keepFocus); // after n8n's own listeners, which are on document
  window.addEventListener('focusin', track, true);
  return () => {
    for (const type of KEY_EVENTS) window.removeEventListener(type, shield, true);
    document.removeEventListener('keydown', holdInHost, true);
    window.removeEventListener('focusin', keepFocus);
    window.removeEventListener('focusin', track, true);
  };
}
