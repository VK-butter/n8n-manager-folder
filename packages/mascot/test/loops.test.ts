import { describe, expect, it } from 'vitest';
import alarm from '../src/motions/alarm.js';
import cheer from '../src/motions/cheer.js';
import drift from '../src/motions/drift.js';
import hello from '../src/motions/hello.js';
import jet from '../src/motions/jet.js';
import sleep from '../src/motions/sleep.js';
import think from '../src/motions/think.js';
import work from '../src/motions/work.js';
import { ARMS, evaluate, type Frame } from '../src/pose.js';

/** What can be seen of a frame, as a flat list. Parts that are faded out do not count. */
function seen({ s, bend, len, pulse, fx }: Frame): number[] {
  const turn = ((s.gear % 45) + 45) % 45; // the gear looks the same every eighth of a turn
  return [
    ...Object.values({ ...s, gear: Math.min(turn, 45 - turn) }),
    ...ARMS.flatMap((id) => [...bend[id], len[id], ...(pulse[id][1] > 0.001 ? pulse[id] : [0, 0])]),
    ...fx.flatMap((f) => (f.o > 0.001 ? [f.x, f.y, f.s, f.r ?? 0, f.o] : [])).sort((a, b) => a - b),
  ];
}

describe('loops', () => {
  it.each([drift, work, think, cheer, alarm, sleep, hello, jet])('$id ends where it begins', (loop) => {
    const start = seen(evaluate(loop, 0));
    const end = seen(evaluate(loop, loop.seconds - 1e-6));
    expect(end).toHaveLength(start.length);
    expect(Math.max(...start.map((v, i) => Math.abs(v - end[i])))).toBeLessThan(0.01);
    expect(start.every(Number.isFinite)).toBe(true);
  });
});
