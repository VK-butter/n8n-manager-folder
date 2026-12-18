// PROTOTYPE variant I: C's week grid as the page, B's lanes when an hour is picked, ASCII in the free hours.
// Direction from a Juice page, adjusted to the decisions agreed with the user.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AsciiGlyphCanvas } from './AsciiGlyphCanvas.js';
import { artFor } from './dashboard-art.js';
import { CheckIcon, CopyIcon, PinIcon, PlusIcon, SearchIcon, TrashIcon } from './Icons.js';
import { FOLDERS, JOBS, type Job } from './mock-data-i.js';
import type { VariantSharedProps } from './VariantA.js';
import './variant-i.css';

const NOW = { day: 2, hour: 16, minute: 23 }; // mock clock: Wednesday 16:23
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const GLYPH_GRID: [number, number] = [24 * 3, 7 * 2];
const pad = (n: number) => String(n).padStart(2, '0');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const folderClass = (folder?: string) => `vi-f${FOLDERS.indexOf(folder as (typeof FOLDERS)[number]) + 1}`;

type Theme = 'dark' | 'light';
type Tab = 'schedules' | 'endpoints' | 'dashboards';
type Cell = { day: number; hour: number };
/** folder: names joined with '|', so that a parent folder can stand for its subfolders. only: a Smart Group (J, K, L). */
export type Filter = { search: string; folder: string; only?: 'on' | 'off' };
const inFolder = (folder: string, name?: string) => !folder || folder.split('|').includes(name ?? '');

const TABS: [Tab, string][] = [
  ['schedules', 'Schedules'],
  ['endpoints', 'Forms and webhooks'],
  ['dashboards', 'Dashboards'],
];

const minutesIn = (job: Job, { day, hour }: Cell) =>
  job.days.includes(day) ? job.times.filter(([h]) => h === hour).map(([, m]) => m) : [];

/** 0 = free, 5 = as busy as the busiest hour on screen. A quiet week maps one job to one step. */
const level = (count: number, max: number) => (count === 0 ? 0 : Math.ceil((count / Math.max(5, max)) * 5));

function countByHour(jobs: Job[]) {
  const counts = DAYS.map(() => HOURS.map(() => 0));
  for (const job of jobs) {
    if (!job.active) continue;
    for (const day of job.days) for (const [hour] of job.times) counts[day][hour] += 1;
  }
  return counts;
}

/** First busy hour from now on, wrapping round the week. */
function nextBusy(counts: number[][]): Cell | null {
  for (let i = 0; i < 168; i += 1) {
    const slot = (NOW.day * 24 + NOW.hour + i) % 168;
    const cell = { day: Math.floor(slot / 24), hour: slot % 24 };
    if (counts[cell.day][cell.hour] > 0) return cell;
  }
  return null;
}

export function Switch({ on, name, onClick }: { on: boolean; name: string; onClick: () => void }) {
  return (
    <button type="button" class="vi-switch" role="switch" aria-checked={on} aria-label={`Run ${name}`} onClick={onClick}>
      <span />
    </button>
  );
}

