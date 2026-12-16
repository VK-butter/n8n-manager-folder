import { osc, blink, hold, ramp, keys, lerp, clamp, type Motion } from '../pose.js';

// One job, left to right, in phases of the loop:
//   .05 folder opens   .14 data goes in   .35 head swells   .46 presses it out
//   .57 to .83 five nodes light in turn   .88 nod   .92 blink, back to the folder
// Labour runs underneath on a grid of four beats (even: the wrench takes two).
const BEATS = 4;
const tooth = (p: number) => Math.floor(p * BEATS) + ramp((p * BEATS) % 1, 0.1, 0.5); // gear: one tooth, then rest
const crank = (p: number) => { const k = (p * BEATS / 2 + 1) % 1; return ramp(k, 0, 0.62) - ramp(k, 0.68, 0.9); }; // wrench: slow turn, quick return
const wrap = (f: (p: number) => number, p: number) => f(p) + f(p + 1); // for moves that finish just after the seam

// A packet is the bulge with the white dot. glide eases only a little, so it keeps moving.
// It is drawn above the head, so it stays hidden over the first HID of an arm, which lies under the head.
const FAT = 1.7, HID = 0.14, FORK = 0.516; // FORK: where the folder arm joins the claw arm
const glide = (p: number, a: number, b: number) => { const k = clamp((p - a) / (b - a)); return lerp(k, ramp(k, 0, 1), 0.5); };
const packet = (u: number, from: number, to: number) => ({ pulse: clamp(u), pulseO: FAT * ramp(u, from, from + 0.07) * (1 - ramp(u, to - 0.07, to)) });

// The body
const dip = (p: number) => hold(p, 0.28, 0.345, 0.35, 0.41);
const full = (p: number) => hold(p, 0.345, 0.41, 0.46, 0.53);
const press = (p: number) => [0.49, 0.595, 0.705, 0.88].reduce((s, t) => s + hold(p, t - 0.06, t, t + 0.005, t + 0.09), 0); // one per batch sent out, then the nod
const bob = (p: number) => 9 * osc(p, 1, 0.5) + 7 * dip(p) - 6 * full(p) + 4 * press(p);
const drag = (p: number, lag: number) => bob(p) - bob((p - lag + 1) % 1);

// When each node gets its data. A packet splits at the fork, so each lower pair steps out together
// and stays out until both its nodes are done.
const AT = { ringL: 0.57, dotL: 0.635, dotR: 0.7, ringR: 0.765, nodeR: 0.83 };
const NODES = Object.keys(AT) as (keyof typeof AT)[];
const SPOT = { ringL: [387, 762], dotL: [457, 713], dotR: [568, 712], ringR: [637, 754], nodeR: [742, 668] }; // node centres at those moments, measured from the drawing
const lit = (p: number, at: number) => hold(p, at - 0.02, at + 0.02, at + 0.12, at + 0.19);
const reach = (p: number, at: number) => keys([[at - 0.09, 0], [at + 0.01, 1.1], [at + 0.055, 0.97], [at + 0.1, 1], [at + 0.12, 1], [at + 0.22, 0]], p);

