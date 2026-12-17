import { Component, render, type ComponentChildren } from 'preact';
import type { FolderModalSnapshot } from '../domain/folder-modal-controller.js';
import type { WorkflowSummary } from '../domain/workflows.js';
import type { N8nRestClient, TriggerNode } from '../host/n8n-client.js';
import { HUB_HOST_ATTR, injectShadowStyles } from '../host/host-runtime.js';
import { contained, isFocusLost, isForHost, mountSidebarEntry, warn, watchHostTheme, watchPageArea } from './host-layout.js';
import hubCss from './hub.css?inline';
import { readScheduleRules } from './schedule-rules.js';
import { SchedulesView, type SchedulesViewProps } from './SchedulesView.js';
import { buildJobs, usableZone } from './week.js';

export interface CommandHubDeps {
  nonce: string;
  n8nApi: Pick<N8nRestClient, 'listTriggers' | 'getInstanceTimezone' | 'getPublished'>;
  shared(): Pick<FolderModalSnapshot, 'workflows' | 'folders' | 'assignments' | 'error'>;
  refreshShared(): Promise<void>; // ends after a refresh that started with or after this call; never rejects
  switchWorkflow(workflow: WorkflowSummary, on: boolean, versionId?: string): Promise<void>;
  openWorkflow(id: string): void;
  onOpenChange(open: boolean): void;
}

type Nodes = TriggerNode[] | null;
type Version = { versionId: string; nodes: Nodes; at: number }; // at: when it was remembered

/**
 * The versions that ran until they were switched off here. n8n itself would publish the newest draft.
 * They are in localStorage, for all tabs and after the browser is closed. Other tabs change them too, so every use reads
 * them again. What the browser does not store stays in the memory of this tab.
 */
const STORE_KEY = 'n8n-fm:hub:switched-off:v1';

const isVersion = (v: Version | null): v is Version =>
  typeof v?.versionId === 'string' && (v.nodes === null || Array.isArray(v.nodes));

