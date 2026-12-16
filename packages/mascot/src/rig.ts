// Draws the Mascot as one inline SVG and plays its loops.
import { ARMS, clamp, evaluate, lerp, mix, smooth, type ArmId, type Effect, type Frame, type Motion } from './pose.js';
import type { Guard } from './guard.js';
import { RIG, type Gradient } from './rig-data.js';

const NS = 'http://www.w3.org/2000/svg';
const RAD = Math.PI / 180;
const AX = RIG.axis;
const BASE_Y = 530; // where head meets tentacles; squash and tilt pivot here
const FPS = 30; // twice as many cost twice the work, and at this size nobody sees them

// ---------- geometry ----------
const f1 = (v: number) => Math.round(v * 10) / 10;

interface Joints {
  x: number[];
  y: number[];
  w: number[];
  /** Degrees, screen direction. */
  turn: number[];
}

// + turns left arms outward; right arms are the mirror image
const SIDE = Object.fromEntries(ARMS.map((id) => [id, RIG.arms[id].p.at(-3)! < AX ? 1 : -1])) as Record<ArmId, 1 | -1>;

/** Bend one arm. A branch rides on the arm it grows from, so that one has to be solved first. */
function bendArm(id: ArmId, frame: Frame, solved: Partial<Record<ArmId, Joints>>): Joints {
  const { p, fork } = RIG.arms[id];
  const n = p.length / 3;
  const side = SIDE[id];
  const bend = frame.bend[id];
  let x = p[0];
  let y = p[1];
  let base = 0;
  if (fork) {
    const P = solved[fork.from]!;
    const R = RIG.arms[fork.from].p;
    const at = fork.at * (P.x.length - 1);
    const i = Math.min(P.x.length - 2, Math.floor(at));
    const k = at - i;
    const turn = lerp(P.turn[i], P.turn[i + 1], k);
    const c = Math.cos(turn * RAD);
    const s = Math.sin(turn * RAD);
    // keep the small rest offset between fork point and branch root
    const ox = p[0] - lerp(R[i * 3], R[i * 3 + 3], k);
    const oy = p[1] - lerp(R[i * 3 + 1], R[i * 3 + 4], k);
    x = lerp(P.x[i], P.x[i + 1], k) + ox * c - oy * s;
    y = lerp(P.y[i], P.y[i + 1], k) + ox * s + oy * c;
    base = turn;
  }
  const [at, strength] = frame.pulse[id];
  const width = (i: number) =>
    p[i * 3 + 2] + (strength > 0.01 ? strength * 5.5 * Math.exp(-(((i / (n - 1) - at) / 0.085) ** 2)) : 0);
  const len = frame.len[id];
  const out: Joints = { x: [x], y: [y], w: [width(0)], turn: [base + side * bend[0]] };
  for (let i = 1; i < n; i++) {
    const a = (base + side * (bend[i - 1] + bend[i]) / 2) * RAD;
    const c = Math.cos(a) * len;
    const s = Math.sin(a) * len;
    const dx = p[i * 3] - p[i * 3 - 3];
    const dy = p[i * 3 + 1] - p[i * 3 - 2];
    x += dx * c - dy * s;
    y += dx * s + dy * c;
    out.x.push(x);
    out.y.push(y);
    out.w.push(width(i));
    out.turn.push(base + side * bend[i]);
  }
  return out;
}

/** Closed outline around a centreline, smoothed with quadratics through the midpoints. */
function outline({ x, y, w }: Joints): string {
  const n = x.length;
  const left: number[][] = [];
  const right: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    let tx = x[b] - x[a];
    let ty = y[b] - y[a];
    const d = Math.hypot(tx, ty) || 1;
    tx /= d;
    ty /= d;
    left.push([x[i] - ty * w[i], y[i] + tx * w[i]]);
    right.push([x[i] + ty * w[i], y[i] - tx * w[i]]);
  }
  const run = (raw: number[][]) => {
    // a midpoint spline cuts corners; push each control point out so the curve lands on it
    const pts = raw.map((q, i) =>
      i && i < raw.length - 1 ? [0, 1].map((c) => q[c] * 1.25 - (raw[i - 1][c] + raw[i + 1][c]) * 0.125) : q,
    );
    let s = '';
    for (let i = 1; i < pts.length - 1; i++) {
      const last = i === pts.length - 2;
      const q = pts[i];
      const r = pts[i + 1];
      const ex = last ? r[0] : (q[0] + r[0]) / 2;
      const ey = last ? r[1] : (q[1] + r[1]) / 2;
      s += `Q${f1(q[0])} ${f1(q[1])} ${f1(ex)} ${f1(ey)}`;
    }
    return s;
  };
  right.reverse();
  return `M${f1(left[0][0])} ${f1(left[0][1])}${run(left)}L${f1(right[0][0])} ${f1(right[0][1])}${run(right)}Z`;
}

