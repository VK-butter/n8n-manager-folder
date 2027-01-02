// What lies open in the folder window, and the one place that decides what Escape closes.
import { createContext, type ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef } from 'preact/hooks';
import type { CommandHubController } from '../domain/command-hub-controller.js';

export interface Layers {
  /** Registers an open rename or new folder field. Returns the call that unregisters it. */
  openField(close: () => void): () => void;
  /** Where focus goes when the control that it should go back to is gone. */
  setHome(focus: (() => void) | null): void;
  focusHome(): void;
  /** Closes one thing: a dialog, then the workflow menu, then the newest field, then the window. False when nothing was open. */
  closeOne(controller: CommandHubController): boolean;
}

export function createLayers(): Layers {
  const fields: Array<() => void> = [];
  let home: (() => void) | null = null;
  return {
    openField(close) {
      fields.push(close);
      return () => {
        const at = fields.lastIndexOf(close);
        if (at !== -1) fields.splice(at, 1);
      };
    },
    setHome(focus) {
      home = focus;
    },
    focusHome() {
      home?.();
    },
    closeOne(controller) {
      const { modal, openWorkflowMenuId, modalOpen } = controller.getSnapshot();
      if (modal.kind !== 'none') controller.closeModal();
      else if (openWorkflowMenuId !== null) controller.setOpenWorkflowMenuId(null);
      else if (!modalOpen) return false;
      else if (fields.length > 0) fields.pop()!();
      else controller.closeHub();
      return true;
    },
  };
}

export const LayersContext = createContext<Layers>(createLayers());

/** The element that has focus, also inside Shadow Roots. */
function deepActive(root: Document | ShadowRoot): HTMLElement | null {
  let el = root.activeElement as HTMLElement | null;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
  return el;
}

/** Focus is on a control of n8n's, for example in a dialog above the window. There it belongs to the user. */
export function isFocusInN8n(el: HTMLElement): boolean {
  const now = document.activeElement;
  return !!now && now !== document.body && now !== (el.getRootNode() as ShadowRoot).host && !el.getRootNode().contains(now);
}

/**
 * Gives focus back when the element closes: to the control that had focus when it opened, or else to the window.
 * Only when focus was in the element or got lost, so that a click somewhere else keeps its focus.
 */
export function useFocusReturn(ref: { current: HTMLElement | null }, openedBy?: HTMLElement | null) {
  const layers = useContext(LayersContext);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = el.getRootNode() as Document | ShadowRoot;
    const opener = openedBy ?? deepActive(root);
    return () => {
      const now = deepActive(root);
      if (now && now !== document.body && !el.contains(now)) return;
      if (opener?.isConnected && opener !== document.body && !el.contains(opener)) opener.focus({ preventScroll: true });
      else layers.focusHome();
    };
  }, []);
}

/** A rename or new folder field: Escape closes it before the window. */
export function useEscapable(close: () => void) {
  const layers = useContext(LayersContext);
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => layers.openField(() => latest.current()), []);
}

export function InlineField({ close, children, ...props }: { close: () => void; children: ComponentChildren } & Record<string, unknown>) {
  const ref = useRef<HTMLDivElement>(null);
  useEscapable(close);
  useFocusReturn(ref);
  return (
    <div ref={ref} {...props}>
      {children}
    </div>
  );
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** A dialog of ours: takes focus when it opens, keeps it inside while it is open, and gives it back when it closes. */
export function Dialog({ onClose, children, ...props }: { onClose: () => void; children: ComponentChildren } & Record<string, unknown>) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref);
  const lastFocus = useRef<Element | null>(null);
  const focusStart = () => {
    const el = ref.current!;
    // A field first, and never the button that deletes
    const start =
      el.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled)') ??
      el.querySelector<HTMLElement>('button:not(:disabled):not(.fm-btn-danger):not([aria-label="Close"])') ??
      el.querySelector<HTMLElement>(FOCUSABLE);
    start?.focus({ preventScroll: true });
  };
  useLayoutEffect(focusStart, []);
  // When the control with focus is gone, for example a row that a refresh removed
  useLayoutEffect(() => {
    if (!lastFocus.current || lastFocus.current.isConnected) return;
    lastFocus.current = null;
    const el = ref.current!;
    const now = deepActive(el.getRootNode() as Document | ShadowRoot);
    if ((!now || now === document.body) && !isFocusInN8n(el)) focusStart();
  });
  const keepTab = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const el = ref.current!;
    const controls = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (controls.length === 0) return;
    const now = deepActive(el.getRootNode() as ShadowRoot);
    const at = now ? controls.indexOf(now) : -1;
    const next = e.shiftKey ? (at <= 0 ? controls.at(-1) : null) : at === -1 || at === controls.length - 1 ? controls[0] : null;
    if (!next) return;
    e.preventDefault();
    next.focus();
  };
  return (
    <div class="fm-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="fm-modal"
        role="dialog"
        aria-modal="true"
        onKeyDown={keepTab}
        onFocusCapture={(e: FocusEvent) => void (lastFocus.current = e.target as Element)}
        onClick={(e) => e.stopPropagation()}
        {...props}
      >
        {children}
      </div>
    </div>
  );
}
