import { osc, blink, hold, ramp, settle, keys, clamp, type ArmId, type Effect, type Motion } from '../pose.js';

// A run succeeded: gather, jump, hang in the air beaming, land soft. Times below are seconds of a 3.8 s take,
// which plays slowed down to the length set at the bottom.
const T = 3.8;

// A ramp whose fastest moment is moved: bias < 1 leaves like a shot, bias > 1 falls.
const push = (t: number, a: number, b: number, bias: number) => ramp(clamp((t - a) / (b - a)) ** bias, 0, 1);

// How much of each key pose is on.
const crouch = (t: number) => hold(t, 0.04, 0.36, 0.54, 0.84);
const lift = (t: number) => hold(t, 0.56, 0.8, 0.82, 1.1);
const air = (t: number) => push(t, 0.54, 1.06, 0.8) * (1 - push(t, 1.8, 2.3, 1.35));
const splat = (t: number) => hold(t, 2.06, 2.3, 2.36, 2.72);
const bounce = (t: number) => settle(t, 2.46, 3.2, 1);
const lean = (t: number) => keys([[0.6, 0], [1.1, -4], [1.8, 4], [2.32, 0]], t);

// Bends [root, curl, tip, length] for the crouch, the take-off, the air and the landing.
// lag = seconds behind the body. side = which way it swings after the leaning head; 0 only rides on its parent.
// The long lower arms at the take-off keep the feet down until the body has gone.
// The folder's arm is drawn in because at full length it skims the edge of the stage.
interface Bends { side: number; lag: number; ph: number; len?: number; in: number[]; off: number[]; up: number[]; down: number[] }
const ARMS: Record<ArmId, Bends> = {
  wrench: { side: 1, lag: 0.13, ph: 0, in: [-2, 10, 16, -0.14], off: [0, 0, 0, 0], up: [52, -95, 48, 0.22], down: [-2, -34, -22, 0] },
  gear: { side: -1, lag: 0.16, ph: 0.14, in: [-8, 6, 8, -0.08], off: [0, 0, 0, 0], up: [46, -82, 36, 0.22], down: [-1, -18, -12, 0] },
  claw: { side: 1, lag: 0.1, ph: 0.3, in: [-4, 4, 6, -0.1], off: [-5, 2, 0, 0], up: [1, 14, 20, 0], down: [-5, 10, 14, -0.03] },
  nodeR: { side: -1, lag: 0.12, ph: 0.45, in: [-6, -2, 0, -0.1], off: [-8, -6, 0, 0.06], up: [0, 20, 24, 0], down: [-4, 2, 10, 0] },
  folder: { side: 0, lag: 0.12, ph: 0.12, len: 0.95, in: [-14, -14, 0, -0.06], off: [-4, -10, -8, -0.12], up: [0, 6, 0, -0.02], down: [-12, -12, -6, -0.14] },
  bolt: { side: -1, lag: 0.1, ph: 0.6, in: [-14, -14, 0, -0.08], off: [-4, -10, -8, 0], up: [5, 4, -2, 0.04], down: [-18, -14, -10, -0.05] },
  ringL: { side: 1, lag: 0.02, ph: 0.55, in: [0, 0, 0, -0.08], off: [-2, -8, -6, 0.18], up: [13, 18, 4, 0.04], down: [8, 8, 0, -0.1] },
  ringR: { side: -1, lag: 0.05, ph: 0.75, in: [0, 4, 0, -0.08], off: [-2, -8, -6, 0.18], up: [10, 12, 3, 0.04], down: [10, 14, 0, -0.1] },
  dotL: { side: 1, lag: 0.09, ph: 0.4, in: [0, 0, 0, -0.1], off: [2, 0, 0, 0.1], up: [-10, 5, 4, 0.14], down: [4, 8, 0, -0.1] },
  dotR: { side: -1, lag: 0.12, ph: 0.95, in: [0, 0, 0, -0.1], off: [2, 0, 0, 0.1], up: [-12, 6, 6, 0.14], down: [4, 8, 0, -0.1] },
};
const bend = (t: number, { side, lag, ph, len = 1, in: a, off, up, down }: Bends) => {
  // each stretch of the arm hears about the jump a little later than the one before it
  const at = (i: number, late: number) => {
    const q = t - late;
    return a[i] * crouch(q) + off[i] * lift(q) + up[i] * (air(q) + 0.12 * settle(q, 0.95, 1.75, 1)) + down[i] * (splat(q) - 0.5 * bounce(q));
  };
  const sway = side * lean(t - lag - 0.06); // the arms follow the lean, so the whole figure dances
  return { ph, root: at(0, lag), curl: at(1, lag + 0.05) + sway * 1.2, tip: at(2, lag + 0.1) + sway * 1.5, len: len + at(3, lag) };
};

