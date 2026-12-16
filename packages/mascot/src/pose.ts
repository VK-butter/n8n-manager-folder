// What a loop is, the helpers to write one, and how two of them mix. Plain numbers, no DOM.
//
// A loop is a pure function of its phase p (0..1): same p, same pose. That is what makes it repeat without a seam.
import { RIG, type ArmId } from './rig-data.js';

export type { ArmId };
export const ARMS = Object.keys(RIG.arms) as ArmId[]; // also the order they are painted in
const TAU = Math.PI * 2;

// ---------- helpers for writing loops ----------
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (u: number) => {
  const k = clamp(u);
  return k * k * (3 - 2 * k);
};
/** Sine of the loop: n whole cycles per loop, ph in cycles. Always loops. */
export const osc = (p: number, n = 1, ph = 0) => Math.sin(TAU * (n * p + ph));
/** 0..1 smooth ramp while p goes from a to b. */
export const ramp = (p: number, a: number, b: number) => {
  const k = clamp((p - a) / (b - a));
  return k * k * k * (k * (k * 6 - 15) + 10);
};
/** 0, up to 1, stay, back to 0: rises over [a,b], falls over [c,d]. */
export const hold = (p: number, a: number, b: number, c: number, d: number) => ramp(p, a, b) * (1 - ramp(p, c, d));
/** Damped wobble that starts at p=a and has died out by p=b: follow-through after a move. */
export const settle = (p: number, a: number, b: number, n = 2) => {
  if (p <= a || p >= b) return 0;
  const k = (p - a) / (b - a);
  return Math.sin(TAU * n * k) * (1 - k) ** 2;
};
/** How open the eyes are, with blinks at the given phases; w = half width of one blink in phase units. */
export const blink = (p: number, at: number[], w = 0.02) => {
  let o = 1;
  for (const a of at) {
    const d = Math.abs(p - a) / w;
    if (d < 1) o = Math.min(o, d * d * (3 - 2 * d));
  }
  return o;
};
/** Keyframes [phase, value], eased between stops: keys([[0,0],[.3,12],[1,0]], p). */
export const keys = (stops: [number, number][], p: number) => {
  let i = 0;
  while (i < stops.length - 2 && p > stops[i + 1][0]) i++;
  const [a, va] = stops[i];
  const [b, vb] = stops[i + 1];
  return lerp(va, vb, ramp(p, a, b));
};

// ---------- pose ----------
// Everything a loop can set. Anything left out keeps the original artwork's rest value.
const REST = {
  x: 0, y: 0, rot: 0, sx: 1, sy: 1,           // whole figure: px, degrees, scale from the feet
  tilt: 0, headX: 0, headY: 0, hx: 1, hy: 1,  // head only: degrees, px at the crown, scale
  lookX: 0, lookY: 0,                         // where the eyes sit, -1..1
  openL: 1, openR: 1,                         // 1 = the artwork's round dot, 0 = closed line
  arcL: 0.4, arcR: 0.4,                       // closed line bends: 1 = happy ^, 0 = flat, -1 = asleep u; a soft blink by default
  eye: 1,                                     // eye size
  gear: 0, wrench: 0, claw: 0, folder: 0,     // degrees: spin, twist, jaw opening, lid opening
  bolt: 0, boltS: 1,                          // 0..1 charged (amber), scale
  ringL: 0, ringR: 0, nodeR: 0,               // 0..1 the ring's hole fills in
  dotL: 1, dotR: 1,                           // dot scale
  shadow: 1,                                  // 0..1 strength of the soft shadow
};
type Scalar = keyof typeof REST;
const SCALARS = Object.keys(REST) as Scalar[];

// Per arm, degrees, mirrored: the same numbers on a left and a right arm look symmetrical.
// Positive swings a hanging arm outward and a sideways arm upward. The ends of `wrench` and `gear`
// already point up, so there positive leans them in towards the head and negative opens them out.
//   root  turns the whole arm      curl  bends more towards the tip     tip  bends the last third
//   amp   size of the travelling bend wave, n waves per loop, k waves along the arm, ph offset
//   len   length scale             pulse 0..1 position of a data bulge with a white dot (root to tip), pulseO its strength
const ARM_REST = { root: 0, curl: 0, tip: 0, amp: 0, n: 1, k: 0.7, ph: 0, len: 1, pulse: 0, pulseO: 0 };
export type ArmPose = Partial<typeof ARM_REST>;

/** A small shape around the figure: place, size, turn and opacity. */
export interface Effect {
  type: 'star' | 'z' | 'bang' | 'bubble';
  x: number;
  y: number;
  s: number;
  r?: number;
  o: number;
}

export type Pose = Partial<Record<Scalar, number>> & {
  all?: ArmPose;
  arms?: Partial<Record<ArmId, ArmPose>>;
  fx?: Effect[];
};

export interface Motion {
  id: string;
  /** Length of one loop. */
  seconds: number;
  /** The second that tells the story on its own, shown when nothing may move. */
  still: number;
  /** The eyes may follow the pointer. */
  follow?: boolean;
  pose: (p: number) => Pose;
}

/** One moment of a loop, worked out to numbers. */
export interface Frame {
  s: Record<Scalar, number>;
  /** Turn at each joint, degrees. */
  bend: Record<ArmId, number[]>;
  len: Record<ArmId, number>;
  pulse: Record<ArmId, [number, number]>;
  fx: Effect[];
}

export function evaluate(motion: Motion, seconds: number): Frame {
  const p = (((seconds / motion.seconds) % 1) + 1) % 1;
  const raw = motion.pose(p);
  const out = { s: {}, bend: {}, len: {}, pulse: {}, fx: raw.fx ?? [] } as unknown as Frame;
  for (const k of SCALARS) out.s[k] = raw[k] ?? REST[k];
  for (const id of ARMS) {
    const a = { ...ARM_REST, ...raw.all, ...raw.arms?.[id] };
    const last = RIG.arms[id].p.length / 3 - 1;
    out.bend[id] = Array.from({ length: last + 1 }, (_, i) => {
      const u = i / last;
      return a.root * smooth(u / 0.3)
        + a.curl * u ** 1.6
        + a.tip * smooth((u - 0.6) / 0.4)
        + a.amp * u ** 1.2 * Math.sin(TAU * (a.n * p - a.k * u + a.ph));
    });
    out.len[id] = a.len;
    out.pulse[id] = [a.pulse, a.pulseO];
  }
  return out;
}

const TOOTH = 45; // the gear looks the same every eighth of a turn
const mixTurn = (a: number, b: number, k: number) => { // shortest way round, so a spin never unwinds
  const d = ((b - a) % TOOTH + TOOTH * 1.5) % TOOTH - TOOTH / 2;
  return a + d * k;
};

export function mix(A: Frame, B: Frame, k: number): Frame {
  // what only one of the two has (data dots, effects) fades out, then the other's fades in
  const src = k < 0.5 ? A : B;
  const fade = Math.abs(1 - 2 * k);
  const out = { s: {}, bend: {}, len: {}, pulse: {}, fx: src.fx.map((f) => ({ ...f, o: f.o * fade })) } as unknown as Frame;
  for (const key of SCALARS) out.s[key] = (key === 'gear' ? mixTurn : lerp)(A.s[key], B.s[key], k);
  for (const id of ARMS) {
    out.bend[id] = A.bend[id].map((v, i) => lerp(v, B.bend[id][i], k));
    out.len[id] = lerp(A.len[id], B.len[id], k);
    out.pulse[id] = [src.pulse[id][0], src.pulse[id][1] * fade];
  }
  return out;
}
