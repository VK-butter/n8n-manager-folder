import { osc, keys, lerp, ramp, type ArmPose, type Effect, type Motion } from '../pose.js';

// Asleep for the whole loop: the body hangs low, every tool dangles.
//   0.0 - 3.0 s  breathes in: mantle swells, body lifts, arms rise a moment later
//   3.0 - 7.0 s  breathes out: most of it goes in the first half, then a long rest; the breath pushes the z marks along
//   4.1 - 7.5 s  dreams of work: the wrench jerks twice at an imaginary bolt, hangs there, goes limp and swings out
const wrap = (p: number) => p - Math.floor(p);
const breath = (p: number) => {
  const q = wrap(p);
  return q < 3 / 7 ? ramp(q, 0, 3 / 7) : ramp(((1 - q) * 7 / 4) ** 1.5, 0, 1);
};
const dream = (p: number) => {
  const q = wrap(p - 0.58), t = (q - 0.255) * 7; // t: seconds since the arm went limp; from there it is a damped pendulum
  return t < 0
    ? keys([[0, 0], [0.055, 0.7], [0.08, 0.68], [0.125, 0.32], [0.18, 1], [0.255, 1]], q)
    : Math.exp(-1.8 * t) * (Math.cos(4 * t) + 0.45 * Math.sin(4 * t));
};

// [root, curl, tip] hanging limp, plus how much a full breath lifts each; the lag grows towards the tip.
// The upper pair's positive root cancels its heavy curl near the body, otherwise the shoulder shows a notch.
const limb = (p: number, lag: number, [root, curl, tip]: number[], [r, c, t]: number[], rest: ArmPose) => ({
  root: root + r * breath(p - lag),
  curl: curl + c * breath(p - lag - 0.035),
  tip: tip + t * breath(p - lag - 0.07),
  ...rest,
});

const zed = (p: number, i: number): Effect => {
  const q = wrap(p - 0.16 * breath(p) + i / 3); // drifts slower on the in-breath, faster on the out-breath
  return {
    type: 'z', x: lerp(642, 786, q) + 6 * osc(q, 1.5), y: lerp(418, 238, q),
    s: lerp(0.5, 1.7, q), r: 8 + 8 * osc(q, 1, 0.1), o: ramp(q, 0.02, 0.16) * (1 - ramp(q, 0.78, 0.98)),
  };
};

export default {
  id: 'sleep', seconds: 7, still: 2.1,
  pose: (p) => {
    const b = breath(p), d = dream(p);
    return {
      y: 15 - 10 * b, x: 3 * osc(p, 1, 0.1), rot: -1 + 0.7 * osc(p, 1, 0.6),
      tilt: -9 + 2 * b + 1.5 * dream(p - 0.03), headX: -19 + 5 * b, headY: 4 - 4 * b,
      hx: 1.04 + 0.05 * b, hy: 0.91 + 0.045 * b,
      openL: 0, openR: 0, arcL: -1 + 0.35 * d, arcR: -1 + 0.35 * d, eye: 1.25, lookX: -0.55, lookY: 0.75 - 0.2 * b,
      wrench: 22 * dream(p - 0.025),
      all: { amp: 4 },
      arms: {
        wrench: limb(p, 0.05, [7, -66 + 18 * d, -34 + 24 * dream(p - 0.015)], [2, 8, 8], { ph: 0, len: 0.95 }),
        gear: limb(p, 0.065, [8, -69, -32], [2, 9, 8], { ph: 0.15 }),
        claw: limb(p, 0.06, [-7, -10, 4], [3, 5, 4], { ph: 0.3 }),
        nodeR: limb(p, 0.08, [-8, -13, 1], [5, 8, 5], { ph: 0.45 }),
        folder: limb(p, 0.1, [-28, -8, 6], [0, 2, 3], { ph: 0.1, amp: 3, len: 0.84 }),
        bolt: limb(p, 0.12, [-30, -12, 8], [0, 6, 9], { ph: 0.22, amp: 3, len: 0.96 }),
        ringL: limb(p, 0.04, [-4, -4, -2], [3, 5, 4], { ph: 0.55 }),
        ringR: limb(p, 0.055, [-2, 1, 14], [4, 5, 4], { ph: 0.72 }),
        dotL: limb(p, 0.08, [2, 6, 2], [0, 4, 3], { ph: 0.4 }),
        dotR: limb(p, 0.095, [0, -2, -2], [0, 5, 4], { ph: 0.55 }),
      },
      fx: [zed(p, 0), zed(p, 1), zed(p, 2)],
    };
  },
} satisfies Motion;
