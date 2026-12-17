import type { WorkflowAssignment, WorkflowSummary } from '@n8n-fm/shared';
import type { WorkflowTriggers } from '../host/n8n-client.js';
import { parseCron, readScheduleRules, type ScheduleRule } from './schedule-rules.js';

export interface ScheduleJob {
  id: string;
  name: string;
  active: boolean;
  folderId: string | null;
  timeZone: string;
  rules: ScheduleRule[];
}
export interface ListedJob {
  job: ScheduleJob;
  label: string;
  next: Date | null;
}
export interface PlacedWeek {
  start: Date; // Monday 00:00 in the shown zone
  timeZone: string; // the shown zone
  cells: ScheduleJob[][][]; // [day][hour], each job at most once, switched off ones included
  always: ListedJob[];
  monthly: ListedJob[];
  other: ListedJob[];
  unreadable: ListedJob[];
}

const HOUR = 3_600_000;
const MINUTE = 60_000;
const WEEK_HOURS = 168;

export function buildJobs(
  workflows: WorkflowSummary[],
  triggers: WorkflowTriggers[],
  assignments: WorkflowAssignment[],
  instanceZone: string,
): ScheduleJob[] {
  const nodesOf = new Map(triggers.map((t) => [t.workflowId, t.nodes]));
  const folderOf = new Map(assignments.map((a) => [a.workflowId, a.folderId]));
  const jobs: ScheduleJob[] = [];
  for (const w of workflows) {
    if (w.isArchived) continue;
    const nodes = nodesOf.get(w.id) ?? null;
    const rules: ScheduleRule[] = nodes
      ? readScheduleRules(nodes)
      : [{ repeat: 'unreadable', label: 'The published version could not be loaded' }];
    if (rules.length === 0) continue;
    jobs.push({
      id: w.id,
      name: w.name,
      active: w.active,
      folderId: folderOf.get(w.id) ?? null,
      timeZone: w.timezone || instanceZone,
      rules,
    });
  }
  return jobs;
}

const zoneOk = new Map<string, boolean>();
function usableZone(zone: string): boolean {
  let ok = zoneOk.get(zone);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      ok = true;
    } catch {
      ok = false;
    }
    zoneOk.set(zone, ok);
  }
  return ok;
}

const formats = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    formats.set(zone, f);
  }
  return f;
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function zonedNow(now: Date, timeZone: string): { day: number; hour: number; minute: number } {
  const p = Object.fromEntries(formatter(timeZone).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: DAY_NAMES.indexOf(p.weekday!), hour: Number(p.hour) % 24, minute: Number(p.minute) };
}

// Rules that hit every hour of the week: they sit in "always", never in cells.
const everyHour = new WeakSet<ScheduleRule>();

// Hours (counted from week start, ascending, distinct) in which the cron runs. Walks hour by hour.
function hoursOf(cron: string, zone: string, start: Date): number[] {
  const job = parseCron(cron, zone);
  const hours: number[] = [];
  const end = +start + WEEK_HOURS * HOUR;
  let from = new Date(+start - 1000);
  for (let hit = job.nextRun(from); hit && +hit < end; hit = job.nextRun(from)) {
    const h = Math.floor((+hit - +start) / HOUR);
    hours.push(h);
    from = new Date(+start + (h + 1) * HOUR - 1000);
  }
  return hours;
}

export function placeWeek(jobs: ScheduleJob[], now: Date, timeZone: string): PlacedWeek {
  const start = parseCron('0 0 * * 1', timeZone).nextRun(new Date(+now - 7 * 24 * HOUR))!;
  const week: PlacedWeek = {
    start,
    timeZone,
    cells: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => [] as ScheduleJob[])),
    always: [],
    monthly: [],
    other: [],
    unreadable: [],
  };
  for (const job of jobs) {
    for (const rule of job.rules) {
      const listed = (label: string, next: Date | null = null): ListedJob => ({ job, label, next });
      if (rule.repeat !== 'weekly' && rule.repeat !== 'monthly') {
        week[rule.repeat].push(listed(rule.label));
        continue;
      }
      if (!usableZone(job.timeZone)) {
        week.unreadable.push(listed(`Cannot use time zone: ${job.timeZone}`));
        continue;
      }
      try {
        const hours = hoursOf(rule.cron, job.timeZone, start);
        if (hours.length === WEEK_HOURS) {
          everyHour.add(rule);
          week.always.push(listed(rule.label));
          continue;
        }
        for (const h of hours) {
          const cell = week.cells[Math.floor(h / 24)]![h % 24]!;
          // ponytail: cells are start + n hours, off by one hour after a clock change in that week
          if (!cell.includes(job)) cell.push(job);
        }
        // A rule that places nothing this week goes to monthly, whatever its repeat says.
        if (rule.repeat === 'monthly' || hours.length === 0) {
          week.monthly.push(listed(rule.label, parseCron(rule.cron, job.timeZone).nextRun(now)));
        }
      } catch {
        week.unreadable.push(listed(rule.label));
      }
    }
  }
  return week;
}

export function minutesInHour(job: ScheduleJob, week: PlacedWeek, day: number, hour: number): number[] {
  const from0 = +week.start + (day * 24 + hour) * HOUR;
  const minutes = new Set<number>();
  for (const rule of job.rules) {
    if ((rule.repeat !== 'weekly' && rule.repeat !== 'monthly') || everyHour.has(rule)) continue;
    try {
      const cron = parseCron(rule.cron, job.timeZone);
      let from = new Date(from0 - 1000);
      for (let hit = cron.nextRun(from); hit && +hit < from0 + HOUR; hit = cron.nextRun(from)) {
        const m = Math.floor((+hit - from0) / MINUTE);
        minutes.add(m);
        from = new Date(from0 + (m + 1) * MINUTE - 1000); // next minute, so every-second rules take at most 60 steps
      }
    } catch {
      // a rule that cannot be read has no minutes
    }
  }
  return [...minutes].sort((a, b) => a - b);
}
