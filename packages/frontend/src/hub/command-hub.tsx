import { Component, render, type ComponentChildren } from 'preact';
import type { WorkflowSummary } from '@n8n-fm/shared';
import type { N8nRestClient, TriggerNode } from '../host/n8n-client.js';
import { HUB_HOST_ATTR, injectShadowStyles } from '../host/version-and-anchors.js';
import type { PluginState } from '../ui/state.js';
import { contained, isForHost, mountSidebarEntry, warn, watchHostTheme, watchPageArea } from './host-layout.js';
import hubCss from './hub.css?inline';
import { SchedulesView, type SchedulesViewProps } from './SchedulesView.js';
import { buildJobs } from './week.js';

export interface CommandHubDeps {
  nonce: string;
  n8nApi: Pick<N8nRestClient, 'listTriggers' | 'getInstanceTimezone' | 'getPublished'>;
  shared(): Pick<PluginState, 'workflows' | 'folders' | 'assignments' | 'error'>;
  refreshShared(): Promise<void>;
  switchWorkflow(workflow: WorkflowSummary, on: boolean, versionId?: string): Promise<void>; // switches, then waits for a refresh that started afterwards
  openWorkflow(id: string): void;
  onOpenChange(open: boolean): void;
}

type Nodes = TriggerNode[] | null;
type Version = { versionId: string; nodes: Nodes };

/**
 * The versions that ran until they were switched off here. n8n itself would publish the newest draft.
 * sessionStorage carries them over a page reload; without it they live in memory.
 */
const STORE_KEY = 'n8n-fm:hub:switched-off:v1';

function loadVersions(): Map<string, Version> {
  try {
    const saved = Object.entries(JSON.parse(window.sessionStorage.getItem(STORE_KEY) ?? '{}') as Record<string, Version | null>);
    return new Map(
      saved.filter((e): e is [string, Version] => typeof e[1]?.versionId === 'string' && (e[1].nodes === null || Array.isArray(e[1].nodes))),
    );
  } catch {
    return new Map();
  }
}

function saveVersions(versions: Map<string, Version>): void {
  try {
    window.sessionStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(versions)));
  } catch {
    // Blocked or full: memory still has them
  }
}

