import { blink, clamp, hold, keys, lerp, ramp, settle, type ArmId, type ArmPose, type Effect, type Motion, type Pose } from '../pose.js';

// Jet propulsion, swimming up in place; the page does the travelling.
//   0.00-0.10  wide open like an umbrella, gathers: sinks a little, mantle over-fills
//   0.10-0.27  squeeze: the mantle narrows first, the body surges, the arms sweep together, tips last
//   0.27-0.42  glide: arms stream below, a wave runs out along them, the body starts to ease back
//   0.42-1.00  slow opening, tips dragging behind, until the umbrella is full again
// It starts open, close to the resting pose, so switching into it goes straight to the gather and the thrust.

// [turn at the root, extra turn mid-arm, extra turn at the tip, length]
const OPEN: Record<ArmId, number[]> = {
  gear: [21, -44, -2, 0.88], wrench: [26, -53, -11, 0.87], nodeR: [19, -13, -18, 1], claw: [17, -3, -14, 0.98],
  bolt: [5, -27, -13, 0.9], folder: [1, -30, -15, 0.76], ringR: [1, -13, 68, 0.93], ringL: [0, -15, 69, 0.94], dotR: [-3, 30, 67, 0.98], dotL: [-3, 30, 70, 1.02],
};
const TRAIL: Record<ArmId, number[]> = {
  gear: [57, -215, -211, 0.72], wrench: [58, -222, -208, 0.635], nodeR: [-22, -54, 25, 0.92], claw: [-19, -56, 3, 1.06],
  bolt: [-54, -24, 97, 1.24], folder: [-56, -7, 110, 1.14], ringR: [1, -46, 17, 1.12], ringL: [-10, -23, 25, 0.8], dotR: [-13, 26, 60, 0.75], dotL: [-11, 29, 66, 0.74],
};
// [late into the squeeze, late into the opening, wave phase, share of the wave, waves along it]
// The upper pair opens first so that wrench and gear clear folder and bolt. The last three columns are one wave measured
// from the neck down and cut to the reach of each arm: the bundle flexes as one piece and the tools do not knock together.
const TIMING: Record<ArmId, number[]> = {
  ringR: [0, 0.03, 0.5, 1, 0.65], ringL: [0.006, 0.036, 0.02, 0.67, 0.47], nodeR: [0.01, 0.05, 0.48, 0.74, 0.5], claw: [0.016, 0.056, 0, 0.85, 0.57],
  gear: [0.02, -0.03, 0.46, 0.72, 0.49], wrench: [0.028, -0.024, -0.02, 0.7, 0.48],
  bolt: [0.016, 0.06, 0.16, 0.7, 0.33], folder: [0.022, 0.066, -0.35, 0.65, 0.33], dotR: [0.02, 0.05, 0.26, 0.28, 0.17], dotL: [0.026, 0.056, -0.15, 0.22, 0.15],
};

// 0 = umbrella, 1 = the TRAIL pose. It stops at 0.6: any further and the tools end in one pile. Shifted by 0.1 so that late arms can finish opening in the next loop.
const swept = (p: number, a: number, b: number) => {
  const q = (p + 0.9) % 1;
  return 0.6 * hold(q, 0.01 + a, 0.15 + a, 0.28 + b, 0.87 + b) - 0.07 * hold(p, 0, 0.07, 0.1 + a, 0.18 + a);
};

const pose = (p: number): Pose => {
  const m = keys([[0, 1], [0.09, 1.35], [0.215, -1.25], [0.34, -0.75], [0.96, 1], [1, 1]], p); // mantle: 1 full, -1 squeezed
  const glide = hold(p, 0.18, 0.3, 0.4, 0.66), sway = settle(p, 0.2, 0.75, 1.5);
  const arms: Partial<Record<ArmId, ArmPose>> = {};
  for (const id of Object.keys(OPEN) as ArmId[]) {
    const [a, b, ph, share, k] = TIMING[id], A = OPEN[id], B = TRAIL[id];
    const tipLag = id === 'folder' || id === 'bolt' ? 0.02 : 0.045; // a later tip would swing these two through claw and rings
    const w = swept(p, a, b), e = swept(p, a + tipLag, b + 0.05);
    const l = B[3] < A[3] ? swept(p, a - 0.03, b + 0.08) : swept(p, a + 0.05, b - 0.04); // never long and sideways at once
    const mid = lerp(A[1], B[1], w) / 0.44;
    arms[id] = { root: lerp(A[0], B[0], w), curl: mid, tip: lerp(A[2], B[2], e) - mid, len: lerp(A[3], B[3], l), amp: lerp(6, 14 * share, glide), n: 3, k, ph };
  }
  const bubble = (at: number, x: number, y: number, dx: number, dy: number, s: number): Effect => {
    const k = clamp((p - at) / 0.3), out = 1 - (1 - k) ** 2;
    return { type: 'bubble', x: x + dx * out, y: y + dy * out, s: s * lerp(0.5, 1, ramp(k, 0, 0.4)), o: hold(k, 0, 0.12, 0.6, 1) };
  };
  return {
    y: keys([[0, 6], [0.1, 16], [0.265, -24], [0.35, -22], [1, 6]], p),
    rot: 4.5 * sway, tilt: -2.5 * sway,
    hx: 1 + 0.1 * m, hy: 1 - 0.088 * m,
    lookY: keys([[0, -0.4], [0.2, -1.2], [0.45, -1.1], [1, -0.4]], p), eye: 1 + 0.06 * m,
    openL: blink(p, [0.7], 0.04), openR: blink(p, [0.7], 0.04),
    gear: p * 90, claw: 5 * m, folder: 4 + 4 * m, shadow: 0,
    arms,
    fx: [bubble(0.2, 262, 730, -20, 60, 1.3), bubble(0.25, 780, 730, 16, 60, 1.1)],
  };
};

export default { id: 'jet', seconds: 4.2, still: 1.43, pose } satisfies Motion;