export default {
  id: 'work', seconds: 6.4, still: 4.6,
  pose: (p) => {
    const q = glide(p, 0.135, 0.35); // on its way in: first half folder arm, second half claw arm
    const up = hold(p, 0.015, 0.105, 0.35, 0.47), wind = wrap((t) => hold(t, 0.88, 0.99, 1, 1.06), p); // folder arm: small wind-up, then leads the lid
    const pour = hold(p, 0.075, 0.16, 0.225, 0.33); // tips its data out, levels again once it has passed the fork
    const L = { ...AT }, R = { ...AT };
    for (const id of NODES) { L[id] = wrap((t) => lit(t, AT[id]), p); R[id] = wrap((t) => reach(t, AT[id]), p); }
    const outL = hold(p, 0.485, 0.575, 0.76, 0.87), outR = hold(p, 0.605, 0.695, 0.885, 1);
    const eyes = (0.9 + 0.1 * full(p)) * blink(p, [0.945], 0.028);
    const lean = keys([[0, -1], [0.3, -1], [0.42, 0], [0.49, 0], [0.59, -0.5], [0.835, 1], [0.9, 1], [1, -1]], p);
    const turn = crank(p), after = crank(p - 0.02);
    return {
      x: 4 * up, y: bob(p), tilt: 4 * lean, headX: 5 * lean,
      hx: 1 + 0.03 * dip(p) + 0.065 * full(p) + 0.015 * press(p), hy: 1 - 0.05 * dip(p) + 0.045 * full(p) - 0.025 * press(p),
      lookX: keys([[0, -1], [0.19, -1], [0.345, -0.3], [0.41, 0], [0.46, 0], [0.55, -0.7], [0.6, -0.7], [0.83, 1], [0.915, 1], [0.975, -1], [1, -1]], p),
      lookY: keys([[0, 0.4], [0.19, 0.4], [0.345, 1], [0.41, -0.3], [0.46, -0.3], [0.55, 1], [0.7, 1], [0.83, 0.7], [0.915, 0.7], [0.975, 0.4], [1, 0.4]], p),
      openL: eyes, openR: eyes,
      folder: keys([[0.045, 0], [0.125, 19], [0.175, 17], [0.22, 18], [0.335, 18], [0.405, 0]], p),
      gear: 45 * tooth(p),
      wrench: lerp(-13, 16, turn), // past this the arm's end shows inside the jaw, so the arm adds the rest of the swing
      claw: 14 * hold(p, 0.7, 0.78, 0.8, 0.85) - 9 * hold(p, 0.8, 0.85, 0.91, 0.99),
      ringL: L.ringL, ringR: L.ringR, nodeR: L.nodeR, dotL: 1 + 0.55 * L.dotL, dotR: 1 + 0.55 * L.dotR,
      all: { amp: 7, k: 0.7 },
      arms: {
        wrench: { ph: 0, amp: 8, root: 7 * up, curl: lerp(-4, 6, turn) - 0.6 * drag(p, 0.06), tip: lerp(-10, 15, after) },
        gear: { ph: 0.15, amp: 8, curl: 2 * osc(p, BEATS, 0.2) - 0.6 * drag(p, 0.07), tip: 5 * osc(p, BEATS, 0.1) },
        claw: { ph: 0.35, amp: 4, root: -7 * up, curl: 0.6 * drag(p, 0.08) + 5 * outL, ...packet(FORK * (2 - 2 * q), HID, 0.58) },
        folder: { ph: 0.1, amp: 4, curl: 12 * up - 5 * wind, tip: 10 * pour, len: 0.94 - 0.05 * up, ...packet(1 - 2 * q, 0, 1) },
        nodeR: { ph: 0.5, curl: drag(p, 0.08) + 24 * R.nodeR, len: 1 + 0.06 * R.nodeR, ...packet(lerp(0.05, 1, glide(p, 0.67, AT.nodeR)), HID, 1) },
        bolt: { ph: 0.25, amp: 9 },
        ringL: { ph: 0.6, root: -full(p) + 8 * outL, curl: 0.5 * drag(p, 0.07), tip: 12 * R.ringL, len: 1 - 0.05 * full(p) + 0.08 * outL, ...packet(lerp(0.05, 1, glide(p, 0.425, AT.ringL)), HID, 1) },
        ringR: { ph: 0.8, root: -full(p) + 8 * outR, curl: 0.5 * drag(p, 0.09), tip: 10 * R.ringR, len: 1 - 0.05 * full(p) + 0.08 * outR, ...packet(lerp(0.05, 1, glide(p, 0.55, AT.ringR)), HID, 1) },
        dotL: { ph: 0.3, curl: -5 * R.dotL, len: 1 + 0.16 * R.dotL, ...packet(glide(p, 0.505, AT.dotL), 0, 1) },
        dotR: { ph: 0.45, curl: -2 * R.dotR, len: 1 + 0.16 * R.dotR, ...packet(glide(p, 0.615, AT.dotR), 0, 1) },
      },
      // a soft ring opens around each node as it lights
      fx: NODES.map((id) => {
        const k = clamp((p - AT[id]) / 0.11);
        return { type: 'bubble', x: SPOT[id][0], y: SPOT[id][1], s: lerp(1.5, 2.6, 1 - (1 - k) ** 2), o: 0.75 * (1 - k) * ramp(k, 0, 0.15) };
      }),
    };
  },
} satisfies Motion;