// [born, from x, y, to x, y, size, turn]. Each one spins in and stands upright: tilted, it turns into a blob at 96 px.
const STARS = [
  [0.8, 690, 694, 744, 738, 1.2, 60],
  [0.87, 752, 362, 792, 340, 0.9, 70],
  [0.91, 286, 372, 236, 334, 1.1, -60],
  [0.95, 318, 680, 258, 722, 1.2, -60],
];
const star = (t: number, [born, x0, y0, x1, y1, size, turn]: number[]): Effect => {
  const k = clamp((t - born) / 1.05), out = 1 - (1 - k) ** 3;
  const s = size * ramp(k, 0, 0.26) * (1 - ramp(k, 0.64, 1)), y = y0 + (y1 - y0) * out;
  // carried round by the lean, so the top ones stay in the gaps between head and tools
  return { type: 'star', x: x0 + (x1 - x0) * out + lean(t) * (530 - y) * 0.012, y, s, r: turn * (1 - out), o: s > 0.02 ? 1 : 0 };
};

export default {
  id: 'cheer', seconds: 4.8, still: 1.72,
  pose: (p) => {
    const t = p * T;
    // head height: at the top of the jump the crown is at the edge of the stage, so the stretch is over by then
    const hy = keys([[0.04, 1], [0.36, 0.91], [0.54, 0.9], [0.78, 1.04], [1.1, 0.975], [1.8, 0.975], [2.08, 1.035], [2.31, 0.9], [2.36, 0.9], [2.68, 1.04], [2.94, 0.985], [3.2, 1]], t);
    const open = (1 - ramp(t, 0.5, 0.62) + ramp(t, 3.04, 3.16)) * blink(t, [3.38], 0.09);
    const smile = hold(t, 0.56, 0.68, 2.98, 3.08); // lids go flat before they open and after they close
    const hot = hold(t, 0.95, 1.15, 1.8, 2.2);
    return {
      y: 4 * osc(p) + 18 * crouch(t) - 56 * air(t) - 6 * hold(t, 1, 1.42, 1.42, 1.86) + 15 * splat(t) - 10 * bounce(t),
      hy, hx: 1 - (hy - 1) * 0.78,
      tilt: lean(t), rot: lean(t) * 0.4,
      lookY: -0.7 * crouch(t) - 0.4 * air(t) + 0.4 * splat(t),
      openL: open, openR: open, arcL: Math.max(0.4, smile), arcR: Math.max(0.4, smile),
      eye: 1 + 0.28 * smile,
      gear: 90 * p + 180 * push(t, 0.6, 2.3, 0.7),
      claw: 18 * air(t - 0.15), folder: 12 * hold(t, 1.12, 1.36, 1.74, 2.04),
      boltS: 1 + 0.18 * hot, // grows, never turns amber: that colour means failure
      all: { amp: 8, n: 2 },
      arms: Object.fromEntries(Object.entries(ARMS).map(([id, a]) => [id, bend(t, a)])),
      fx: STARS.map((s) => star(t, s)),
    };
  },
} satisfies Motion;
