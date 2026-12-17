import type { VNode } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ManagedFolder } from '@n8n-fm/shared';
import { Search, X } from '../ui/Icons.js';
import { buildFolderPathLabel } from '../domain/folder-paths.js';
import { byName, HourDetail, Switch, type FolderLook } from './HourDetail.js';
import { pad } from './schedule-rules.js';
import { nextRun, placeWeek, zonedNow, type ListedJob, type ScheduleJob } from './week.js';
import { DAYS, hasModifier, WeekGrid, type Cell } from './WeekGrid.js';

export interface SchedulesViewProps {
  jobs: ScheduleJob[];
  folders: ManagedFolder[];
  timeZone: string; // the shown one
  unknownZone?: string; // the zone of n8n, when the browser cannot use it and shows its own
  theme: 'dark' | 'light';
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  onToggle(id: string): Promise<void>; // rejects with a readable message
  onOpen(id: string): void;
  onRetry(): void;
  onClose(): void;
  now?: () => Date; // for tests
}

type Tab = 'always' | 'monthly' | 'unreadable';
type Failure = { id: string; place: 'hour' | 'tabs'; text: string };

const MINUTE = 60_000;
const NO_FOLDER: FolderLook = { name: 'Unassigned', path: 'Unassigned', dot: '' };
const ALL = '';
const UNASSIGNED = 'unassigned';
const folderValue = (id: string) => `folder:${id}`; // the prefix keeps ids apart from the two values above

/** First hour from now on that passes the test, wrapping round the week. */
function nextHour(now: Cell, test: (cell: Cell) => boolean): Cell | null {
  for (let i = 0; i < 168; i += 1) {
    const slot = (now.day * 24 + now.hour + i) % 168;
    const cell = { day: Math.floor(slot / 24), hour: slot % 24 };
    if (test(cell)) return cell;
  }
  return null;
}

/** "Next run Fri 1 Jan, 07:00", with the year once the day and month alone could be misread. */
function nextRunText(active: boolean, next: Date | null, now: Date, timeZone: string): string {
  if (!next) return 'No upcoming run';
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = (d: Date) => Object.fromEntries(format.formatToParts(d).map((p) => [p.type, p.value]));
  const p = parts(next);
  const limit = new Date(now);
  limit.setUTCMonth(limit.getUTCMonth() + 11);
  const year = p.year !== parts(now).year && next > limit ? ` ${p.year}` : '';
  return `${active ? 'Next run' : 'Next run when switched on:'} ${p.weekday} ${p.day} ${p.month}${year}, ${p.hour}:${p.minute}`;
}