function headPoint(x: number, y: number, s: Frame['s']): [number, number] {
  const u = clamp((BASE_Y - y) / 272);
  const k = smooth(u / 0.45);
  const dx = (x - AX) * lerp(1, s.hx, k) + s.headX * u * u;
  const dy = -(BASE_Y - y) * lerp(1, s.hy, k) + s.headY * u * u;
  const a = s.tilt * k * RAD;
  const c = Math.cos(a);
  const n = Math.sin(a);
  return [AX + dx * c - dy * n, BASE_Y + dx * n + dy * c];
}

// crown to neck, the fillet into the upper arm, then the hips between the arms
const HIPS = [[108, 541], [69.5, 534], [36, 540], [0, 539], [-36, 540], [-69.5, 534], [-108, 541]];
function headPath(s: Frame['s']): string {
  const right = RIG.head.map(([x, y]) => headPoint(AX + x, y, s));
  const left = RIG.head.slice(1).reverse().map(([x, y]) => headPoint(AX - x, y, s));
  const pts = [...left, ...right]; // open run: left fillet, over the crown, right fillet
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) { // Catmull-Rom through every point
    const a = pts[Math.max(0, i - 1)];
    const b = pts[i];
    const c = pts[i + 1];
    const e = pts[Math.min(pts.length - 1, i + 2)];
    d += `C${f1(b[0] + (c[0] - a[0]) / 6)} ${f1(b[1] + (c[1] - a[1]) / 6)}`
      + ` ${f1(c[0] - (e[0] - b[0]) / 6)} ${f1(c[1] - (e[1] - b[1]) / 6)} ${f1(c[0])} ${f1(c[1])}`;
  }
  return d + HIPS.map(([x, y]) => `L${f1(AX + x)} ${y}`).join('') + 'Z';
}

/** An eye is one round-capped stroke: a point with a fat stroke is the open dot, a thin arc is closed. */
function eyePath(open: number, arc: number): { d: string; width: number } {
  const o = clamp(open);
  const half = lerp(18, 0.01, smooth(o));
  const sag = arc * 12 * (1 - o);
  return { d: `M${f1(-half)} ${f1(sag / 2)}Q0 ${f1(-sag * 1.5)} ${f1(half)} ${f1(sag / 2)}`, width: lerp(12, 37.6, o) };
}

// ---------- tools, drawn where the artwork has them ----------
const disc = (x: number, y: number, r: number) => `M${x + r} ${y}a${r} ${r} 0 1 0 ${-2 * r} 0a${r} ${r} 0 1 0 ${2 * r} 0Z`;
const ring = (x: number, y: number, r: number, hole: number) => disc(x, y, r) + disc(x, y, hole);

const gearPath = (() => {
  let d = '';
  for (let i = 0; i < 8; i++) {
    const a = i * 45 * RAD;
    const pt = (r: number, h: number) =>
      `${f1(732.6 + r * Math.cos(a) - h * Math.sin(a))} ${f1(413 + r * Math.sin(a) + h * Math.cos(a))}`;
    d += `${i ? 'L' : 'M'}${pt(32.4, -8.3)}L${pt(42.3, -7.3)}Q${pt(43.5, -7)} ${pt(43.5, -5.6)}`
      + `L${pt(43.5, 5.6)}Q${pt(43.5, 7)} ${pt(42.3, 7.3)}L${pt(32.4, 8.3)}`;
  }
  return `${d}Z${disc(732.6, 413, 18.2)}`;
})();

