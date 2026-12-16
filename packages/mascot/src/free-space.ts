// Finds the part of the window that the Host UI leaves free, on the canvas of n8n 2.x and 3.x.
import type { Corner } from './prefs.js';

const BAR = 46; // height or width of a floating button row with its margin

const boxes = (selector: string) =>
  [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect()).filter((b) => b.width && b.height);

/** Pages without workflows: signing in and up, and the bare preview. */
export const hasNoMascot = (path: string) =>
  /^\/(signin|signup|setup|forgot-password|change-password|mfa|workflows\/demo)(\/|$)/.test(path);

/** Pixels to keep off the window's top, right, bottom and left edge: inside the canvas, clear of toasts, buttons and the node list. */
export function freeSpace(corner: Corner): [number, number, number, number] {
  const right = corner[1] === 'r';
  const low = corner[0] === 'b';
  const [canvas] = boxes('[data-test-id="canvas-wrapper"]');
  let [t, r, b, l] = canvas
    ? [canvas.top, window.innerWidth - canvas.right, window.innerHeight - canvas.bottom, canvas.left]
    : [0, 0, 0, 0];
  if (right) for (const list of boxes('[data-test-id="node-creator"]')) r = Math.max(r, window.innerWidth - list.left);
  if (right && low) {
    const notice = document
      .querySelector('[data-n8n-folder-fallback-toast]')
      ?.shadowRoot?.querySelector('.toast')
      ?.getBoundingClientRect(); // the folder plugin's own
    for (const toast of [...boxes('.el-notification'), ...(notice ? [notice] : [])]) {
      if (toast.top > window.innerHeight / 2) b = Math.max(b, window.innerHeight - toast.top);
    }
  }
  if (canvas && low && !right) b += BAR; // zoom buttons
  if (canvas && right && !low) r += BAR; // canvas toolbar
  return [t, r, b, l];
}

/** The node panel or a dialog lies over this place. */
export const isCovered = (place: DOMRect) =>
  boxes('[data-test-id="ndv"], [role="dialog"], .el-overlay').some(
    (d) => d.right > place.left && d.left < place.right && d.bottom > place.top && d.top < place.bottom,
  );
