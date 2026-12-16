// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { watchHostUi } from '../src/host-signals.js';

type Message = { type: string; data?: Record<string, unknown> };

/** A stand-in for n8n: fires its hooks, and speaks through its private `push` store when it has one. */
function fakeN8n({ push }: { push: boolean }) {
  const states: string[] = [];
  const listeners: Array<(m: Message) => void> = [];
  const store = {
    _p: { _s: new Map(push ? [['push', { addEventListener: (fn: (m: Message) => void) => listeners.push(fn) }]] : []) },
  };
  const hook = (group: string, name: string, metadata?: unknown) =>
    window.n8nExternalHooks?.[group]?.[name]?.forEach((fn) => fn(store, metadata));
  watchHostUi({ run: (state) => states.push(state), page: () => {} }, (fn) => fn);
  hook('main', 'routeChange', { to: { path: '/workflow/A' } });
  states.length = 0;
  return {
    states,
    hook,
    open: (path: string) => hook('main', 'routeChange', { to: { path } }),
    say: (type: string, data?: Record<string, unknown>) => listeners.forEach((fn) => fn({ type, data })),
  };
}

describe('what the Mascot hears from n8n', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.n8nExternalHooks = undefined;
  });

  it.each([
    ['success', 'success'],
    ['error', 'error'],
    ['crashed', 'error'],
    ['canceled', 'idle'],
  ])('run messages: a run that ends as %s shows %s', (status, shown) => {
    const n8n = fakeN8n({ push: true });
    n8n.say('executionStarted', { executionId: '1', workflowId: 'A' });
    n8n.say('executionWaiting', { executionId: '1' });
    n8n.say('nodeExecuteBefore', { executionId: '1' });
    n8n.hook('pushConnection', 'executionFinished', { resultDataError: { name: 'ignored while the messages work' } });
    n8n.say('executionFinished', { executionId: '1', workflowId: 'A', status });
    expect(n8n.states).toEqual(['running', 'waiting', 'running', shown]);
  });

  it('a run left behind on another page is ignored, and picked up again on the way back', () => {
    const n8n = fakeN8n({ push: true });
    n8n.say('executionStarted', { executionId: '1', workflowId: 'A' });
    n8n.open('/workflow/A/node-1'); // opening a node is not leaving
    n8n.open('/workflow/B');
    n8n.say('nodeExecuteBefore', { executionId: '1' });
    n8n.say('testWebhookDeleted', { workflowId: 'A' });
    n8n.open('/workflow/A');
    n8n.say('nodeExecuteBefore', { executionId: '1' });
    expect(n8n.states).toEqual(['running', 'idle', 'idle', 'running']);
  });

  it('a run that is accepted but does not start is waiting for its test webhook', () => {
    const n8n = fakeN8n({ push: true });
    n8n.hook('workflowRun', 'runWorkflow');
    vi.advanceTimersByTime(500);
    n8n.say('testWebhookDeleted', { workflowId: 'A' });
    expect(n8n.states).toEqual(['waiting', 'idle']);

    n8n.hook('workflowRun', 'runWorkflow');
    vi.advanceTimersByTime(100);
    n8n.say('executionStarted', { executionId: '2', workflowId: 'A' });
    vi.advanceTimersByTime(500);
    expect(n8n.states.slice(2)).toEqual(['running']);
  });

  it.each([
    [undefined, 'success'],
    [{ name: 'NodeOperationError' }, 'error'],
    [{ name: 'ManualExecutionCancelledError' }, 'idle'],
  ])('without the run messages the hooks take over: %o shows %s', (resultDataError, shown) => {
    const n8n = fakeN8n({ push: false });
    n8n.hook('workflowRun', 'runWorkflow');
    // n8n fills errorMessage in even when the run succeeds
    n8n.hook('pushConnection', 'executionFinished', { resultDataError, errorMessage: 'There was a problem' });
    expect(n8n.states).toEqual(['running', shown]);
  });
});