function Schedules({ jobs, folders, timeZone, theme, onToggle, onOpen, now, search, folder, keep }: {
  now: () => Date;
  search: string;
  folder: string;
  keep: (job: ScheduleJob) => boolean; // it matches the search and the folder
} & Pick<SchedulesViewProps, 'jobs' | 'folders' | 'timeZone' | 'theme' | 'onToggle' | 'onOpen'>) {
  const [clock, setClock] = useState(now);
  const [picked, setPicked] = useState<Cell | null>(null); // by the user; null follows the current hour
  const [jumped, setJumped] = useState<Cell | null>(null); // by a filter; goes away with it
  const [tab, setTab] = useState<Tab>('always');
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [failures, setFailures] = useState<Failure[]>([]);
  const filtered = Boolean(search || folder);

  useEffect(() => {
    const timer = setInterval(() => setClock(now()), MINUTE);
    return () => clearInterval(timer);
  }, []);

  const here = zonedNow(clock, timeZone);
  const hourStart = Math.floor(+clock / MINUTE) - here.minute; // changes when the hour of the shown zone does
  const week = useMemo(() => placeWeek(jobs, clock, timeZone), [jobs, timeZone, hourStart]);

  const folderOf = useMemo(() => {
    const looks = new Map<string | null, FolderLook>(folders.map((f, i) => [f.id, { name: f.name, path: buildFolderPathLabel(f.id, folders), dot: `ch-f${(i % 6) + 1}` }]));
    return (job: ScheduleJob) => looks.get(job.folderId) ?? NO_FOLDER;
  }, [folders]);

  const titleOf = useMemo(() => {
    const uses = new Map<string, number>();
    for (const job of jobs) uses.set(job.name, (uses.get(job.name) ?? 0) + 1);
    return (job: ScheduleJob) => (uses.get(job.name)! > 1 ? `${job.name} (${folderOf(job).path})` : job.name);
  }, [jobs, folderOf]);

  const shown = useMemo(() => {
    const list = (entries: ListedJob[]) => entries.filter((e) => keep(e.job)).sort((a, b) => byName(a.job, b.job));
    const cells = week.cells.map((day) => day.map((hour) => hour.filter(keep)));
    return {
      cells,
      counts: cells.map((day) => day.map((hour) => hour.filter((job) => job.active).length)),
      always: list(week.always),
      monthly: list(week.monthly),
      other: list(week.other),
      unreadable: list(week.unreadable),
    };
  }, [week, keep]);
  const { cells, counts } = shown;

  const own = picked ?? here;
  const selected = jumped ?? own;
  const pick = (cell: Cell | null) => {
    setPicked(cell);
    setJumped(null);
  };
  const max = Math.max(...counts.flat());

  // Filtering to something that does not run in the user's hour shows its next run, or else its next switched off hour.
  useEffect(() => {
    const listed = (c: Cell) => cells[c.day]![c.hour]!.length > 0;
    if (!filtered || listed(own)) setJumped(null);
    else setJumped(nextHour(here, (c) => counts[c.day]![c.hour]! > 0) ?? nextHour(here, listed));
  }, [search, folder, timeZone]);

  if (tab === 'unreadable' && shown.unreadable.length === 0) setTab('always');

  if (jobs.length === 0) {
    return <p class="ch-empty ch-none">No schedules yet. Add a Schedule Trigger to a workflow and it shows here.</p>;
  }
  if (!jobs.some(keep)) return null; // the status line says so

  const toggle = async (job: ScheduleJob, place: Failure['place']) => {
    setFailures([]);
    setSaving((ids) => new Set(ids).add(job.id));
    try {
      await onToggle(job.id);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      setFailures((all) => [...all, { id: job.id, place, text: `Could not switch ${job.active ? 'off' : 'on'} ${titleOf(job)}. ${reason}` }]);
    }
    setSaving((ids) => new Set([...ids].filter((id) => id !== job.id)));
  };
  const failuresIn = (place: Failure['place']) => {
    const failed = failures.filter((f) => f.place === place);
    return failed.length > 0 && (
      <div class="ch-alert" role="alert">
        {failed.map((f) => (
          <p key={f.id}>{f.text}</p>
        ))}
      </div>
    );
  };

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'always', label: 'Around the clock', count: shown.always.length },
    { id: 'monthly', label: 'Monthly', count: shown.monthly.length + shown.other.length },
  ];
  if (shown.unreadable.length > 0) tabs.push({ id: 'unreadable', label: 'Needs a look', count: shown.unreadable.length });

  const onTabKey = (e: KeyboardEvent) => {
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!delta || hasModifier(e)) return;
    e.preventDefault();
    const next = (tabs.findIndex((t) => t.id === tab) + delta + tabs.length) % tabs.length;
    setTab(tabs[next]!.id);
    (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  const list = (entries: ListedJob[], withNext = false) => (
    <ul class="ch-list">
      {entries.map(({ job, label, next, cron }, i) => (
        // One workflow can have several entries. They are next to each other, so count from its first.
        <li key={`${job.id} ${i - entries.findIndex((e) => e.job === job)}`} class={job.active ? '' : 'is-off'}>
          <i class={`ch-dot ${folderOf(job).dot}`} role="img" aria-label={`Folder: ${folderOf(job).path}`} title={folderOf(job).path} />
          <button type="button" class="ch-link" aria-label={titleOf(job)} title={job.name} onClick={() => onOpen(job.id)}>{job.name}</button>
          <small>
            {label}
            {job.timeZone !== timeZone && !label.endsWith(job.timeZone) && ` (${job.timeZone})`}
            {withNext && <span>{nextRunText(job.active, next && cron && next <= clock ? nextRun(cron, job.timeZone, clock) : next, clock, timeZone)}</span>}
          </small>
          <Switch job={job} title={titleOf(job)} saving={saving.has(job.id)} onClick={() => toggle(job, 'tabs')} />
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <div class="ch-bar">
        <button type="button" class="ch-btn" onClick={() => pick(null)}>
          Go to now, {DAYS[here.day]!.slice(0, 3)} {pad(here.hour)}:{pad(here.minute)}
        </button>
        {max > 0 && (
          <div class="ch-legend" aria-hidden="true">
            Free
            {[1, 2, 3, 4, 5].map((l) => (
              <i key={l} class={`ch-l${l}`} />
            ))}
            {Math.max(5, max)} in one hour
          </div>
        )}
      </div>
      <WeekGrid counts={counts} max={max} now={here} selected={selected} onSelect={pick} theme={theme} />
      <HourDetail
        cell={selected}
        now={here}
        week={week}
        day={cells[selected.day]!}
        filtered={filtered}
        alwaysOn={new Set(shown.always.map((e) => e.job).filter((job) => job.active && !cells[selected.day]![selected.hour]!.includes(job))).size}
        folderOf={folderOf}
        titleOf={titleOf}
        saving={saving}
        onToggle={(job) => toggle(job, 'hour')}
        onOpen={onOpen}
      >
        {failuresIn('hour')}
      </HourDetail>
      <section class="ch-more">
        <div class="ch-tabs" role="tablist" aria-label="More schedules" onKeyDown={onTabKey}>
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`ch-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="ch-tab-panel"
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
            >
              {t.label} <small>{t.count}</small>
            </button>
          ))}
        </div>
        <div id="ch-tab-panel" role="tabpanel" aria-labelledby={`ch-tab-${tab}`}>
          {failuresIn('tabs')}
          {tab === 'always' &&
            (shown.always.length > 0 ? (
              <>
                <p class="ch-note">When switched on, these run in every hour. Not counted in the grid.</p>
                {list(shown.always)}
              </>
            ) : (
              <p class="ch-empty">No workflow runs around the clock.</p>
            ))}
          {tab === 'monthly' && (
            <>
              {shown.monthly.length > 0 ? list(shown.monthly, true) : <p class="ch-empty">No monthly schedules.</p>}
              {shown.other.length > 0 && (
                <>
                  <h3>Other repeats</h3>
                  {list(shown.other)}
                </>
              )}
            </>
          )}
          {tab === 'unreadable' && list(shown.unreadable)}
        </div>
      </section>
    </>
  );
}

const systemNow = () => new Date();

export function SchedulesView(props: SchedulesViewProps): VNode {
  const { folders, status, now = systemNow } = props;
  const [query, setQuery] = useState('');
  const [pickedFolder, setPickedFolder] = useState(ALL);
  const title = useRef<HTMLHeadingElement>(null);
  const loaded = useRef(false);
  if (status === 'ready') loaded.current = true; // from now on, loading and errors keep the page

  const options = folders.map((f) => ({ value: folderValue(f.id), label: buildFolderPathLabel(f.id, folders) }));
  // A folder that was deleted while picked no longer filters.
  const folder = pickedFolder === UNASSIGNED || options.some((o) => o.value === pickedFolder) ? pickedFolder : ALL;

  const search = query.trim().toLowerCase();
  const keep = useMemo(() => {
    const ids = new Set(folders.map((f) => f.id));
    const valueOf = (id: string | null) => (id !== null && ids.has(id) ? folderValue(id) : UNASSIGNED);
    return (job: ScheduleJob) => (folder === ALL || folder === valueOf(job.folderId)) && job.name.toLowerCase().includes(search);
  }, [folders, folder, search]);
  let message = '';
  if (!loaded.current && status === 'loading') message = 'Loading schedules...';
  if (loaded.current && props.jobs.length > 0 && !props.jobs.some(keep)) {
    message = 'No schedule matches. Try another name or choose all folders.';
  }

  const retry = () => {
    title.current?.focus(); // the button goes away, and focus must not fall to the n8n page behind
    props.onRetry();
  };

  return (
    <div class="ch-root" data-theme={props.theme}>
      <header class="ch-top">
        <h1 ref={title} tabIndex={-1}>
          Command Hub{' '}
          <span>
            Schedules
            {loaded.current && `, times in ${props.timeZone}`}
            {loaded.current && props.unknownZone && `. This browser does not know ${props.unknownZone}.`}
          </span>
        </h1>
        <div class="ch-filters">
          <select aria-label="Folder" value={folder} onChange={(e) => setPickedFolder(e.currentTarget.value)}>
            <option value={ALL}>All folders</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
            <option value={UNASSIGNED}>Unassigned</option>
          </select>
          <label class="ch-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" placeholder="Search" aria-label="Search workflows" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
          </label>
        </div>
        <button type="button" class="ch-btn ch-close" aria-label="Close Command Hub" title="Close" onClick={props.onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div class="ch-panel">
        {status === 'error' && (
          <div class="ch-alert" role="alert">
            <p>{props.error ?? 'The schedules could not be loaded.'}</p>
            <button type="button" class="ch-btn" onClick={retry}>Try again</button>
          </div>
        )}
        {/* Always there: a screen reader says only what changes in an element that it knows */}
        <p class={message && 'ch-empty ch-none'} role="status">{message}</p>
        {loaded.current && (
          <Schedules
            jobs={props.jobs}
            folders={folders}
            timeZone={props.timeZone}
            theme={props.theme}
            onToggle={props.onToggle}
            onOpen={props.onOpen}
            now={now}
            search={search}
            folder={folder}
            keep={keep}
          />
        )}
      </div>
    </div>
  );
}
