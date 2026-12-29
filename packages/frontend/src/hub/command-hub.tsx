// The Schedule tab of the Command Hub: what runs when. The window draws it; this module holds its data and its switches.
import { useEffect, useState } from 'preact/hooks';
import type { CommandHubSnapshot } from '../domain/command-hub-controller.js';
import { buildFolderPathLabel } from '../domain/folder-paths.js';
import { findScopeSmartGroup, folderScopeFilter, resolveFolderScope } from '../domain/folder-scope.js';
import type { WorkflowSummary } from '../domain/workflows.js';
import type { N8nRestClient, TriggerNode, WorkflowTriggers } from '../host/n8n-client.js';
import type { TriggerRead } from './trigger-read.js';
import { readScheduleRules } from './schedule-rules.js';
import { SchedulesView, type ScheduleScope, type SchedulesViewProps } from './SchedulesView.js';
import { buildJobs, usableZone, type ScheduleJob } from './week.js';

export interface ScheduleTabDeps {
  n8nApi: Pick<N8nRestClient, 'getInstanceTimezone' | 'getPublished'>;
  readTriggers: TriggerRead; // shared with the other tabs
  shared(): Pick<CommandHubSnapshot, 'workflows' | 'folders' | 'assignments' | 'smartGroups' | 'activeView' | 'loading' | 'error'>;
  clearScope(): void; // back at all workflows, in the Folder Panel too
  refreshShared(): Promise<void>; // ends after a refresh that started with or after this call; never rejects
  whenRefreshed(): Promise<void>; // ends when no refresh is running, and starts none
  switchWorkflow(workflow: WorkflowSummary, on: boolean, versionId?: string): Promise<void>;
  openWorkflow(id: string): void;
  focusHome(): void; // the picked tab, where focus goes when the button that had it goes away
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

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export type ScheduleTab = ReturnType<typeof createScheduleTab>;

export function createScheduleTab(deps: ScheduleTabDeps) {
  let shown = false; // brought to the front in this opening of the window
  let status: SchedulesViewProps['status'] = 'loading';
  let error: string | null = null;
  let theme: SchedulesViewProps['theme'] = 'dark';
  let zone: string | null = null; // of n8n, as last read; this browser may not know it
  let triggers: Map<string, Pick<WorkflowTriggers, 'versionId' | 'nodes'>> | null = null; // as last read in this opening, with our switches
  let jobs: SchedulesViewProps['jobs'] = [];
  let drawn = new Map<string, Version>(); // the remembered versions that the jobs were built with
  let request = 0; // the newest load; older answers are dropped
  let refreshing = 0; // own calls of refreshShared that are running
  const versions = createVersions();
  const switching = new Map<string, boolean>(); // workflow id -> a list can still be from before its switch-off
  const listeners = new Set<() => void>();
  const draw = () => listeners.forEach((fn) => fn());

  const shownZone = () => (zone && usableZone(zone) ? zone : browserZone());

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
      return { workflowId: w.id, nodes: isShown ? version.nodes : triggers!.get(w.id)!.nodes };
    });
    jobs = buildJobs(known, nodes, assignments, shownZone());
  };

  /** wait: after the refresh that is running, if any. refresh: after a refresh of its own. */
  const load = async (how: 'wait' | 'refresh' | 'now') => {
    const mine = (request += 1);
    const isOld = () => !shown || mine !== request;
    status = 'loading';
    error = null;
    try {
      if (how !== 'now') {
        draw();
        refreshing += 1;
        await (how === 'refresh' ? deps.refreshShared() : deps.whenRefreshed()).finally(() => (refreshing -= 1));
        if (isOld()) return;
      }
      const shared = deps.shared();
      if (shared.error) throw new Error(shared.error);
      build(); // the new list with the triggers we have, so that a switch shows at once
      draw();
      const [read, readZone] = await Promise.all([
        deps.readTriggers(shared.workflows),
        how !== 'now' || !zone // once per opening, and on Try again
          ? deps.n8nApi.getInstanceTimezone().catch((err: unknown) => {
              if (zone) return zone;
              throw err;
            })
          : zone,
      ]);
      if (isOld()) return;
      triggers = new Map(read.map((t) => [t.workflowId, t]));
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
  const warnOf = (err: unknown) => console.warn('[n8n-manager-folder] Schedule stopped after an error:', err);
  const reload = () => {
    deps.focusHome(); // the button goes away, and focus must not fall to the n8n page behind
    void load('refresh').catch(warnOf);
  };
  const openWorkflow = (id: string) => deps.openWorkflow(id);

  /** Rejects with a message for the user. */
  const switchJob = async (id: string) => {
    const job = jobs.find((j) => j.id === id);
    const workflow = deps.shared().workflows.find((w) => w.id === id);
    if (!job || !workflow) throw new Error('It is no longer in n8n.');
    const on = !job.active; // the opposite of what the user saw
    if (switching.has(id)) throw new Error('It is still being switched. Try again in a moment.');
    const openedAs = opening;
    // What the user saw, which can be older than the click
    const seen = drawn.get(id);
    const seenVersionId = triggers?.get(id)?.versionId; // whose hour it was when nothing is remembered
    if (on && !seen && status === 'error') {
      throw new Error(`The schedules could not be read, so its hour may be old. Choose Try again first. (${error})`);
    }
    let sent = false;
    const change = async () => {
      const now = await deps.n8nApi.getPublished(id); // the list can be old
      if (now.active === on) return; // a colleague did it, and may have published something newer
      const version = versions.read().get(id);
      // Another tab, the published hook or cleared storage can change what is remembered
      if (on && (version?.versionId !== seen?.versionId || (!version && now.versionId !== seenVersionId))) {
        throw new Error('It was changed in n8n a moment ago. Check it and switch it on again.');
      }
      if (!on && now.activeVersionId) {
        // Before the request, so that a page reload during it loses nothing
        const nodes = now.nodes && now.nodes.filter((n) => readScheduleRules([n]).length > 0); // the page shows no others
        versions.set(id, { versionId: now.activeVersionId, nodes, at: Date.now() });
      }
      sent = true;
      await deps.switchWorkflow({ ...workflow, versionId: now.versionId, checksum: now.checksum }, on, on ? version?.versionId : undefined);
      if (!on || !version) return;
      if (version.nodes) triggers?.set(id, version); // until the triggers are read again
      // Another tab may have switched it off again before this answer came
      if (versions.read().get(id)?.at === version.at) versions.remove(id);
    };
    switching.set(id, !on);
    const failure = await change().then(() => null, (err: unknown) => ({ err }));
    // An error does not say whether n8n switched it. The list does, if it is read from here on.
    // When nothing was sent, a read that is running will do.
    const isReading = status === 'loading' || deps.shared().loading;
    const refreshed = failure && !sent && isReading ? deps.whenRefreshed() : deps.refreshShared();
    switching.set(id, false);
    await refreshed;
    switching.delete(id);
    const failed = deps.shared().error;
    if (failed && shown) {
      status = 'error'; // whatever came of the switch, the list on screen is from before
      error = failed;
      draw();
    }
    if (failure) {
      // Nobody sees the message of a page that is gone
      if (opening !== openedAs) {
        console.warn(`[n8n-manager-folder] Could not switch ${on ? 'on' : 'off'} ${workflow.name}:`, failure.err);
      }
      throw failure.err;
    }
  };

  let opening = 0; // changes when Schedule is shown and when the window closes

  /** The jobs with the folder that each workflow is in now: a move needs no new read of the triggers. */
  let placed: { from: ScheduleJob[]; with: unknown; jobs: ScheduleJob[] } = { from: [], with: null, jobs: [] };
  const placedJobs = () => {
    const { assignments } = deps.shared();
    if (placed.from !== jobs || placed.with !== assignments) {
      const folderOf = new Map(assignments.map((a) => [a.workflowId, a.folderId]));
      const moved = (job: ScheduleJob) => (folderOf.get(job.id) ?? null) !== job.folderId;
      const fresh = jobs.some(moved) ? jobs.map((job) => (moved(job) ? { ...job, folderId: folderOf.get(job.id) ?? null } : job)) : jobs;
      placed = { from: jobs, with: assignments, jobs: fresh };
    }
    return placed.jobs;
  };

  let scoped: { with: unknown[]; scope: ScheduleScope } = { with: [], scope: null! };
  const scope = (): ScheduleScope => {
    const shared = deps.shared();
    const parts = [shared.activeView, shared.workflows, shared.folders, shared.assignments, shared.smartGroups];
    if (parts.some((part, i) => part !== scoped.with[i])) {
      const view = resolveFolderScope(shared.activeView, shared);
      const inScope = folderScopeFilter(view, shared);
      const ids = new Set(shared.workflows.filter(inScope).map((w) => w.id));
      const group = view.kind === 'smart-group' ? findScopeSmartGroup(view.groupId, shared.smartGroups)! : null;
      const name =
        view.kind === 'all'
          ? null
          : view.kind === 'unassigned'
            ? 'Unassigned'
            : view.kind === 'folder'
              ? buildFolderPathLabel(view.folderId, shared.folders)
              : group!.name;
      scoped = {
        with: parts,
        scope: {
          name,
          key: JSON.stringify(view),
          has: (id) => ids.has(id),
          hidesArchived: group?.rule.status === 'archived' || shared.workflows.some((w) => w.isArchived && ids.has(w.id)),
          clear: deps.clearScope, // the window gives focus to the picked tab when the button goes
        },
      };
    }
    return scoped.scope;
  };

  return {
    /** Schedule comes to the front. The first time in an opening, it reads the triggers after the refresh of the opening. */
    show() {
      if (shown) return;
      shown = true;
      opening += 1;
      void load('wait').catch(warnOf);
    },
    /** The window closed: the next opening starts as the first. */
    close() {
      if (!shown) return;
      shown = false;
      opening += 1; // a switch that fails from here on has no page to show its message
      request += 1;
      triggers = null;
      jobs = [];
      status = 'loading';
      error = null;
      draw();
    },
    reload,
    setTheme(next: SchedulesViewProps['theme']) {
      if (next === theme) return;
      theme = next;
      draw();
    },
    sharedChanged(readFrom: number) {
      dropReplaced(readFrom);
      if (shown && refreshing === 0) void load('now').catch(warnOf);
    },
    /** It was published outside the hub. */
    forget(workflowId: unknown) {
      if (typeof workflowId === 'string') versions.remove(workflowId);
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    props: (): Omit<SchedulesViewProps, 'now'> => ({
      jobs: placedJobs(),
      scope: scope(),
      folders: deps.shared().folders,
      timeZone: shownZone(),
      unknownZone: zone && !usableZone(zone) ? zone : undefined,
      theme,
      status,
      error,
      onToggle: switchJob,
      onOpen: openWorkflow,
      onRetry: reload,
    }),
  };
}

/** The Schedule tab as the window draws it. It stays drawn while another tab is in front, so that it keeps its state. */
export function ScheduleTabView({ schedule }: { schedule: ScheduleTab }) {
  const [, redraw] = useState(0);
  useEffect(() => schedule.subscribe(() => redraw((n) => n + 1)), [schedule]);
  useEffect(() => schedule.show(), [schedule]);
  return <SchedulesView {...schedule.props()} />;
}
