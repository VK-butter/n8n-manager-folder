// Listens to the Host UI: what the run on screen is doing, and which page is open.
import type { State } from './float.js';
import type { Guard } from './guard.js';

type Hook = (store: unknown, metadata?: unknown) => void;

declare global {
  interface Window {
    n8nExternalHooks?: Record<string, Record<string, Hook[] | undefined> | undefined>;
  }
}

export interface HostEvents {
  run(state: State): void;
  /** Path without n8n's own base path. */
  page(path: string): void;
}

export interface HostSignalHandle {
  notifyPath(nextPath: string, store?: unknown): void;
  destroy(): void;
}

export interface WatchHostUiOptions {
  listenRouteChange?: boolean;
}

interface RunMessage {
  type: string;
  data?: { executionId?: string; workflowId?: string; status?: string };
}
interface PushStore {
  addEventListener?: (listener: (message: RunMessage) => void) => void;
}

/** What a run message means for the Mascot; most of them mean nothing. */
function meaning({ type, data }: RunMessage): State | undefined {
  switch (type) {
    case 'executionStarted':
    case 'nodeExecuteBefore':
      return 'running';
    case 'executionWaiting':
      return 'waiting';
    case 'executionFinished':
      if (data?.status === 'success') return 'success';
      return data?.status === 'error' || data?.status === 'crashed' ? 'error' : 'idle';
    case 'testWebhookDeleted':
      return 'idle';
    default:
      return undefined;
  }
}

const pageOf = (path: string) => path.split('/').slice(0, 3).join('/'); // opening a node only adds to /workflow/<id>

/**
 * n8n's live run messages are the main signal: they carry the real status, and they also come for runs that are not
 * saved, where the finish hook stays silent. Their store is private to n8n, so if it ever moves, the hooks take over.
 */
export function watchHostUi(
  { run, page }: HostEvents,
  guard: Guard,
  options: WatchHostUiOptions = {},
): HostSignalHandle {
  const runs = new Map<string, string>(); // execution id -> the page it belongs to
  let path = window.location.pathname;
  let live = false; // the store was found
  let heard = -Infinity; // when it last had something to say about this page
  const cleanups: Array<() => void> = [];

  const listen = (store: unknown) => {
    if (live) return;
    const push = (store as { _p?: { _s?: Map<string, PushStore> } } | undefined)?._p?._s?.get('push');
    if (typeof push?.addEventListener !== 'function') return;
    live = true;
    push.addEventListener(
      guard((message: RunMessage) => {
        const { executionId = '', workflowId } = message.data ?? {};
        const from = workflowId ? `/workflow/${workflowId}` : runs.get(executionId);
        if (message.type === 'executionStarted') runs.set(executionId, from ?? '');
        if (message.type === 'executionFinished') runs.delete(executionId);
        const state = meaning(message);
        if (!state || from !== pageOf(path)) return; // a run left behind on another page keeps talking
        heard = performance.now();
        run(state);
      }),
    );
  };

  const on = (group: string, name: string, fn: (metadata: Record<string, any>) => void) => {
    const hooks = (window.n8nExternalHooks ??= {});
    const list = ((hooks[group] ??= {})[name] ??= []);
    const wrapped: Hook = guard((store: unknown, metadata?: unknown) => {
      listen(store);
      fn((metadata ?? {}) as Record<string, any>);
    });
    list.push(wrapped);
    cleanups.push(() => {
      const current = window.n8nExternalHooks?.[group]?.[name];
      if (!current) return;
      const idx = current.indexOf(wrapped);
      if (idx !== -1) current.splice(idx, 1);
    });
  };

  const notifyPath = (nextPath: string, store?: unknown) => {
    if (store !== undefined) listen(store);
    const was = pageOf(path);
    path = nextPath;
    if (pageOf(path) !== was) run('idle');
    page(path);
  };

  on('nodeView', 'onRunWorkflow', () => {}); // fires before the first run is sent: the last chance to start listening
  on('workflowRun', 'runWorkflow', () => {
    if (!live) return run('running');
    // accepted, and nothing started: it waits for a test webhook
    const sent = performance.now();
    const from = pageOf(path);
    setTimeout(guard(() => {
      if (heard < sent && from === pageOf(path)) run('waiting');
    }), 400);
  });
  on('pushConnection', 'executionFinished', ({ resultDataError }) => {
    if (live) return;
    // errorMessage is filled in even when the run succeeds; only resultDataError tells them apart
    if (!resultDataError) run('success');
    else run(resultDataError.name === 'ManualExecutionCancelledError' ? 'idle' : 'error');
  });

  if (options.listenRouteChange !== false) {
    on('main', 'routeChange', ({ to }) => {
      notifyPath(to?.path ?? window.location.pathname);
    });
  }

  return {
    notifyPath,
    destroy() {
      while (cleanups.length > 0) {
        cleanups.pop()!();
      }
    },
  };
}
