import { osc, blink, hold, ramp, settle, keys, lerp, clamp, type ArmId, type Motion } from '../pose.js';

// 0.05 blink and crouch | 0.12 recoil away from the canvas, eyes on it, mark pops in | 0.19 hold
// 0.43 eyes to the viewer, head leans to the mark and the wrench tips at it: "there" | 0.51 hold
// 0.70 mark shrinks away, body sinks back, arms follow late | 0.88 calm
// Head, eyes and arms share this one timeline: a channel's value in the crouch, the alarm and the second look.
// The overshoot starts inside the recoil, so a part swings through its pose instead of stopping and bumping.
const beats = (p: number, crouch: number, alarm: number, look: number, over = 0) => keys([[0, 0], [0.045, 0], [0.11, crouch], [0.205, alarm], [0.43, alarm], [0.51, look], [0.7, look], [0.88, 0], [1, 0]], p)
  + over * settle(p, 0.18, 0.36, 1.5);

// The braced pose, low and spread: bend in degrees at each arm's root, elbow and tip, then its length.
// After that how far the arm trails the body (loop fraction, per joint) and its wave phase.
const ARMS: Record<ArmId, number[]> = {
  wrench: [20, -80, -18, 0.82, 0.015, 0], gear: [20, -61, -27, 0.79, 0.018, 0.15],
  claw: [12, -36, 23, 1.04, 0.01, 0.85], nodeR: [12, -42, 15, 1.04, 0.012, 0.45],
  ringL: [12, -5, 15, 1.04, 0.008, 0.6], ringR: [12, -6, 14, 1.04, 0.01, 0.75],
  folder: [-12, -9, 15, 0.82, 0.015, 0.6], bolt: [-12, -2, 12, 0.94, 0.015, 0.25],
  dotL: [-12, 2, 8, 1.04, 0.014, 0.4], dotR: [-12, 4, 13, 1.04, 0.014, 0.55],
};

// The crouch is the braced pose backwards, so every arm winds up the right way before it snaps out.
const brace = (p: number) => beats(p, -0.22, 1, 0.9, 0.12);

const arm = (p: number, id: ArmId, point: number) => {
  const [r, m, e, len, trail, ph] = ARMS[id];
  const lag = trail * (1 + ramp(p, 0.66, 0.7)); // stiff going out, limp coming back; switches while the pose is held
  const root = r * brace(p - lag * 1.6); // close to the elbow, or the shoulder shows a step
  const elbow = m * brace(p - lag * 2) + 6 * point;
  const tip = e * brace(p - lag * 3) + 38 * point;
  const curl = (elbow - root) / 0.44; // curl reaches 44% at the elbow
  const tense = clamp(Math.max(brace(p + 0.012), brace(p - lag * 3))); // shortens before the snap, lets go last
  return { root, curl, tip: tip - root - curl, len: lerp(1, len, tense) + 0.1 * point, amp: lerp(9, 5, tense), ph };
};

export default {
  id: 'alarm', seconds: 5.2, still: 1.66,
  pose: (p) => {
    const b = p + 0.01; // the body leads the arms
    const dip = 0.3 * hold(p, 0.42, 0.47, 0.47, 0.54) + 0.28 * hold(p, 0.73, 0.83, 0.83, 0.94); // through the glance, then a sigh
    const up = beats(b, -0.5, 1, 0.8, 0.16) - dip;
    const lean = beats(b, -0.5, 1, -0.7);
    const away = beats(b, 0, 1, -0.2);
    const wide = beats(b, -0.2, 1, 0.9, 0.3);
    const open = blink(p, [0.062, 0.46], 0.022) * (1 - 0.3 * hold(p, 0.75, 0.81, 0.85, 0.94));
    const charge = keys([[0, 0], [0.17, 0], [0.3, 1], [0.41, 0.35], [0.52, 1], [0.73, 0], [1, 0]], p);
    const mark = 2.2 * (ramp(p, 0.15, 0.225) * (1 - ramp(p, 0.71, 0.78)) + 0.14 * settle(p, 0.205, 0.35, 1.5) + 0.07 * hold(p, 0.47, 0.525, 0.525, 0.59));
    const point = hold(p, 0.45, 0.53, 0.76, 0.94);
    return {
      y: -9 * up + osc(p, 1, 0.1) * 8, hy: 1 + 0.115 * up, hx: 1 - 0.06 * up, headY: -9 * up,
      rot: 2 * lean, tilt: 4.5 * lean, headX: 12 * lean,
      openL: open, openR: open, eye: 1 + 0.25 * wide, lookX: -1.2 * away, lookY: -1.2 * away,
      gear: 45 * ramp((p + 0.28) % 1, 0, 0.4), // jams during the alarm
      claw: 16 * clamp(brace(p - 0.03)), bolt: charge, boltS: 1 + 0.16 * charge,
      arms: Object.fromEntries((Object.keys(ARMS) as ArmId[]).map((id) => [id, arm(p, id, id === 'wrench' ? point : 0)])),
      fx: [{ type: 'bang', x: 318, y: 314, s: mark, r: -10 + 16 * settle(p, 0.17, 0.36, 1.5), o: clamp(mark * 2) }],
    };
  },
} satisfies Motion;