const HOLES: Partial<Record<ArmId, [number, number]>> = { nodeR: [706.4, 677.2], ringL: [434.2, 742], ringR: [589.4, 742] };
const DOTS: Partial<Record<ArmId, [number, number]>> = { dotL: [479.8, 685], dotR: [543.8, 685] };
const BOLT = 'M787.2 484L774.4 531H800.8L752.2 594.6L764.6 548.6H735.4Z';
const TOOLS: Record<ArmId, Record<string, string>> = {
  wrench: { wrench: 'M277 380.6A32.1 32.1 0 1 1 265.6 409L291.6 417.6L304 407L302.2 390.8Z' },
  gear: { gear: gearPath },
  folder: {
    folderBack:
      'M202.6 557.5V507Q202.6 501 208.6 501H230Q231.6 501 232.8 502.2L240.2 509.6H275.5Q281.6 509.6 281.6 516V518.4H222Q215.5 518.4 213.4 524.5Z',
    folderFront:
      'M219.6 527.6Q220.8 524 224.6 524H288.4Q294.4 524 293 529.4L281.4 566.6Q279.6 572 274 572H209Q204.6 572 206.2 567.4Z',
  },
  claw: {
    clawRing: ring(318.3, 671.3, 17.4, 7.7),
    jawL: 'M304 671.5L283.6 692.2Q282.4 693.6 283.2 695.6L298.4 731.2H304.2V713L302.6 712L298.4 698.6L312 686.4Z',
    jawR: 'M332.6 671.5L353 692.2Q354.2 693.6 353.4 695.6L338.2 731.2H332.4V713L334 712L338.2 698.6L324.6 686.4Z',
  },
  bolt: { bolt: BOLT },
  nodeR: { nodeR: ring(...HOLES.nodeR!, 23, 12.1) },
  ringL: { ringL: ring(...HOLES.ringL!, 23, 12) },
  ringR: { ringR: ring(...HOLES.ringR!, 23, 12) },
  dotL: { dotL: disc(...DOTS.dotL!, 15.3) },
  dotR: { dotR: disc(...DOTS.dotR!, 15.3) },
};

// effects around the figure, centred on 0,0
const FX: Record<Effect['type'], string> = {
  star: 'M0-16C2-5 5-2 16 0C5 2 2 5 0 16C-2 5-5 2-16 0C-5-2-2-5 0-16Z',
  z: 'M-9-11H9V-6.5L-2.5 6.5H9V11H-9.5V6.5L2-6.5H-9Z',
  bang: 'M-5.5-24H5.5L3.6 5H-3.6ZM5.4 14.5a5.4 5.4 0 1 0-10.8 0a5.4 5.4 0 1 0 10.8 0Z',
  bubble: 'M10 0a10 10 0 1 0-20 0a10 10 0 1 0 20 0ZM6.6 0a6.6 6.6 0 1 1-13.2 0a6.6 6.6 0 1 1 13.2 0Z',
};

/** Creates an SVG element with its attributes. */
export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.append(e);
  return e;
}

export interface Actopus {
  readonly svg: SVGSVGElement;
  /** Id of the loop on show. */
  readonly motion: string;
  readonly playing: boolean;
  /** Switch loop with a cross-fade: no cut, whatever the two poses are. */
  play(next: Motion, seconds?: number): void;
  pause(): void;
  resume(): void;
  /** Calm: `resume` does nothing, and another loop shows as its one still picture. */
  setCalm(on: boolean): void;
  /** Where the pointer is. The eyes follow it in loops that allow that, and let go when it rests. */
  lookAt(x: number, y: number): void;
}

