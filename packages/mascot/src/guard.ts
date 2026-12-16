/** Wraps a function so that nothing it throws gets out. */
export type Guard = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => void;

/**
 * The Mascot is decoration: at its first error it leaves, with one note in the console. For that, every way into its
 * code is wrapped: n8n's hooks and messages (n8n does not guard those calls), events, timers, observers and frames.
 */
export function createGuard(leave: () => void): Guard {
  let broken = false;
  return (fn) => (...args) => {
    if (broken) return;
    try {
      fn(...args);
    } catch (err) {
      broken = true;
      console.warn('[n8n-manager-folder] Mascot removed itself:', err);
      leave();
    }
  };
}
