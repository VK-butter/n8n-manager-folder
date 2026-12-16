import { osc, blink, hold, ramp, keys, lerp, type Motion } from '../pose.js';

// 0.0 s  eyes front, all nodes dark, the head on its slow way over to the left; the wrench dips before it moves
// 0.3 s  eyes drift up right, the wrench swings up beside the temple
// 1.1 s  the nodes swell together from the middle out (left to right is how `work` shows progress), all lit from 1.8 to 4.0 s
// 1.7 s  tap, 2.5 s tap again, and it stays leaning there
// 3.3 s  blink, eyes up left; the wrench lets go, then the head tilts right
// 4.9 s  eyes front as the last nodes go out
const loop = (f: (p: number) => number) => (p: number) => f(p - Math.floor(p));
const lean = loop((p) => keys([[0.2, -8], [0.6, -8], [0.78, 6], [0.87, 6], [1.2, -8]], p < 0.2 ? p + 1 : p));
const lift = loop((p) => hold(p, 0.05, 0.225, 0.59, 0.79) - 0.17 * hold(p, 0, 0.05, 0.05, 0.12) - 0.1 * hold(p, 0.69, 0.82, 0.82, 0.97));
const tap = (p: number) => hold(p, 0.232, 0.298, 0.317, 0.38) + hold(p, 0.384, 0.444, 0.59, 0.69) - 0.1 * hold(p, 0.18, 0.226, 0.226, 0.28);

// Wrench arm beside the temple: [root, curl, tip]. The large numbers cancel out, so keep all three on one timing.
// Solved against the head at tilt -8, headX -8, hy 1.03: change one of those and the taps miss.
const HOVER = [49, -159, 174], TOUCH = [52.5, -170.5, 202];

export default {
  id: 'think', seconds: 5.6, still: 2.5,
  pose: (p) => {
    const at = (i: number) => 0.2 + 0.03 * Math.abs(i - 2); // when node i starts to light
    const lit = (i: number) => hold(p, at(i), at(i) + 0.062, at(i) + 0.509, at(i) + 0.571);
    const hop = (i: number) => hold(p, at(i) - 0.02, at(i) + 0.042, at(i) + 0.042, at(i) + 0.15);
    const drag = (lag: number, k: number) => k * (lean(p - lag) - lean(p)); // how far a tip trails the lean, screen degrees
    const L = lift(p), t = tap(p), give = 1.4 * ramp(t, 0.78, 1); // the head gives way once the wrench has reached it
    const up = hold(p, 0.03, 0.12, 0.86, 0.95), tilt = lean(p) + give;
    const w = HOVER.map((h, i) => L * lerp(h, TOUCH[i], t));
    const open = blink(p, [0.585], 0.027);
    return {
      x: -0.6 * lean(p), y: -9 * osc(p, 1, -0.02), rot: lean(p) * 0.25,
      tilt, headX: tilt, hy: 1 + 0.03 * up, eye: 1 + 0.12 * up,
      lookX: keys([[0, 0], [0.03, 0], [0.1, 1.2], [0.567, 1.2], [0.603, -1.2], [0.86, -1.2], [0.94, 0], [1, 0]], p),
      lookY: -1.2 * up,
      openL: open, openR: open,
      gear: p * 45, claw: 5 + 5 * osc(p, 1, 0.6),
      ringL: lit(0), dotL: 1 + 0.5 * lit(1), dotR: 1 + 0.5 * lit(2), ringR: lit(3), nodeR: lit(4),
      all: { amp: 12, k: 0.7 },
      arms: {
        // a small wave while it touches, phased to slide along the head and not lift off it
        wrench: { root: w[0], curl: w[1], tip: w[2] + 70 * (lift(p - 0.02) - L), len: 1 + 0.12 * L, amp: lerp(9, 2.5, L), ph: 0.35 },
        gear: { root: -drag(0.05, 0.4), curl: -drag(0.09, 0.5), ph: 0.62 },
        claw: { curl: drag(0.07, 0.4), len: 0.98, amp: 6, ph: 0.6 },
        folder: { curl: drag(0.1, 0.4), len: 0.92, amp: 6, ph: 0.25 }, // short: at full length it swings off the stage
        nodeR: { curl: -drag(0.07, 0.8) + 8 * hop(4), amp: 8, ph: 0.05 },
        bolt: { curl: -drag(0.1, 0.6), amp: 9, ph: 0.95 },
        ringL: { curl: drag(0.07, 1), len: 1 - 0.06 * hop(0), ph: 0.5 },
        dotL: { root: 5 * lit(1), curl: drag(0.1, 0.8), len: 1 - 0.16 * hop(1), amp: 7, n: 2, ph: 0.42 },
        dotR: { root: 1.5 * lit(2), curl: -drag(0.1, 0.8), len: 1 - 0.16 * hop(2), amp: 7, n: 2, ph: 0.2 },
        ringR: { curl: 4 - drag(0.07, 1) + 8 * hop(3), len: 1 - 0.02 * hop(3), ph: 0.9 },
      },
    };
  },
} satisfies Motion;
