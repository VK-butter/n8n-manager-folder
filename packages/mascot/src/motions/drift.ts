import { osc, blink, hold, ramp, keys, lerp, type ArmPose, type Motion } from '../pose.js';

const bob = (p: number) => -8 - 17 * osc(p, 1, -0.25);  // lowest at 0, highest at 0.5
const sway = (p: number) => 5 * osc(p, 1, 0.45);        // a quarter off the bob, so the body travels a slim ellipse

// Water drag follows the speed of the body, not its height: positive lifts and opens an arm (sinking), negative streams
// it down and in (rising). The 0.5 is the resting openness, so arms gather a little and spread a lot.
const drag = (p: number, late: number) => 0.5 - osc(p, 1, -late);
const arm = <W extends ArmPose>(p: number, late: number, root: number, curl: number, tip: number, wave: W) => ({
  root: root * drag(p, late), curl: curl * drag(p, late + 0.05), tip: tip * drag(p, late + 0.11), ...wave,
});

export default {
  id: 'drift', seconds: 6.6, still: 6.2,
  follow: true, // the only loop where the eyes may follow the pointer: the others look at something of their own
  pose: (p) => {
    const left = hold(p, 0.10, 0.16, 0.32, 0.38);    // follows the bubble up
    const right = hold(p, 0.55, 0.61, 0.79, 0.85);   // the gear starts to turn: look over, watch it finish
    const lean = hold(p, 0.57, 0.67, 0.80, 0.91) - hold(p, 0.12, 0.22, 0.33, 0.43);
    const open = blink(p, [0.405, 0.88], 0.026);
    const crown = bob(p - 0.08) - bob(p);            // how far the crown is behind the body
    // Bending can only swing the side and upper tools along an arc; a little stretch is what carries them outward on the sink.
    const len = 1 + 0.06 * drag(p, 0.16);
    const gearArm = arm(p, 0.14, 3.5, -1, 0, { amp: 6, ph: 0.48, len });
    // the turn at the end of that arm, taken back out: the teeth stay level, so one slow quarter turn is all the gear makes
    const level = gearArm.root + gearArm.curl + gearArm.tip + gearArm.amp * osc(p, 1, gearArm.ph - 0.7);
    const rise = (p - 0.07) / 0.29;                  // the bubble, invisible outside 0..1
    return {
      y: bob(p), x: sway(p), rot: 1.1 * osc(p, 1, 0.65),
      headY: crown, headX: 1.5 * (sway(p - 0.08) - sway(p)) + 4 * lean, hx: 1 + crown * 0.0018, tilt: 2.6 * lean,
      lookX: right - left, lookY: -lerp(0.75, 1.15, ramp(p, 0.12, 0.32)) * left - 0.15 * right,
      openL: open, openR: open,
      gear: level + keys([[0, 0], [0.5, 0], [0.8, 90], [1, 90]], p),
      // Below the upper pair, left and right waves run about half a cycle apart: both sides lean the same way on screen,
      // like one current passing through. Folder and bolt bend back against their parent arm so the tool stays level;
      // the folder arm is also a little short, because in the logo it already sits 11 px from the stage edge.
      // The lags run from 0.06 to 0.38: any closer and all ten arms open at once, like one squeezed puppet.
      arms: {
        gear: gearArm,
        wrench: arm(p, 0.06, 3.5, -1, 0, { amp: 6, ph: 0.30, len }),
        claw: arm(p, 0.17, 5.5, 4.5, 3.5, { amp: 6, ph: 0.25 }),
        nodeR: arm(p, 0.24, 4, 3.5, 4.5, { amp: 5, ph: 0.71 }),
        ringL: arm(p, 0.28, 3.5, 5.5, 6.5, { amp: 7, ph: 0.18 }),
        ringR: arm(p, 0.34, 3.5, 5.5, 5.5, { amp: 7, ph: 0.64 }),
        folder: arm(p, 0.10, -2.5, -2.5, 0, { amp: 5, ph: 0.05, n: 2, len: 0.87 * len }),
        bolt: arm(p, 0.20, -2.5, -3.5, 0, { amp: 5, ph: 0.58, n: 2, len }),
        dotL: arm(p, 0.33, 2, 2.5, 3.5, { amp: 6, ph: 0.10, n: 2 }),
        dotR: arm(p, 0.38, 2, 2.5, 3.5, { amp: 6, ph: 0.60, n: 2 }),
      },
      fx: [{ type: 'bubble', x: lerp(358, 342, rise) + 4 * osc(p, 5), y: lerp(348, 236, rise), s: lerp(0.7, 1.05, rise), o: hold(p, 0.07, 0.12, 0.30, 0.36) }],
    };
  },
} satisfies Motion;