function WeekGrid({ counts, selected, onSelect, theme, ascii }: {
  counts: number[][];
  selected: Cell;
  onSelect: (cell: Cell) => void;
  theme: Theme;
  ascii: boolean;
}) {
  const [hover, setHover] = useState<Cell | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const max = Math.max(...counts.flat());
  const pointed = hover ?? selected;

  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation(); // the prototype switcher listens for left/right on window
    const next = { day: (selected.day + step[0] + 7) % 7, hour: (selected.hour + step[1] + 24) % 24 };
    onSelect(next);
    field.current?.querySelector<HTMLElement>(`[data-cell="${next.day}-${next.hour}"]`)?.focus();
  };

  return (
    <section class="vi-week" aria-label="Runs per hour">
      <div class="vi-hours" aria-hidden="true">
        {HOURS.map((h) => (
          <span key={h} class={`${h === NOW.hour ? 'is-now' : ''} ${h === pointed.hour ? 'is-pointed' : ''}`}>
            {pad(h)}
          </span>
        ))}
      </div>
      <div class="vi-days" aria-hidden="true">
        {DAYS.map((d, i) => (
          <span key={d} class={`${i === NOW.day ? 'is-now' : ''} ${i === pointed.day ? 'is-pointed' : ''}`}>
            {d.slice(0, 3)}
          </span>
        ))}
      </div>
      <div
        ref={field}
        class="vi-field"
        role="grid"
        aria-label="Week by hour. Use the arrow keys to move."
        onKeyDown={onKeyDown}
        onMouseLeave={() => setHover(null)}
      >
        {/* 3 x 2 glyphs per hour, so the texture sits inside the cells */}
        <AsciiGlyphCanvas enabled={ascii} theme={theme} glyphs={GLYPH_GRID} strength={2.6} />
        {counts.map((row, day) => (
          <div key={day} class="vi-row" role="row">
            {row.map((count, hour) => {
              const isSelected = day === selected.day && hour === selected.hour;
              const isNow = day === NOW.day && hour === NOW.hour;
              return (
                <button
                  key={hour}
                  type="button"
                  role="gridcell"
                  data-cell={`${day}-${hour}`}
                  class={`vi-cell vi-l${level(count, max)} ${isNow ? 'is-now' : ''}`}
                  aria-selected={isSelected}
                  aria-label={`${DAYS[day]} ${pad(hour)}:00, ${count ? plural(count, 'workflow') : 'free'}${isNow ? ', now' : ''}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => onSelect({ day, hour })}
                  onMouseEnter={() => setHover({ day, hour })}
                >
                  {count || ''}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

function HourDetail({ cell, jobs, counts, filtered, alwaysOn, onToggle, onOpen }: {
  cell: Cell;
  jobs: Job[];
  counts: number[][];
  filtered: boolean;
  alwaysOn: number;
  onToggle: (id: string) => void;
  onOpen: (job: Job) => void;
}) {
  const rows = jobs
    .map((job) => ({ job, minutes: minutesIn(job, cell) }))
    .filter((r) => r.minutes.length > 0)
    .sort((a, b) => a.minutes[0] - b.minutes[0] || a.job.name.localeCompare(b.job.name));
  const on = rows.filter((r) => r.job.active);

  const perMinute = new Map<number, number>();
  for (const r of on) for (const m of r.minutes) perMinute.set(m, (perMinute.get(m) ?? 0) + 1);
  const [clashMinute, clashCount] = [...perMinute].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];

  const isNow = cell.day === NOW.day && cell.hour === NOW.hour;
  const later = counts[cell.day].findIndex((c, h) => h > cell.hour && c > 0);

  return (
    <section class="vi-detail" aria-labelledby="vi-detail-title">
      <div class="vi-detail-head">
        <h2 id="vi-detail-title" aria-live="polite">
          {DAYS[cell.day]} {pad(cell.hour)}:00
          <span>
            {on.length ? plural(on.length, 'workflow') : 'Free'}
            {rows.length > on.length && `, ${rows.length - on.length} switched off`}
            {alwaysOn > 0 && `, plus ${alwaysOn} around the clock`}
          </span>
        </h2>
        {clashCount > 1 && (
          <p>
            {clashCount} start together at {pad(cell.hour)}:{pad(clashMinute)}
          </p>
        )}
      </div>

      {rows.length === 0 ? (
        <p class="vi-empty">
          {filtered ? 'Nothing here matches your filter. ' : (alwaysOn ? 'Only the around the clock workflows below run in this hour. ' : 'Nothing is scheduled in this hour. ')}
          {later === -1 ? `The rest of ${DAYS[cell.day]} has nothing else.` : `The next run that day is in the ${pad(later)}:00 hour.`}
        </p>
      ) : (
        <div class="vi-lanes">
          <div class="vi-lane vi-scale" aria-hidden="true">
            <span />
            <span class="vi-track">
              {[0, 15, 30, 45].map((m) => (
                <span key={m} style={{ left: `${(m / 60) * 100}%` }}>:{pad(m)}</span>
              ))}
              {isNow && <b style={{ left: `${(NOW.minute / 60) * 100}%` }}>now</b>}
            </span>
          </div>
          <ul>
            {rows.map(({ job, minutes }) => (
              <li key={job.id} class={`vi-lane ${job.active ? '' : 'is-off'}`}>
                <span class="vi-name">
                  <i class={`vi-dot ${folderClass(job.folder)}`} />
                  <span>
                    <strong title={job.name}>{job.name}</strong>
                    <small>{job.folder}</small>
                  </span>
                </span>
                <span class="vi-track">
                  {isNow && <span class="vi-nowline" style={{ left: `${(NOW.minute / 60) * 100}%` }} />}
                  {minutes.map((m) => (
                    <span key={m} class="vi-run" style={{ left: `${(m / 60) * 100}%` }}>
                      {pad(cell.hour)}:{pad(m)}
                    </span>
                  ))}
                </span>
                <Switch on={job.active} name={job.name} onClick={() => onToggle(job.id)} />
                <button type="button" class="vi-btn" aria-label={`Open ${job.name}`} onClick={() => onOpen(job)}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function Schedules({ search, folder, only, theme, ascii, onNotify }: Filter & {
  theme: Theme;
  ascii: boolean;
  onNotify: (msg: string) => void;
}) {
  const [jobs, setJobs] = useState(JOBS);
  const [selected, setSelected] = useState<Cell>({ day: NOW.day, hour: NOW.hour });
  const filtered = Boolean(search || folder || only);

  const shown = useMemo(
    () => jobs.filter((j) => inFolder(folder, j.folder) && (!only || j.active === (only === 'on')) && j.name.toLowerCase().includes(search)),
    [jobs, search, folder, only]
  );
  const timed = shown.filter((j) => !j.always);
  const always = shown.filter((j) => j.always);
  const counts = countByHour(timed);
  const max = Math.max(...counts.flat());

  // Filtering to something that does not run in the open hour moves to its next run.
  useEffect(() => {
    if (!filtered || timed.some((j) => minutesIn(j, selected).length)) return;
    const next = nextBusy(counts);
    if (next) setSelected(next);
  }, [search, folder]);

  const toggle = (id: string) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, active: !j.active } : j)));
  const open = (job: Job) => onNotify(`Open workflow: ${job.name}`);

  if (shown.length === 0) return <p class="vi-empty vi-none">No schedule matches. Try another name or choose all folders.</p>;

  return (
    <>
      <div class="vi-bar">
        <button type="button" class="vi-btn" onClick={() => setSelected({ day: NOW.day, hour: NOW.hour })}>
          Go to now, Wed 16:23
        </button>
        {max > 0 && (
          <div class="vi-legend" aria-hidden="true">
            Free
            {[1, 2, 3, 4, 5].map((l) => (
              <i key={l} class={`vi-l${l}`} />
            ))}
            {Math.max(5, max)} in one hour
          </div>
        )}
      </div>
      <WeekGrid counts={counts} selected={selected} onSelect={setSelected} theme={theme} ascii={ascii} />
      <HourDetail cell={selected} jobs={timed} counts={counts} filtered={filtered} alwaysOn={always.filter((j) => j.active).length} onToggle={toggle} onOpen={open} />
      {always.length > 0 && (
        <section class="vi-always" aria-labelledby="vi-always-title">
          <h2 id="vi-always-title">
            Around the clock<span>Also run in this hour, not counted in the grid</span>
          </h2>
          <ul>
            {always.map((job) => (
              <li key={job.id} class={job.active ? '' : 'is-off'}>
                <i class={`vi-dot ${folderClass(job.folder)}`} title={job.folder} />
                <button type="button" class="vi-link" onClick={() => open(job)}>{job.name}</button>
                <small>{job.always}</small>
                <Switch on={job.active} name={job.name} onClick={() => toggle(job.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

const KIND: Record<string, string> = { form: 'Form', webhook: 'Webhook', chat: 'Chat' };

export function Endpoints({ triggers, search, folder, only, onNotify }: Pick<VariantSharedProps, 'triggers' | 'onNotify'> & Filter) {
  const [env, setEnv] = useState<'prod' | 'test'>('prod');
  const [copied, setCopied] = useState('');
  const matches = triggers.filter(
    (t) =>
      inFolder(folder, t.folderName) &&
      (!only || t.active === (only === 'on')) &&
      `${t.workflowName} ${t.formTitle ?? ''} ${t.productionUrl ?? ''}`.toLowerCase().includes(search)
  );
  const rows = matches.filter((t) => t.productionUrl);
  const internal = matches.filter((t) => !t.productionUrl && t.kind !== 'schedule');

  const copy = async (key: string, url: string, name: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? '' : c)), 1500);
    } catch {
      onNotify(`Could not copy. Select the URL for ${name} by hand.`);
    }
  };

  return (
    <div class={`vi-endpoints is-${env}`}>
      <div class="vi-bar">
        <div class="vi-seg" role="group" aria-label="Which URL to show and copy">
          {(['prod', 'test'] as const).map((e) => (
            <button key={e} type="button" aria-pressed={env === e} onClick={() => setEnv(e)}>
              {e === 'prod' ? 'Production' : 'Test'}
            </button>
          ))}
        </div>
        <p>
          {env === 'prod'
            ? 'Production URLs answer whenever the workflow is on.'
            : 'Test URLs only answer while the workflow is open and listening in the editor.'}
        </p>
      </div>
      {rows.length + internal.length === 0 && (
        <p class="vi-empty vi-none">No form or webhook matches. Try another name or choose all folders.</p>
      )}
      <ul class="vi-urls">
        {rows.map((t) => {
          const url = env === 'prod' ? t.productionUrl! : (t.testUrl ?? t.productionUrl!);
          const { host, pathname } = new URL(url);
          const key = `${t.id}-${env}`;
          return (
            <li key={t.id} class={t.active ? '' : 'is-off'}>
              <span class="vi-name">
                <i class={`vi-dot ${folderClass(t.folderName)}`} />
                <span>
                  <strong title={t.workflowName}>{t.workflowName}</strong>
                  <small>
                    {KIND[t.kind]}, {t.httpMethod}, {t.authType === 'Public' ? 'no sign-in' : t.authType}
                    {!t.active && ', switched off'}
                  </small>
                </span>
              </span>
              <span class="vi-url" title={url}>
                <span>{host}</span>
                <b>{pathname}</b>
              </span>
              <button
                type="button"
                class="vi-btn vi-copy"
                aria-label={`Copy ${env === 'prod' ? 'production' : 'test'} URL for ${t.workflowName}`}
                onClick={() => copy(key, url, t.workflowName)}
              >
                {copied === key ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                {copied === key ? 'Copied' : env === 'prod' ? 'Copy' : 'Copy test'}
              </button>
              <button type="button" class="vi-btn" aria-label={`Open ${t.workflowName}`} onClick={() => onNotify(`Open workflow: ${t.workflowName}`)}>
                Open
              </button>
            </li>
          );
        })}
      </ul>
      {internal.length > 0 && (
        <section class="vi-always" aria-labelledby="vi-internal-title">
          <h2 id="vi-internal-title">Started from inside n8n<span>These have no URL</span></h2>
          <ul>
            {internal.map((t) => (
              <li key={t.id}>
                <i class={`vi-dot ${folderClass(t.folderName)}`} title={t.folderName} />
                <button type="button" class="vi-link" onClick={() => onNotify(`Open workflow: ${t.workflowName}`)}>{t.workflowName}</button>
                <small>{t.kind === 'error' ? 'on error' : t.kind === 'subworkflow' ? 'by another workflow' : 'by an app event'}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Dashboards(props: VariantSharedProps & Filter) {
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState('');
  const shown = props.dashboards
    .filter(
      (d) =>
        inFolder(props.folder, d.folderName) &&
        `${d.title} ${d.description} ${d.url}`.toLowerCase().includes(props.search)
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  const submit = (e: Event) => {
    e.preventDefault();
    const data = new FormData(e.target as HTMLFormElement);
    const url = String(data.get('url')).trim();
    props.onAddDashboard({
      title: String(data.get('title')).trim(),
      url,
      category: 'dashboard',
      description: new URL(url).host,
    });
    setAdding(false);
  };

  return (
    <>
      <div class="vi-bar">
        <p>Pages your team opens next to n8n. Pinned ones come first.</p>
        <button type="button" class="vi-btn" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          {adding ? 'Cancel' : <><PlusIcon size={14} /> Add dashboard</>}
        </button>
      </div>
      {adding && (
        <form class="vi-add" onSubmit={submit}>
          <label>
            Name
            <input name="title" required pattern=".*\S.*" autoFocus />
          </label>
          <label>
            Address
            <input name="url" type="url" required pattern="https?://.+" title="Start with http:// or https://" placeholder="https://" />
          </label>
          <button type="submit" class="vi-btn is-solid">Save dashboard</button>
        </form>
      )}
      {shown.length === 0 && (
        <p class="vi-empty vi-none">
          {props.dashboards.length ? 'No dashboard matches. Try another name or choose all folders.' : 'No dashboards yet. Add the first one.'}
        </p>
      )}
      <ul class="vi-cards">
        {shown.map((d) => {
          const [name, rest] = d.title.split(' — ');
          const art = artFor(d.id, name);
          return (
            <li key={d.id} class="vi-card" style={{ background: art.bg, color: art.fg }} onMouseLeave={() => setConfirming('')}>
              <button type="button" class="vi-card-open" title={`${d.title}\n${d.url}`} onClick={() => props.onNotify(`Open ${d.url}`)}>
                <strong>{name}</strong>
                <small>{rest ?? d.description}</small>
                <svg viewBox="0 0 100 100" aria-hidden="true">{art.glyph}</svg>
              </button>
              <span class="vi-card-tools">
                <button type="button" aria-pressed={Boolean(d.pinned)} aria-label={`Pin ${name}`} title={d.pinned ? 'Unpin' : 'Pin'} onClick={() => props.onTogglePinDashboard(d.id)}>
                  <PinIcon size={14} filled={d.pinned} />
                </button>
                <button
                  type="button"
                  title="Delete"
                  aria-label={confirming === d.id ? `Confirm: delete ${name}` : `Delete ${name}`}
                  onBlur={() => setConfirming('')}
                  onClick={() => (confirming === d.id ? props.onDeleteDashboard(d.id) : setConfirming(d.id))}
                >
                  {confirming === d.id ? 'Delete?' : <TrashIcon size={14} />}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function VariantI(props: VariantSharedProps) {
  const [tab, setTab] = useState<Tab>(() => TABS.find(([t]) => `#${t}` === window.location.hash)?.[0] ?? 'schedules');
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const search = query.trim().toLowerCase();

  const onTabKey = (e: KeyboardEvent) => {
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    e.stopPropagation();
    const i = TABS.findIndex(([t]) => t === tab);
    const next = TABS[(i + delta + TABS.length) % TABS.length][0];
    setTab(next);
    document.getElementById(`vi-tab-${next}`)?.focus();
  };

  return (
    <div class="vi-root">
      <header class="vi-top">
        <h1>Command Hub</h1>
        <div class="vi-tabs" role="tablist" aria-label="Command Hub" onKeyDown={onTabKey}>
          {TABS.map(([t, label]) => (
            <button
              key={t}
              id={`vi-tab-${t}`}
              type="button"
              role="tab"
              aria-selected={tab === t}
              aria-controls="vi-panel"
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
            >
              {label}
            </button>
          ))}
        </div>
        <div class="vi-filters">
          <select aria-label="Folder" value={folder} onChange={(e) => setFolder((e.target as HTMLSelectElement).value)}>
            <option value="">All folders</option>
            {FOLDERS.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
          <label class="vi-search">
            <SearchIcon size={15} />
            <input type="search" placeholder="Search" aria-label="Search this tab" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
          </label>
        </div>
      </header>
      <div id="vi-panel" class="vi-panel" role="tabpanel" aria-labelledby={`vi-tab-${tab}`}>
        {/* Schedules stays mounted so switches and the open hour survive a tab change. */}
        <div hidden={tab !== 'schedules'}>
          <Schedules search={search} folder={folder} theme={props.theme} ascii={props.asciiEnabled} onNotify={props.onNotify} />
        </div>
        {tab === 'endpoints' && <Endpoints triggers={props.triggers} search={search} folder={folder} onNotify={props.onNotify} />}
        {tab === 'dashboards' && <Dashboards {...props} search={search} folder={folder} />}
      </div>
    </div>
  );
}
