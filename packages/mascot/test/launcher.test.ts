// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountActopusMascot } from '../src/launcher.js';

describe('mountActopusMascot launcher', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/home/workflows');
    window.n8nExternalHooks = undefined;
    delete window.__n8nMascotDebug;
    const saved = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => saved.get(k) ?? null,
        setItem: (k: string, v: string) => saved.set(k, v),
      },
    });
  });

  afterEach(() => {
    window.n8nExternalHooks = undefined;
    delete window.__n8nMascotDebug;
    vi.restoreAllMocks();
  });

  it('skips duplicate main.routeChange hook when externalRouteUpdates is true and cleans up on destroy', () => {
    const injectStyles = vi.fn((root: ShadowRoot, css: string) => {
      const style = document.createElement('style');
      style.textContent = css;
      root.appendChild(style);
    });
    const isHiddenPath = vi.fn((p: string) => p.startsWith('/signin'));

    const handle = mountActopusMascot({
      onActivate: vi.fn(),
      injectStyles,
      isHiddenPath,
      externalRouteUpdates: true,
    });

    expect(injectStyles).toHaveBeenCalledTimes(1);
    expect(window.n8nExternalHooks?.main?.routeChange).toBeUndefined();
    expect(window.__n8nMascotDebug).toBeDefined();
    expect(document.querySelector('[data-n8n-mascot-host]')).not.toBeNull();

    handle.setPath('/signin');
    expect(isHiddenPath).toHaveBeenCalledWith('/signin');
    expect(document.querySelector('[data-n8n-mascot-host]')?.hasAttribute('data-away')).toBe(true);

    handle.setPath('/home/workflows');
    handle.setModalOpen(true);
    expect(document.querySelector('[data-n8n-mascot-host]')?.hasAttribute('data-away')).toBe(true);

    // Forwarding store via setPath attaches the Pinia push listener even when externalRouteUpdates is true
    const listeners: Array<(m: { type: string; data?: Record<string, unknown> }) => void> = [];
    const fakeStore = {
      _p: { _s: new Map([['push', { addEventListener: (fn: (m: { type: string; data?: Record<string, unknown> }) => void) => listeners.push(fn) }]]) },
    };
    handle.setModalOpen(false);
    handle.setPath('/workflow/A', fakeStore);
    expect(listeners).toHaveLength(1);
    listeners[0]({ type: 'executionStarted', data: { executionId: '1', workflowId: 'A' } });
    expect(window.__n8nMascotDebug?.state).toBe('running');

    handle.destroy();
    expect(document.querySelector('[data-n8n-mascot-host]')).toBeNull();
    expect(window.__n8nMascotDebug).toBeUndefined();
    expect(window.n8nExternalHooks?.workflowRun?.runWorkflow).toHaveLength(0);
    expect(window.n8nExternalHooks?.pushConnection?.executionFinished).toHaveLength(0);
  });

  it('notifies onError when running inside an iframe so caller can show static launcher', () => {
    const onError = vi.fn();
    const topSpy = vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);

    const handle = mountActopusMascot({
      onActivate: vi.fn(),
      onError,
    });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-n8n-mascot-host]')).toBeNull();
    handle.destroy();
    topSpy.mockRestore();
  });
});
