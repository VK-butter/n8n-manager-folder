import type { ComponentChildren } from 'preact';
import { pad, plural } from './schedule-rules.js';
import { minutesInHour, type PlacedWeek, type ScheduleJob } from './week.js';
import { DAYS, type Cell } from './WeekGrid.js';

export type FolderLook = { name: string; path: string; dot: string };

/** n8n can return the list in another order after a switch. A fixed order keeps rows and focus in place. */
export const byName = (a: ScheduleJob, b: ScheduleJob) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** Shows the state it is given, and ignores clicks while a change is being saved. */
export function Switch({ job, title, saving, onClick }: { job: ScheduleJob; title: string; saving: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      class="ch-switch"
      role="switch"
      aria-checked={job.active}
      aria-disabled={saving ? 'true' : undefined}
      aria-label={`Run ${title}`}
      onClick={saving ? undefined : onClick}
    >
      <span />
    </button>
  );
}

export function HourDetail({ cell, now, week, day, filtered, alwaysOn, folderOf, titleOf, saving, onToggle, onOpen, children }: {
  cell: Cell;
  now: Cell & { minute: number };
  week: PlacedWeek;
  day: ScheduleJob[][]; // the workflows of each hour of this day, after filtering
  filtered: boolean;
  alwaysOn: number; // how many more run around the clock
  folderOf: (job: ScheduleJob) => FolderLook;
  titleOf: (job: ScheduleJob) => string; // the name, with the folder when names repeat
  saving: ReadonlySet<string>;
  onToggle: (job: ScheduleJob) => void;
  onOpen: (id: string) => void;
  children: ComponentChildren; // messages about the switches here
}) {
  const rows = day[cell.hour]!
    .map((job) => ({ job, minutes: minutesInHour(job, week, cell.day, cell.hour) }))
    .sort((a, b) => (a.minutes[0] ?? 0) - (b.minutes[0] ?? 0) || byName(a.job, b.job));
  const on = rows.filter((r) => r.job.active);

  const perMinute = new Map<number, number>();
  for (const r of on) for (const m of r.minutes) perMinute.set(m, (perMinute.get(m) ?? 0) + 1);
  const [clashMinute, clashCount] = [...perMinute].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];

  const isNow = cell.day === now.day && cell.hour === now.hour;
  const laterOn = day.findIndex((jobs, h) => h > cell.hour && jobs.some((job) => job.active));
  const laterOff = day.findIndex((jobs, h) => h > cell.hour && jobs.length > 0);
  const rest =
    laterOn !== -1
      ? `The next run that day is in the ${pad(laterOn)}:00 hour.`
      : laterOff !== -1
        ? `Later that day there are only switched off workflows, first in the ${pad(laterOff)}:00 hour.`
        : `The rest of ${DAYS[cell.day]} has nothing else.`;
  const time = (minute: number) => `${pad(cell.hour)}:${pad(minute)}`;
  /** The label of this quarter would touch "now". It starts at its mark, and "now" has its middle there. */
  const isNearNow = (quarter: number) => isNow && now.minute > quarter - 3 && now.minute < quarter + 7;
  const left = (minute: number) => ({ left: `${(minute / 60) * 100}%` });

  return (
    <section class="ch-detail" aria-labelledby="ch-detail-title">
      <div class="ch-detail-head">
        <h2 id="ch-detail-title" aria-live="polite">
          {DAYS[cell.day]} {time(0)}{' '}
          <span>
            {on.length ? plural(on.length, 'workflow') : 'Free'}
            {rows.length > on.length && `, ${rows.length - on.length} switched off`}
            {alwaysOn > 0 && `, plus ${alwaysOn} around the clock`}
          </span>
        </h2>
        {clashCount > 1 && (
          <p>
            {clashCount} start together at {time(clashMinute)}
          </p>
        )}
      </div>
      {children}

      {rows.length === 0 ? (
        <p class="ch-empty">
          {filtered ? 'Nothing here matches your filter. ' : alwaysOn ? 'Only the around the clock workflows below run in this hour. ' : 'Nothing is scheduled in this hour. '}
          {rest}
        </p>
      ) : (
        <div class="ch-lanes">
          <div class="ch-lane ch-scale" aria-hidden="true">
            <span />
            <span class="ch-track">
              {[0, 15, 30, 45].filter((m) => !isNearNow(m)).map((m) => (
                <span key={m} style={left(m)}>:{pad(m)}</span>
              ))}
              {isNow && <b style={left(now.minute)}>now</b>}
            </span>
          </div>
          <ul>
            {rows.map(({ job, minutes }) => {
              const folder = folderOf(job);
              const crowded = minutes.length > 4; // labels would overlap
              return (
                <li key={job.id} class={`ch-lane ${job.active ? '' : 'is-off'}`}>
                  <span class="ch-name">
                    <i class={`ch-dot ${folder.dot}`} />
                    <span>
                      <strong title={job.name}>{job.name}</strong>
                      <small>{folder.name}</small>
                    </span>
                  </span>
                  <span
                    class="ch-track"
                    role={crowded ? 'img' : undefined}
                    aria-label={crowded ? `Runs at ${minutes.map(time).join(', ')}` : undefined}
                  >
                    {isNow && <span class="ch-nowline" style={left(now.minute)} />}
                    {minutes.map((m) => (
                      <span key={m} class="ch-run" style={left(m)}>
                        {crowded ? null : time(m)}
                      </span>
                    ))}
                  </span>
                  <Switch job={job} title={titleOf(job)} saving={saving.has(job.id)} onClick={() => onToggle(job)} />
                  <button type="button" class="ch-btn" aria-label={`Open ${titleOf(job)}`} onClick={() => onOpen(job.id)}>
                    Open
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