export function createActopus(host: Element, first: Motion, guard: Guard): Actopus {
  const svg = svgEl('svg', { viewBox: `${AX - 320} 190 640 640`, width: '100%', height: '100%', 'aria-hidden': 'true' });
  svg.style.cssText = 'display:block;overflow:visible';
  const defs = svgEl('defs', {}, svg);
  const gradient = (id: string, [a, b, stops]: Gradient) => {
    const g = svgEl('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, defs);
    stops.forEach((c, i) => svgEl('stop', { offset: i / (stops.length - 1), 'stop-color': c }, g));
    return `url(#${id})`;
  };
  const dark = svgEl('radialGradient', { id: 'shadow' }, defs);
  for (const [offset, alpha] of [[0, 0.34], [0.55, 0.16], [1, 0]]) {
    svgEl('stop', { offset, 'stop-color': '#1a0d14', 'stop-opacity': alpha }, dark);
  }
  const shadow = svgEl('ellipse', { cx: AX, cy: 806, rx: 170, ry: 17, fill: 'url(#shadow)' }, svg);

  const figure = svgEl('g', { class: 'figure' }, svg); // only this group takes the pointer
  const part: Record<string, SVGElement> = {};
  const armPath = {} as Record<ArmId, SVGElement>;
  const tool = {} as Record<ArmId, SVGElement>;
  for (const id of ARMS) {
    const fill = gradient(id, RIG.arms[id].grad);
    armPath[id] = svgEl('path', { fill }, figure);
    tool[id] = svgEl('g', { fill }, figure);
    for (const k in TOOLS[id]) part[k] = svgEl('path', { d: TOOLS[id][k], 'fill-rule': 'evenodd' }, tool[id]);
    const hole = HOLES[id];
    if (hole) part[`${id}Fill`] = svgEl('circle', { cx: hole[0], cy: hole[1], r: 0 }, tool[id]);
    if (id === 'bolt') part.boltHot = svgEl('path', { d: BOLT, fill: '#FFC53D', opacity: 0 }, tool[id]);
  }
  const head = svgEl('path', { fill: gradient('head', RIG.headGrad) }, figure);
  const pulse = {} as Record<ArmId, SVGElement>;
  for (const id of ARMS) pulse[id] = svgEl('circle', { r: 9, fill: '#fff', opacity: 0 }, figure);
  const eyes = [0, 1].map(() => svgEl('path', { fill: 'none', stroke: '#fff', 'stroke-linecap': 'round' }, figure));
  const fxLayer = svgEl('g', { fill: gradient('fx', [[-16, 16], [16, -16], ['#FE5072', '#FE8745']]) }, svg);
  const fxPool: SVGPathElement[] = [];
  host.append(svg);

  const trunksFirst = [...ARMS].sort((a, b) => Number(!!RIG.arms[a].fork) - Number(!!RIG.arms[b].fork));
  let pointer: { x: number; y: number; at: number } | null = null;
  let gaze = [0, 0, 0]; // where the eyes have turned to, and how far that overrules the loop's own glances

  function draw(frame: Frame): void {
    const s = frame.s;
    figure.setAttribute(
      'transform',
      `translate(${f1(s.x + AX)} ${f1(s.y + BASE_Y)}) rotate(${f1(s.rot)}) scale(${s.sx.toFixed(3)} ${s.sy.toFixed(3)}) translate(${-AX} ${-BASE_Y})`,
    );
    // the shadow tightens and fades as the figure rises
    const lift = clamp(-s.y / 90, -0.4, 1);
    shadow.setAttribute('opacity', String(f1(clamp(s.shadow * (1 - lift * 0.55)) * 100) / 100));
    shadow.setAttribute('transform', `translate(${f1(AX + s.x)} 0) scale(${(1 - lift * 0.22).toFixed(3)} 1) translate(${-AX} 0)`);

    const solved: Partial<Record<ArmId, Joints>> = {};
    for (const id of trunksFirst) solved[id] = bendArm(id, frame, solved);
    for (const id of ARMS) {
      const j = solved[id]!;
      const n = j.x.length - 1;
      const p = RIG.arms[id].p;
      armPath[id].setAttribute('d', outline(j));
      const twist = id === 'wrench' ? s.wrench : 0;
      tool[id].setAttribute(
        'transform',
        `translate(${f1(j.x[n])} ${f1(j.y[n])}) rotate(${f1(j.turn[n] + twist)}) translate(${-p[n * 3]} ${-p[n * 3 + 1]})`,
      );
      const [u, o] = frame.pulse[id];
      if (o > 0.01) {
        const at = clamp(u) * n;
        const i = Math.min(n - 1, Math.floor(at));
        pulse[id].setAttribute('cx', String(f1(lerp(j.x[i], j.x[i + 1], at - i))));
        pulse[id].setAttribute('cy', String(f1(lerp(j.y[i], j.y[i + 1], at - i))));
      }
      pulse[id].setAttribute('opacity', o.toFixed(2));
    }
    part.gear.setAttribute('transform', `rotate(${f1(s.gear % 360)} 732.6 413)`);
    part.jawL.setAttribute('transform', `rotate(${f1(s.claw)} 318.3 671.3)`);
    part.jawR.setAttribute('transform', `rotate(${f1(-s.claw)} 318.3 671.3)`);
    part.folderBack.setAttribute('transform', `rotate(${f1(-s.folder)} 206 566)`);
    for (const k of ['bolt', 'boltHot']) {
      part[k].setAttribute('transform', `translate(768 540) scale(${s.boltS.toFixed(3)}) translate(-768 -540)`);
    }
    part.boltHot.setAttribute('opacity', clamp(s.bolt).toFixed(2));
    for (const id of ['nodeR', 'ringL', 'ringR'] as const) part[`${id}Fill`].setAttribute('r', String(f1(15 * clamp(s[id]))));
    for (const id of ['dotL', 'dotR'] as const) {
      const [x, y] = DOTS[id]!;
      part[id].setAttribute('transform', `translate(${x},${y}) scale(${s[id].toFixed(3)}) translate(${-x} ${-y})`);
    }

    head.setAttribute('d', headPath(s));
    const lookX = clamp(lerp(s.lookX, gaze[0], gaze[2]), -1.2, 1.2) * 13;
    const lookY = clamp(lerp(s.lookY, gaze[1], gaze[2]), -1.2, 1.2) * 10;
    eyes.forEach((e, i) => {
      const [x, y] = headPoint(AX + (i ? 52.3 : -52.3) + lookX, 443 + lookY, s);
      const { d, width } = eyePath(i ? s.openR : s.openL, i ? s.arcR : s.arcL);
      e.setAttribute('d', d);
      e.setAttribute('stroke-width', String(f1(width)));
      e.setAttribute('transform', `translate(${f1(x)} ${f1(y)}) rotate(${f1(s.tilt)}) scale(${s.eye.toFixed(3)})`);
    });

    while (fxPool.length < frame.fx.length) fxPool.push(svgEl('path', {}, fxLayer));
    fxPool.forEach((e, i) => {
      const f: Effect | undefined = frame.fx[i];
      const seen = f && f.o >= 0.01;
      e.setAttribute('opacity', seen ? clamp(f.o).toFixed(2) : '0');
      if (!seen) return;
      if (e.getAttribute('d') !== FX[f.type]) e.setAttribute('d', FX[f.type]);
      e.setAttribute('transform', `translate(${f1(f.x)} ${f1(f.y)}) rotate(${f1(f.r ?? 0)}) scale(${(f.s * 1.8).toFixed(3)})`);
    });
  }

  // ---------- playback ----------
  let cur = first;
  let prev: Motion | null = null; // the loop being faded out
  let from: Frame | null = null; // or the picture a fade started from, when it interrupted another fade
  let t = cur.still;
  let tPrev = 0;
  let fade = 0;
  let fadeLen = 0;
  let raf = 0;
  let last = 0;
  let calm = false;

  const current = () => {
    const now = evaluate(cur, t);
    if (!prev || fade >= fadeLen) return now;
    return mix(from ?? evaluate(prev, tPrev), now, smooth(fade / fadeLen));
  };

  /** Turn the eyes a little further towards the pointer, or back to what the loop looks at. */
  const turnEyes = (now: number, step: number) => {
    let to = [gaze[0], gaze[1], 0];
    if (cur.follow && pointer && now - pointer.at < 3000) {
      const r = svg.getBoundingClientRect();
      const dx = pointer.x - (r.left + r.width / 2);
      const dy = pointer.y - (r.top + r.height * 0.4);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / (r.width * 1.2));
      to = [(dx / d) * k, (dy / d) * k, 1];
    }
    const e = 1 - Math.exp(-step * 7);
    gaze = gaze.map((v, i) => lerp(v, to[i], e));
  };

  const tick = guard((now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = (now - last) / 1000;
    if (dt < 0.9 / FPS) return;
    last = now;
    const step = Math.min(dt, 0.1); // a tab that was in the background goes on where it stopped
    t += step;
    tPrev += step;
    fade += step;
    turnEyes(now, step);
    draw(current());
  });

  const actopus: Actopus = {
    svg,
    get motion() {
      return cur.id;
    },
    get playing() {
      return raf !== 0;
    },
    play(next, seconds = 0.6) {
      if (next === cur) return;
      from = prev && fade < fadeLen ? current() : null; // carry on from what is on screen
      prev = cur;
      tPrev = t;
      cur = next;
      t = 0;
      fade = 0;
      fadeLen = seconds;
      if (raf) return;
      prev = from = null;
      t = cur.still;
      draw(evaluate(cur, t));
    },
    pause() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    resume() {
      if (raf || calm) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    },
    setCalm(on) {
      calm = on;
      if (calm) actopus.pause();
    },
    lookAt(x, y) {
      pointer = { x, y, at: performance.now() };
    },
  };
  draw(evaluate(cur, t));
  return actopus;
}
