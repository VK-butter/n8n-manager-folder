import type { WorkflowAssignment } from '@n8n-fm/shared';
import type { WorkflowSummary } from '../domain/workflows.js';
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
  next: Date | null; // as of the moment the week was placed
  cron?: string; // to find the run after next, for entries with a next
}
export interface PlacedWeek {
  start: Date; // Monday 00:00 in the shown zone
  end: Date; // next Monday 00:00 in the shown zone
  hours: { t: number; day: number; hour: number }[]; // every real hour from start to end, with its clock weekday and hour
  saturated: Set<ScheduleRule>; // rules that run in every hour of this week
  cells: ScheduleJob[][][]; // [day][hour], each job at most once, switched off ones included
  always: ListedJob[];
  monthly: ListedJob[];
  other: ListedJob[];
  unreadable: ListedJob[];
}

const HOUR = 3_600_000;
const MINUTE = 60_000;

export function buildJobs(
  workflows: WorkflowSummary[],
  triggers: Pick<WorkflowTriggers, 'workflowId' | 'nodes'>[],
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
export function usableZone(zone: string): boolean {
  let ok = zoneOk.get(zone);
  if (ok === undefined) {
    try {
      formatter(zone);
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

// Indexes (into week.hours, ascending, distinct) of the hours in which the cron runs. Walks hour by hour.
function hoursOf(cron: string, zone: string, week: PlacedWeek): number[] {
  const job = parseCron(cron, zone);
  const found: number[] = [];
  const start = +week.start;
  let from = new Date(start - 1000);
  for (let hit = job.nextRun(from); hit && +hit < +week.end; hit = job.nextRun(from)) {
    const h = Math.floor((+hit - start) / HOUR);
    found.push(h);
    from = new Date(start + (h + 1) * HOUR - 1000);
  }
  return found;
}

export const nextRun = (cron: string, timeZone: string, after: Date): Date | null => parseCron(cron, timeZone).nextRun(after);

export function placeWeek(jobs: ScheduleJob[], now: Date, timeZone: string): PlacedWeek {
  // The last Monday 00:00 in the shown zone that is not after now.
  const monday = parseCron('0 0 * * 1', timeZone);
  let start = new Date(+now);
  for (let h = monday.nextRun(new Date(+now - 8 * 24 * HOUR)); h && +h <= +now; h = monday.nextRun(h)) start = h;
  const end = monday.nextRun(start)!;
  const hours: PlacedWeek['hours'] = [];
  // ponytail: zones that shift by 30 minutes (Lord Howe) are approximate in the week of the change
  for (let t = +start; t < +end; t += HOUR) {
    const z = zonedNow(new Date(t), timeZone);
    hours.push({ t, day: z.day, hour: z.hour });
  }
  const week: PlacedWeek = {
    start,
    end,
    hours,
    saturated: new Set(),
    cells: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => [] as ScheduleJob[])),
    always: [],
    monthly: [],
    other: [],
    unreadable: [],
  };
  const walked = new Map<string, number[]>(); // jobs with the same cron text and zone are walked once
  for (const job of jobs) {
    for (const rule of job.rules) {
      const listed = (label: string, next: Date | null = null, cron?: string): ListedJob => ({ job, label, next, cron });
      if (rule.repeat !== 'weekly' && rule.repeat !== 'monthly') {
        week[rule.repeat].push(listed(rule.label));
        continue;
      }
      if (!usableZone(job.timeZone)) {
        week.unreadable.push(listed(`Cannot use time zone: ${job.timeZone}`));
        continue;
      }
      try {
        const key = `${job.timeZone}|${rule.cron}`;
        let found = walked.get(key);
        if (!found) walked.set(key, (found = hoursOf(rule.cron, job.timeZone, week)));
        const next = rule.repeat === 'monthly' || found.length === 0 ? nextRun(rule.cron, job.timeZone, now) : null;
        if (found.length === hours.length) {
          week.saturated.add(rule);
          week.always.push(listed(rule.label));
        } else {
          for (const i of found) {
            const cell = week.cells[hours[i]!.day]![hours[i]!.hour]!;
            if (!cell.includes(job)) cell.push(job);
          }
        }
        // A weekly rule that places nothing this week goes to monthly, whatever its repeat says.
        if (rule.repeat === 'monthly' || found.length === 0) week.monthly.push(listed(rule.label, next, rule.cron));
      } catch {
        week.unreadable.push(listed(rule.label));
      }
    }
  }
  return week;
}

export function minutesInHour(job: ScheduleJob, week: PlacedWeek, day: number, hour: number): number[] {
  const minutes = new Set<number>();
  for (const rule of job.rules) {
    if ((rule.repeat !== 'weekly' && rule.repeat !== 'monthly') || week.saturated.has(rule)) continue;
    try {
      const cron = parseCron(rule.cron, job.timeZone);
      for (const slot of week.hours) {
        if (slot.day !== day || slot.hour !== hour) continue; // the repeated hour after a clock change counts too
        let from = new Date(slot.t - 1000);
        for (let hit = cron.nextRun(from); hit && +hit < slot.t + HOUR; hit = cron.nextRun(from)) {
          const m = Math.floor((+hit - slot.t) / MINUTE);
          minutes.add(m);
          from = new Date(slot.t + (m + 1) * MINUTE - 1000); // next minute, so every-second rules take at most 60 steps
        }
      }
    } catch {
      // a rule that cannot be read has no minutes
    }
  }
  return [...minutes].sort((a, b) => a - b);
}