function createVersions() {
  const unsaved = new Map<string, Version | null>(); // null: removed
  const read = (): Map<string, Version> => {
    const found = new Map<string, Version>();
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, Version | null>;
      for (const [id, version] of Object.entries(saved)) if (isVersion(version)) found.set(id, version);
    } catch {
      // Blocked or broken
    }
    for (const [id, version] of unsaved) {
      if (version) found.set(id, version);
      else found.delete(id);
    }
    return found;
  };
  const write = (id: string, version: Version | null) => {
    unsaved.set(id, version);
    const text = JSON.stringify(Object.fromEntries(read()));
    try {
      window.localStorage.setItem(STORE_KEY, text);
      if (window.localStorage.getItem(STORE_KEY) === text) unsaved.clear();
    } catch {
      // Blocked or full
    }
  };
  return {
    read,
    set: write,
    remove(id: string) {
      if (read().has(id)) write(id, null);
    },
  };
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
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const codeOf = (e: Event) => (e as KeyboardEvent).code || (e as KeyboardEvent).key;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function createCommandHub(deps: CommandHubDeps): {
  toggle(): void;
  close(): void;
  isOpen(): boolean;
  sharedChanged(readFrom: number): void; // readFrom: when the reading of the new workflow list began
  forget(workflowId: unknown): void; // it was published outside the hub
  destroy(): void;
} {
  let page: {
    host: HTMLElement;
    shadow: ShadowRoot;
    focusBefore: Element | null;
    lastFocus?: HTMLElement; // in the page
    area?: ReturnType<typeof watchPageArea>;
    stopTheme?: () => void;
  } | null = null;
  let status: SchedulesViewProps['status'] = 'loading';
  let error: string | null = null;
  let theme: SchedulesViewProps['theme'] = 'dark';
  let zone: string | null = null; // of n8n, as last read; this browser may not know it
  let triggers: Map<string, Nodes> | null = null; // as last read in this opening
  let jobs: SchedulesViewProps['jobs'] = [];
  let drawn = new Map<string, Version>(); // the remembered versions that the jobs were built with
  let request = 0; // the newest load; older answers are dropped
  let refreshing = 0; // own calls of refreshShared that are running
  const versions = createVersions();
  const switching = new Map<string, boolean>(); // workflow id -> a list can still be from before its switch-off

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

  const shownZone = () => (zone && usableZone(zone) ? zone : browserZone());

  const draw = contained(() => {
    if (!page) return;
    render(
      // Closing has to wait until Preact has finished the render that failed.
      <PageBoundary onError={(err) => queueMicrotask(() => page && fail(err))}>
        <SchedulesView
          jobs={jobs}
          folders={deps.shared().folders}
          timeZone={shownZone()}
          unknownZone={zone && !usableZone(zone) ? zone : undefined}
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

  /**
   * Forgets the version of every workflow that now runs another one. Seeing the same version run is no reason: a switch-off
   * can take effect after its error. A list from before the switch-off does not count, also when that was in another tab.
   */
  const dropReplaced = (readFrom: number) => {
    const kept = versions.read();
    for (const w of deps.shared().workflows) {
      const version = kept.get(w.id);
      if (!version || !w.activeVersionId || w.activeVersionId === version.versionId) continue;
      // A time that is still to come is from before the clock was set back, and says nothing
      const isListOlder = readFrom < version.at && version.at <= Date.now();
      if (!switching.get(w.id) && !isListOlder) versions.remove(w.id);
    }
  };

  const build = () => {
    if (!triggers || !zone) return;
    const { workflows, assignments } = deps.shared();
    const known = workflows.filter((w) => triggers!.has(w.id)); // one that is new to us comes with the next read
    drawn = versions.read();
    const nodes = known.map((w) => {
      const version = drawn.get(w.id);
      // For one that runs again this holds until the triggers are read again
      const isShown = version && (!w.active || (version.nodes && version.versionId === w.activeVersionId));
      return { workflowId: w.id, nodes: isShown ? version.nodes : triggers!.get(w.id)! };
    });
    jobs = buildJobs(known, nodes, assignments, shownZone());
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
        refresh || !zone
          ? deps.n8nApi.getInstanceTimezone().catch((err: unknown) => {
              if (zone) return zone;
              throw err;
            })
          : zone,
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
    const isCurrent = status === 'ready'; // otherwise the hour on screen can be from another version than the draft
    const seen = drawn.get(id); // what the user saw, which can be older than the click
    const change = async () => {
      const now = await deps.n8nApi.getPublished(id); // the list can be old
      if (now.active === on) return; // a colleague did it, and may have published something newer
      const version = versions.read().get(id);
      // Another tab, the published hook or cleared storage can change what is remembered
      if (on && (version?.versionId !== seen?.versionId || (!version && now.versionId !== workflow.versionId))) {
        throw new Error('It was changed in n8n a moment ago. Check it and switch it on again.');
      }
      if (on && !version && !isCurrent) throw new Error('Its schedule is still being read. Try again in a moment.');
      if (!on && now.activeVersionId) {
        // Before the request, so that a page reload during it loses nothing
        const nodes = now.nodes && now.nodes.filter((n) => readScheduleRules([n]).length > 0); // the page shows no others
        versions.set(id, { versionId: now.activeVersionId, nodes, at: Date.now() });
      }
      await deps.switchWorkflow({ ...workflow, checksum: now.checksum }, on, on ? version?.versionId : undefined);
      if (!on || !version) return;
      if (version.nodes) triggers?.set(id, version.nodes); // until the triggers are read again
      // Another tab may have switched it off again before this answer came
      if (versions.read().get(id)?.at === version.at) versions.remove(id);
    };
    switching.set(id, !on);
    const failure = await change().then(() => null, (err: unknown) => ({ err }));
    // An error does not say whether n8n switched it. The list does, if it is read from here on.
    const refreshed = deps.refreshShared();
    switching.set(id, false);
    await refreshed;
    switching.delete(id);
    const failed = deps.shared().error;
    if (failed && page) {
      status = 'error'; // whatever came of the switch, the list on screen is from before
      error = failed;
      draw();
    }
    if (failure) {
      // Nobody sees the message of a page that is gone
      if (page !== openedAs) {
        console.warn(`[n8n-manager-folder] Could not switch ${on ? 'on' : 'off'} ${workflow.name}:`, failure.err);
      }
      throw failure.err;
    }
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
    shadow.addEventListener('focusin', (e) => {
      opened.lastFocus = e.target as HTMLElement;
    });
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
   * Takes focus back from what the page covers, where Enter and Space would press a button that nobody sees. Shift+Tab goes
   * on to the sidebar entry and Tab to the heading. When n8n moved it by script, it returns to where it was in the page.
   * It does so once, so that a focus trap of n8n's has the last word.
   */
  const keepFocus = contained((e: FocusEvent) => {
    if (!page || movingFocus || !isFocusLost(e)) return;
    const { host, shadow, lastFocus } = page;
    const from = e.relatedTarget as Node | null;
    movingFocus = true;
    try {
      if (tabKey === 'back' && (from === host || shadow.contains(from)) && entry.focus()) return;
      const place = !tabKey && lastFocus?.isConnected ? lastFocus : shadow.querySelector('h1');
      place?.focus({ preventScroll: !tabKey });
    } finally {
      movingFocus = false;
    }
  }, close);

  const heldInHost = new Set<string>(); // keys that n8n saw go down and not yet come up
  const holdInHost = (e: KeyboardEvent) => void heldInHost.add(codeOf(e));
  let tabKey: 'forward' | 'back' | null = null; // while Tab is down
  let movingFocus = false;

  /**
   * Keeps keys and the clipboard away from n8n, whose canvas is behind the page. n8n listens on document in both phases, so this
   * stops them on window, before document. The browser's default action is not affected. Inside the page a copy of the
   * key is sent to where it was pressed: it is not composed, so it cannot leave the Shadow Root.
   */
  const shield = contained((e: Event) => {
    const path = e.composedPath();
    const { key: pressed, shiftKey: isBack } = e as KeyboardEvent;
    if (e.type === 'keydown') tabKey = pressed !== 'Tab' ? null : isBack ? 'back' : 'forward';
    if (e.type === 'keyup') {
      tabKey = null;
      if (heldInHost.delete(codeOf(e))) return; // n8n saw it go down, and waits for this
    }
    // These press the sidebar entry. In the editor n8n would open or rename the selected node as well.
    const isEntryPressed = path.includes(entry.host) && (pressed === 'Enter' || pressed === ' ');
    if (!isEntryPressed && (!page || isForHost(e))) return;
    e.stopPropagation();
    if (e.type === 'keydown' && !(e as KeyboardEvent).repeat) heldInHost.delete(codeOf(e)); // a repeat is still the press that n8n saw
    if (!page) return;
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
  document.addEventListener('keydown', holdInHost, true); // hears only what the shield and our shortcuts let through
  window.addEventListener('focusin', keepFocus); // after n8n's own listeners, which are on document

  return {
    toggle,
    close,
    isOpen: () => page !== null,
    sharedChanged: contained((readFrom) => {
      dropReplaced(readFrom);
      if (page && refreshing === 0) void load(false).catch(fail);
    }, close),
    forget: contained((workflowId) => {
      if (typeof workflowId === 'string') versions.remove(workflowId);
    }, close),
    destroy() {
      close();
      entry.destroy();
      for (const type of KEY_EVENTS) window.removeEventListener(type, shield, true);
      document.removeEventListener('keydown', holdInHost, true);
      window.removeEventListener('focusin', keepFocus);
    },
  };
}
