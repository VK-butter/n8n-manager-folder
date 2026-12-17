// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFloatingMascot, type FloatingMascot } from '../src/float.js';
import { createGuard } from '../src/guard.js';

const $ = (mascot: FloatingMascot, id: string) => mascot.host.shadowRoot!.getElementById(id)!;

describe('floating Mascot', () => {
  let mascot: FloatingMascot;
  const load = () => {
    mascot = createFloatingMascot(() => {}, createGuard(() => mascot.destroy()));
    mascot.cover(false);
  };
  const reload = () => {
    mascot.destroy();
    load();
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); // not the drawing: minutes of it would take minutes
    const saved = new Map<string, string>();
    const localStorage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) };
    Object.defineProperty(window, 'localStorage', { value: localStorage, configurable: true });
    load();
  });
  afterEach(() => {
    mascot.destroy();
    vi.useRealTimers();
  });

  it('shows one loop per state', () => {
    const shown = (['running', 'waiting', 'success', 'error', 'idle'] as const).map((state) => {
      mascot.set(state);
      return mascot.pet.motion;
    });
    expect(shown).toEqual(['work', 'think', 'cheer', 'alarm', 'drift']);
  });

  it('cheers once, stays alarmed until it is clicked, and waves when it is', () => {
    mascot.set('success');
    vi.advanceTimersByTime(5000);
    expect(mascot.state).toBe('idle');

    mascot.set('error');
    vi.advanceTimersByTime(600_000);
    expect(mascot.pet.motion).toBe('alarm');
    $(mascot, 'body').click();
    expect([mascot.state, mascot.pet.motion]).toEqual(['idle', 'hello']);
    vi.advanceTimersByTime(5000);
    expect(mascot.pet.motion).toBe('drift');
  });

  it('a click during the cheer does not leave it cheering for ever', () => {
    mascot.set('success');
    $(mascot, 'body').click();
    vi.advanceTimersByTime(5000);
    expect([mascot.state, mascot.pet.motion]).toEqual(['idle', 'drift']);
  });

  it('falls asleep after three minutes, stops drawing a minute later, and wakes for a click or a run', () => {
    vi.advanceTimersByTime(181_000);
    expect([mascot.pet.motion, mascot.pet.playing]).toEqual(['sleep', true]);
    vi.advanceTimersByTime(60_000);
    expect(mascot.pet.playing).toBe(false);
    $(mascot, 'body').click();
    expect([mascot.pet.motion, mascot.pet.playing]).toEqual(['hello', true]);
    vi.advanceTimersByTime(300_000);
    expect(mascot.pet.playing).toBe(false);
    mascot.set('running');
    expect([mascot.pet.motion, mascot.pet.playing]).toEqual(['work', true]);
  });

  it('paused: still changes its picture with the run, never moves, and stays paused after a reload', () => {
    $(mascot, 'pause').click();
    for (const state of ['running', 'success', 'error'] as const) {
      mascot.set(state);
      mascot.cover(true);
      mascot.cover(false);
      expect(mascot.pet.playing).toBe(false);
    }
    expect(mascot.pet.motion).toBe('alarm');
    reload();
    expect(mascot.pet.playing).toBe(false);
    expect($(mascot, 'pause').getAttribute('aria-label')).toBe('Play Actopus');
    $(mascot, 'pause').click();
    expect(mascot.pet.playing).toBe(true);
  });

  it('hidden: stays hidden through runs, pages and a reload, until it is called back', () => {
    $(mascot, 'hide').click();
    mascot.set('running');
    mascot.cover(true);
    mascot.cover(false);
    reload();
    expect([$(mascot, 'pet').hidden, $(mascot, 'back').hidden, mascot.pet.playing]).toEqual([true, false, false]);
    $(mascot, 'back').click();
    expect([$(mascot, 'pet').hidden, $(mascot, 'back').hidden, mascot.pet.motion]).toEqual([false, true, 'hello']);
    reload();
    expect($(mascot, 'pet').hidden).toBe(false);
  });

  it('remembers its corner, and survives broken storage', () => {
    mascot.moveTo('tl');
    reload();
    expect(mascot.corner).toBe('tl');
    window.localStorage.setItem('n8n-fm:mascot:v1', '{"corner":"middle","hidden":"yes"');
    reload();
    expect([mascot.corner, $(mascot, 'pet').hidden]).toEqual(['br', false]);
  });

  it('draws nothing while the Host UI needs the spot', () => {
    mascot.cover(true);
    mascot.set('running');
    expect(mascot.pet.playing).toBe(false);
    mascot.cover(false);
    expect([mascot.pet.motion, mascot.pet.playing]).toEqual(['work', true]);
  });

  it.each([
    ['a click', 'play', () => $(mascot, 'body').click()],
    ['a timer', 'play', () => vi.advanceTimersByTime(181_000)],
    ['the pointer', 'lookAt', () => window.dispatchEvent(new PointerEvent('pointermove'))],
    ['its own buttons', 'setCalm', () => $(mascot, 'pause').click()],
  ] as const)('an error behind %s: it leaves with one note, and nothing gets out', (_, broken, act) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const uncaught = vi.fn();
    window.addEventListener('error', uncaught);
    mascot.pet[broken] = () => {
      throw new Error('broken');
    };
    act();
    act();
    expect([mascot.host.isConnected, warn.mock.calls.length, uncaught.mock.calls.length]).toEqual([false, 1, 0]);
    window.removeEventListener('error', uncaught);
    warn.mockRestore();
  });

  it('after its first error it stays silent, also where n8n keeps calling it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const leave = vi.fn();
    const hook = vi.fn(() => {
      throw new Error('broken');
    });
    const guarded = createGuard(leave)(hook);
    guarded();
    guarded();
    expect([hook.mock.calls.length, leave.mock.calls.length, warn.mock.calls.length]).toEqual([1, 1, 1]);
    warn.mockRestore();
  });

  it('calls onActivate on click and Enter/Space, but skips after a drag', () => {
    const onActivate = vi.fn();
    const custom = createFloatingMascot(() => {}, createGuard(() => custom.destroy()), onActivate);
    custom.cover(false);
    const body = $(custom, 'body');

    expect(body.getAttribute('aria-label')).toBe('Open Actopus Folder Manager');
    body.click();
    body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(onActivate).toHaveBeenCalledTimes(3);

    // Simulate pointer drag (>6px) followed by click -> should NOT activate
    body.setPointerCapture = () => {};
    body.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 10, clientY: 10, pointerId: 1 }));
    body.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 40, pointerId: 1 }));
    body.dispatchEvent(new PointerEvent('pointerup', { clientX: 40, clientY: 40, pointerId: 1 }));
    body.click();
    expect(onActivate).toHaveBeenCalledTimes(3);

    custom.destroy();
  });
});
