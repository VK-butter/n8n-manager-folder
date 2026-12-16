import { osc, blink, hold, keys, type Motion } from '../pose.js';

// 4.4 s   0.3 crouch, happy blink · 0.4 arm unrolls · 1.3 out, 1.8 in · 2.4 out + wink, 2.9 in · 3.1 arm rolls back · 3.8 settle

// Tracks wrap round, so reading one a little early (the body leads) or late (tips follow) still loops.
const track = (stops: [number, number][]) => (p: number) => keys(stops, p - Math.floor(p));
// How far the greeting has opened, 0..1, with the wind-up below 0 and a soft overshoot at both ends.
const open = track([[0, 0], [0.085, -0.16], [0.26, 1.03], [0.33, 1], [0.7, 1], [0.87, -0.06], [0.94, 0.02], [1, 0]]);
// Crouch (+) and stretch (-) of the body.
const crouch = track([[0, 0], [0.08, 1.1], [0.23, -1.4], [0.31, -1], [0.7, -1], [0.84, 0.6], [0.94, -0.15], [1, 0]]);
// +1 wrench out, -1 wrench in: four cycles a loop, heard only while the arm is up.
// The second sine flattens the ends a little, so each side of the wave lingers.
const wave = (p: number) => {
  const s = osc(p - 0.21, 4);
  return hold(p, 0.16, 0.27, 0.7, 0.83) * (s + Math.sin(s * Math.PI / 2)) / 2;
};

export default {
  id: 'hello', seconds: 4.4, still: 2.4,
  pose: (p) => {
    const lead = open(p + 0.035), now = open(p), late = open(p - 0.05), drag = open(p - 0.025) - now;
    const sway = wave(p + 0.03), echo = wave(p - 0.07);
    const c = crouch(p), sink = c - crouch(p - 0.04); // + while the body drops: hanging arms float up behind it
    const wink = hold(p, 0.49, 0.53, 0.68, 0.72), eyes = blink(p, [0.07], 0.024);
    return {
      // the constant 4 gives the folder room: at rest it is only 10 px from the edge of the stage
      x: 4 + 4 * lead, y: 10 * c + 3 * osc(p, 1, 0.1) + 2 * sway + 2 * wink, rot: 3.5 * lead + 0.8 * sway,
      tilt: -6.5 * lead - 3.2 * sway + 2 * wink, headX: -5 * lead - 2 * sway,
      hx: 1 + 0.03 * c, hy: 1 - 0.045 * c - 0.015 * wink,
      lookY: -0.2 * lead,
      openL: Math.min(eyes, 1 - wink), openR: eyes, arcL: 1, arcR: 1, eye: 1 + 0.05 * now + 0.25 * wink,
      gear: p * 90,
      wrench: 40 * drag - 12 * wave(p - 0.06),
      all: { amp: 9, k: 0.75 },
      arms: {
        wrench: {
          // the + 8 keeps the root still in the wind-up: a root turned down uncovers the corner of the head's fillet
          root: 58 * now + 8 * hold(p, 0, 0.085, 0.085, 0.26), curl: -166 * now - 17 * wave(p), tip: 143 * now + 110 * drag - 14 * wave(p - 0.045),
          len: 1 + 0.22 * now, amp: 7 - 4 * now,
        },
        gear: { ph: 0.15, root: 3 * late, curl: -24 * late - 5 * echo },
        claw: { ph: 0.3, root: late + 4 * sink, curl: 5 * echo },
        nodeR: { ph: 0.45, root: -9 * late + 5 * sink, curl: -5 * echo },
        ringL: { ph: 0.55, root: 2 * late, curl: 8 * sink + 5 * echo },
        ringR: { ph: 0.7, root: -2 * late, curl: 8 * sink - 5 * echo },
        folder: { ph: 0.1, amp: 6 }, bolt: { ph: 0.25, amp: 6, root: -4 * late, tip: 12 * late },
        dotL: { ph: 0.4, amp: 10 }, dotR: { ph: 0.5, amp: 10 },
      },
    };
  },
} satisfies Motion;