class PageBoundary extends Component<{ onError(err: unknown): void; children: ComponentChildren }, { failed: boolean }> {
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(err: unknown) {
    this.props.onError(err);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const KEY_EVENTS = ['keydown', 'keyup', 'copy', 'cut', 'paste'];
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function createCommandHub(deps: CommandHubDeps): {
  toggle(): void;
  close(): void;
  isOpen(): boolean;
  sharedChanged(): void;
  forget(workflowId: unknown): void; // it was published outside the hub
  destroy(): void;
} {
  let page: {
    host: HTMLElement;
    shadow: ShadowRoot;
    focusBefore: Element | null;
    area?: ReturnType<typeof watchPageArea>;
    stopTheme?: () => void;
  } | null = null;
  let status: SchedulesViewProps['status'] = 'loading';
  let error: string | null = null;
  let theme: SchedulesViewProps['theme'] = 'dark';
  let zone: string | null = null;
  let triggers: Map<string, Nodes> | null = null; // as last read in this opening
  let jobs: SchedulesViewProps['jobs'] = [];
  let request = 0; // the newest load; older answers are dropped
  let refreshing = 0; // own calls of refreshShared that are running
  const versions = loadVersions();
  const switching = new Map<string, boolean>(); // workflow id -> to on or to off

  const close = contained(() => {
    if (!page) return;
    const { host, shadow, focusBefore, area, stopTheme } = page;
    const hadFocus = document.activeElement === host || document.activeElement === document.body;
    page = null;
    request += 1;
    triggers = null;
    jobs = [];
    status = 'loading';
    error = null;
    host.remove();
    area?.stop();
    stopTheme?.();
    contained(() => render(null, shadow), () => {})();
    entry.setCurrent(false);
    deps.onOpenChange(false);
    if (hadFocus && focusBefore?.isConnected) (focusBefore as HTMLElement).focus({ preventScroll: true });
  }, () => {});
  const fail = (err: unknown) => {
    warn(err);
    close();
  };

  const draw = contained(() => {
    if (!page) return;
    render(
      // Closing has to wait until Preact has finished the render that failed.
      <PageBoundary onError={(err) => queueMicrotask(() => page && fail(err))}>
        <SchedulesView
          jobs={jobs}
          folders={deps.shared().folders}
          timeZone={zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
          theme={theme}
          status={status}
          error={error}
          onToggle={switchJob}
          onOpen={openWorkflow}
          onRetry={reload}
          onClose={close}
        />
      </PageBoundary>,
      page.shadow,
    );
  }, close);

  /** Forgets the version of every workflow that runs again. A list read before a switch-off does not count. */
  const dropRunning = () => {
    const before = versions.size;
    for (const w of deps.shared().workflows) {
      const kept = versions.get(w.id);
      if (!kept || !w.active || switching.get(w.id) === false) continue;
      if (kept.versionId === w.activeVersionId) triggers?.set(w.id, kept.nodes); // until the triggers are read again
      versions.delete(w.id);
    }
    if (versions.size !== before) saveVersions(versions);
  };

  const build = () => {
    if (!triggers || !zone) return;
    const { workflows, assignments } = deps.shared();
    const known = workflows.filter((w) => triggers!.has(w.id)); // one that is new to us comes with the next read
    const nodes = known.map((w) => {
      const kept = w.active ? undefined : versions.get(w.id);
      return { workflowId: w.id, nodes: kept ? kept.nodes : triggers!.get(w.id)! };
    });
    jobs = buildJobs(known, nodes, assignments, zone);
  };

  const load = async (refresh: boolean) => {
    const mine = (request += 1);
    const isOld = () => !page || mine !== request;
    status = 'loading';
    error = null;
    try {
      if (refresh) {
        draw();
        refreshing += 1;
        await deps.refreshShared().finally(() => (refreshing -= 1));
        if (isOld()) return;
      }
      const shared = deps.shared();
      if (shared.error) throw new Error(shared.error);
      build(); // the new list with the triggers we have, so that a switch shows at once
      draw();
      const [read, readZone] = await Promise.all([
        deps.n8nApi.listTriggers(shared.workflows),
        refresh || !zone ? deps.n8nApi.getInstanceTimezone() : zone,
      ]);
      if (isOld()) return;
      triggers = new Map(read.map((t) => [t.workflowId, t.nodes]));
      zone = readZone;
      build();
      status = 'ready';
    } catch (err) {
      if (isOld()) return;
      status = 'error';
      error = messageOf(err);
    }
    draw();
  };
  const reload = () => void load(true).catch(fail);

  const openWorkflow = contained((id: string) => {
    close();
    deps.openWorkflow(id);
  }, close);

  /** Rejects with a message for the user. */
  const switchJob = async (id: string) => {
    const job = jobs.find((j) => j.id === id);
    const workflow = deps.shared().workflows.find((w) => w.id === id);
    if (!job || !workflow) throw new Error('It is no longer in n8n.');
    const on = !job.active; // the opposite of what the user saw
    if (switching.has(id)) throw new Error('It is still being switched. Try again in a moment.');
    const openedAs = page;
    let previous: Version | undefined;
    let kept: Version | undefined;
    switching.set(id, on);
    try {
      const now = await deps.n8nApi.getPublished(id); // the list can be old
      if (now.active === on) {
        await deps.refreshShared(); // a colleague did it, and may have published something newer
      } else {
        if (!on && now.activeVersionId) {
          // Before the request, so that a page reload during it loses nothing
          previous = versions.get(id);
          kept = { versionId: now.activeVersionId, nodes: now.nodes };
          versions.set(id, kept);
          saveVersions(versions);
        }
        await deps.switchWorkflow({ ...workflow, checksum: now.checksum }, on, on ? versions.get(id)?.versionId : undefined);
      }
    } catch (err) {
      const { status: answer } = err as { status?: number };
      // Without an answer it may have been switched off all the same. If not, the version goes once it is seen on.
      if (answer !== undefined && kept && versions.get(id) === kept) {
        if (previous) versions.set(id, previous);
        else versions.delete(id);
        saveVersions(versions);
      }
      switching.delete(id);
      if (answer === 409) await deps.refreshShared();
      // Nobody sees the message of a page that is gone
      if (page !== openedAs) console.warn(`[n8n-manager-folder] Could not switch ${on ? 'on' : 'off'} ${workflow.name}:`, err);
      throw err;
    }
    switching.delete(id);
    const failed = deps.shared().error;
    if (!failed || !page) return;
    status = 'error'; // switched, but the list on screen is from before
    error = failed;
    draw();
  };

  const open = contained(() => {
    deps.onOpenChange(true);
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    const host = document.createElement('div');
    host.setAttribute(HUB_HOST_ATTR, 'true');
    host.className = 'ignore-key-press-canvas'; // n8n looks for it on the focused element, and sees only this one
    host.tabIndex = -1;
    Object.assign(host.style, { position: 'fixed', right: '0', bottom: '0', zIndex: '100', outline: 'none' });
    const shadow = host.attachShadow({ mode: 'open' });
    const opened: NonNullable<typeof page> = { host, shadow, focusBefore: focused };
    page = opened;
    injectShadowStyles(shadow, hubCss, deps.nonce);
    document.body.append(host);
    entry.setCurrent(true);
    opened.area = watchPageArea(({ left, top }) => {
      host.style.left = `${left}px`;
      host.style.top = `${top}px`;
    }, close);
    opened.stopTheme = watchHostTheme((next) => {
      if (next === theme) return;
      theme = next;
      draw();
    }, close);
    if (!host.isConnected) {
      // One of them failed and closed the page before it could be kept
      opened.area.stop();
      opened.stopTheme();
      return;
    }
    reload();
    shadow.querySelector('h1')?.focus({ preventScroll: true });
  }, close);

  const toggle = () => (page ? close() : open());

  /**
   * Keeps keys and the clipboard away from n8n, whose canvas is behind the page. n8n listens on document in both phases, so this
   * stops them on window, before document. The browser's default action is not affected. Inside the page a copy of the
   * key is sent to where it was pressed: it is not composed, so it cannot leave the Shadow Root.
   */
  const shield = contained((e: Event) => {
    if (!page) return;
    const path = e.composedPath();
    if (isForHost(e)) return;
    e.stopPropagation();
    if (e.type !== 'keydown' || !path.includes(page.shadow)) return;
    const { key, code, location, repeat, isComposing, ctrlKey, shiftKey, altKey, metaKey } = e as KeyboardEvent;
    const held = { key, code, location, repeat, isComposing, ctrlKey, shiftKey, altKey, metaKey };
    const isFree = path[0]!.dispatchEvent(new KeyboardEvent('keydown', { ...held, bubbles: true, cancelable: true }));
    if (!isFree) e.preventDefault();
  }, close);

  const entry = mountSidebarEntry({
    nonce: deps.nonce,
    onClick: toggle,
    onHostNavigation: close,
    onCheck: () => page?.area?.update(),
  });
  for (const type of KEY_EVENTS) window.addEventListener(type, shield, true);

  return {
    toggle,
    close,
    isOpen: () => page !== null,
    sharedChanged: contained(() => {
      dropRunning();
      if (page && refreshing === 0) void load(false).catch(fail);
    }, close),
    forget: contained((workflowId) => {
      if (typeof workflowId === 'string' && versions.delete(workflowId)) saveVersions(versions);
    }, close),
    destroy() {
      close();
      entry.destroy();
      for (const type of KEY_EVENTS) window.removeEventListener(type, shield, true);
    },
  };
}
