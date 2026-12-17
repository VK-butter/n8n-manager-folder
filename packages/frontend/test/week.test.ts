import { describe, expect, it } from 'vitest';
import type { WorkflowAssignment } from '@n8n-fm/shared';
import type { WorkflowSummary } from '../src/domain/workflows.js';
import type { WorkflowTriggers } from '../src/host/n8n-client.js';
import { readScheduleRules, type ScheduleRule } from '../src/hub/schedule-rules.js';
import { buildJobs, minutesInHour, placeWeek, zonedNow, type ScheduleJob } from '../src/hub/week.js';

const NOW = new Date('2026-12-17T05:00:00Z');
const BKK = 'Asia/Bangkok';
const w = (cron: string): ScheduleRule => ({ repeat: 'weekly', label: `w ${cron}`, cron });
const m = (cron: string): ScheduleRule => ({ repeat: 'monthly', label: `m ${cron}`, cron });
const job = (rules: ScheduleRule[], timeZone = BKK, id = 'j1'): ScheduleJob => ({
  id,
  name: id,
  active: true,
  folderId: null,
  timeZone,
  rules,
});
const filled = (week: ReturnType<typeof placeWeek>) =>
  week.cells.flatMap((d, di) => d.flatMap((c, hi) => (c.length ? [[di, hi] as const] : [])));
const count = (week: ReturnType<typeof placeWeek>) => filled(week).length;

describe('placeWeek: week start', () => {
  it('is Monday 00:00 in the shown zone', () => {
    expect(placeWeek([], NOW, BKK).start.toISOString()).toBe('2026-12-13T17:00:00.000Z');
  });
  it('is the same instant when now is exactly that instant', () => {
    expect(placeWeek([], new Date('2026-12-13T17:00:00Z'), BKK).start.toISOString()).toBe('2026-12-13T17:00:00.000Z');
  });
});

describe('placeWeek: rules', () => {
  it('daily at 9 in Bangkok: hour 9 on all 7 days', () => {
    const wk = placeWeek([job([w('0 0 9 * * *')])], NOW, BKK);
    expect(filled(wk)).toEqual([0, 1, 2, 3, 4, 5, 6].map((d) => [d, 9]));
  });
  it('weekdays 06:00 UTC: hour 13, days 0 to 4', () => {
    const wk = placeWeek([job([w('0 6 * * 1-5')], 'UTC')], NOW, BKK);
    expect(filled(wk)).toEqual([0, 1, 2, 3, 4].map((d) => [d, 13]));
  });
  it('Sunday 22:00 UTC lands on Monday 05:00 Bangkok', () => {
    expect(filled(placeWeek([job([w('0 22 * * 0')], 'UTC')], NOW, BKK))).toEqual([[0, 5]]);
  });
  it('09:30 in Kolkata is 11:00 Bangkok every day, minute 0', () => {
    const j = job([w('30 9 * * *')], 'Asia/Kolkata');
    const wk = placeWeek([j], NOW, BKK);
    expect(filled(wk)).toEqual([0, 1, 2, 3, 4, 5, 6].map((d) => [d, 11]));
    expect(minutesInHour(j, wk, 2, 11)).toEqual([0]);
  });
  it('every 2 hours: 84 cells', () => {
    expect(count(placeWeek([job([w('0 0 */2 * * *')])], NOW, BKK))).toBe(84);
  });
  it('every 10 minutes 08-18 on weekdays: 55 cells, six minutes, not always', () => {
    const j = job([w('*/10 8-18 * * 1-5')]);
    const wk = placeWeek([j], NOW, BKK);
    expect(count(wk)).toBe(55);
    expect(minutesInHour(j, wk, 0, 8)).toEqual([0, 10, 20, 30, 40, 50]);
    expect(wk.always).toEqual([]);
  });
  it('every minute all day: no cells, in always', () => {
    const wk = placeWeek([job([w('* 0-23 * * *')])], NOW, BKK);
    expect(count(wk)).toBe(0);
    expect(wk.always.map((l) => l.label)).toEqual(['w * 0-23 * * *']);
    expect(wk.always[0]!.next).toBeNull();
  });
  it('0/15 9 * * * (sloppy ranges): hour 9 daily, minutes 0 15 30 45', () => {
    const j = job([w('0/15 9 * * *')]);
    const wk = placeWeek([j], NOW, BKK);
    expect(filled(wk)).toEqual([0, 1, 2, 3, 4, 5, 6].map((d) => [d, 9]));
    expect(minutesInHour(j, wk, 0, 9)).toEqual([0, 15, 30, 45]);
  });
  it('monthly on the 1st: no cells, listed with its next run', () => {
    const wk = placeWeek([job([m('0 0 7 1 */1 *')])], NOW, BKK);
    expect(count(wk)).toBe(0);
    expect(wk.monthly).toHaveLength(1);
    expect(wk.monthly[0]!.next!.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
  it('monthly on the 17th: placed on day 3 hour 7 and also in monthly', () => {
    const wk = placeWeek([job([m('0 0 7 17 */1 *')])], NOW, BKK);
    expect(filled(wk)).toEqual([[3, 7]]);
    expect(wk.monthly).toHaveLength(1);
  });
  it('a weekly rule that places nothing (1#5) goes to monthly with its next run', () => {
    const wk = placeWeek([job([w('0 9 * * 1#5')])], NOW, BKK);
    expect(count(wk)).toBe(0);
    expect(wk.monthly).toHaveLength(1);
    expect(wk.monthly[0]!.next!.toISOString()).toBe('2027-03-29T02:00:00.000Z');
  });
});

describe('placeWeek: jobs', () => {
  it('two rules in one hour give one entry with both minutes', () => {
    const j = job([w('0 5 9 * * *'), w('0 40 9 * * *')]);
    const wk = placeWeek([j], NOW, BKK);
    expect(wk.cells[0]![9]).toEqual([j]);
    expect(minutesInHour(j, wk, 0, 9)).toEqual([5, 40]);
  });
  it('a daily and a monthly rule appear in cells and monthly', () => {
    const j = job([w('0 0 9 * * *'), m('0 0 7 1 */1 *')]);
    const wk = placeWeek([j], NOW, BKK);
    expect(count(wk)).toBe(7);
    expect(wk.monthly.map((l) => l.job)).toEqual([j]);
  });
  it('an always rule and a weekly rule appear in both places', () => {
    const j = job([{ repeat: 'always', label: 'Every minute' }, w('0 0 9 * * *')]);
    const wk = placeWeek([j], NOW, BKK);
    expect(wk.always.map((l) => l.label)).toEqual(['Every minute']);
    expect(count(wk)).toBe(7);
  });
  it('other and unreadable rules are listed with their label', () => {
    const j = job([
      { repeat: 'other', label: 'Every 2 days' },
      { repeat: 'unreadable', label: 'The time cannot be read' },
    ]);
    const wk = placeWeek([j], NOW, BKK);
    expect(wk.other.map((l) => l.label)).toEqual(['Every 2 days']);
    expect(wk.unreadable.map((l) => l.label)).toEqual(['The time cannot be read']);
  });
  it('a job with no rules appears nowhere', () => {
    const wk = placeWeek([job([])], NOW, BKK);
    expect([count(wk), wk.always, wk.monthly, wk.other, wk.unreadable]).toEqual([0, [], [], [], []]);
  });
  it('a bad time zone on one job leaves the others placed', () => {
    const bad = job([w('0 0 9 * * *')], 'Mars/Base', 'bad');
    const good = job([w('0 0 9 * * *')], BKK, 'good');
    const wk = placeWeek([bad, good], NOW, BKK);
    expect(wk.unreadable.map((l) => [l.job.id, l.label])).toEqual([['bad', 'Cannot use time zone: Mars/Base']]);
    expect(wk.cells[0]![9]).toEqual([good]);
  });
  it('broken cron text goes to unreadable with the rule label, others stay placed', () => {
    const bad = job([w('not a cron')], BKK, 'bad');
    const good = job([w('0 0 9 * * *')], BKK, 'good');
    const wk = placeWeek([bad, good], NOW, BKK);
    expect(wk.unreadable.map((l) => l.label)).toEqual(['w not a cron']);
    expect(count(wk)).toBe(7);
  });
  it('a shown zone west of UTC moves the day: Monday 03:00 UTC is Sunday 22:00 in New York', () => {
    const ny = 'America/New_York';
    const wk = placeWeek([job([w('0 0 3 * * 1')], 'UTC')], NOW, ny);
    expect(wk.start.toISOString()).toBe('2026-12-14T05:00:00.000Z');
    expect(filled(wk)).toEqual([[6, 22]]);
  });
  it('a rule that runs every second is placed fast and gives at most 60 minutes', () => {
    const j = job([w('* * 9 * * *')]);
    const t = performance.now();
    const wk = placeWeek([j], NOW, BKK);
    expect(minutesInHour(j, wk, 0, 9)).toHaveLength(60);
    expect(count(wk)).toBe(7);
    expect(performance.now() - t).toBeLessThan(1000);
  });
  it('300 daily jobs place in under 1 second', () => {
    const jobs = Array.from({ length: 300 }, (_, i) => job([w(`0 ${i % 60} ${i % 24} * * *`)], BKK, `j${i}`));
    const t = performance.now();
    placeWeek(jobs, NOW, BKK);
    const ms = performance.now() - t;
    expect(ms).toBeLessThan(1000);
  });
});

describe('placeWeek: clock changes and reuse', () => {
  const NY = 'America/New_York';
  it('minutesInHour depends only on its arguments, also for a week placed later', () => {
    const j = job([w('*/15 * 1-28 * *')]);
    const w1 = placeWeek([j], NOW, BKK);
    const w2 = placeWeek([j], new Date('2026-12-29T05:00:00Z'), BKK);
    expect(count(w2)).toBe(96);
    expect(minutesInHour(j, w2, 0, 9)).toEqual([0, 15, 30, 45]);
    expect(count(w1)).toBe(0);
  });
  it('week start is the last Monday not after now, around a clock change', () => {
    const a = placeWeek([], new Date('2026-11-02T04:30:00Z'), NY); // Sunday 23:30 EST
    expect(a.start.toISOString()).toBe('2026-10-26T04:00:00.000Z');
    const b = placeWeek([], new Date('2026-03-09T04:30:00Z'), NY); // Monday 00:30 EDT
    expect(b.start.toISOString()).toBe('2026-03-09T04:00:00.000Z');
  });
  it('autumn week: daily 23:30 job is in 7 cells with minutes [30]', () => {
    const j = job([w('0 30 23 * * *')], NY);
    const wk = placeWeek([j], new Date('2026-10-28T12:00:00Z'), NY);
    expect(wk.hours).toHaveLength(169);
    expect(filled(wk)).toEqual([0, 1, 2, 3, 4, 5, 6].map((d) => [d, 23]));
    expect(minutesInHour(j, wk, 6, 23)).toEqual([30]);
  });
  it('autumn week: the repeated 01:00 hour is covered', () => {
    const j = job([w('0 20 1 * * 0')], NY);
    const wk = placeWeek([j], new Date('2026-10-28T12:00:00Z'), NY);
    expect(filled(wk)).toEqual([[6, 1]]);
    expect(minutesInHour(j, wk, 6, 1)).toEqual([20]);
  });
  it('spring week: no extra run on Sunday from next Monday', () => {
    const j = job([w('0 30 0 * * *')], NY);
    const wk = placeWeek([j], new Date('2026-03-04T12:00:00Z'), NY);
    expect(wk.hours).toHaveLength(167);
    expect(filled(wk)).toEqual([0, 1, 2, 3, 4, 5, 6].map((d) => [d, 0]));
  });
  it('a Sunday 23:59 job lands on Sunday hour 23', () => {
    expect(filled(placeWeek([job([w('0 59 23 * * 0')])], NOW, BKK))).toEqual([[6, 23]]);
  });
  it('a monthly rule that runs every hour is in always and in monthly with its next run', () => {
    const wk = placeWeek([job([m('0 0 * * * *')])], NOW, BKK);
    expect(wk.always).toHaveLength(1);
    expect(wk.monthly).toHaveLength(1);
    expect(wk.monthly[0]!.next).toBeInstanceOf(Date);
  });
  it('300 dense jobs with one cron place in under 1 second', () => {
    const jobs = Array.from({ length: 300 }, (_, i) => job([w('*/5 0-22 * * *')], BKK, `j${i}`));
    const t = performance.now();
    placeWeek(jobs, NOW, BKK);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe('zonedNow', () => {
  it('gives Monday = 0 and the local hour and minute', () => {
    expect(zonedNow(NOW, BKK)).toEqual({ day: 3, hour: 12, minute: 0 });
    expect(zonedNow(new Date('2026-12-13T17:30:00Z'), BKK)).toEqual({ day: 0, hour: 0, minute: 30 });
    expect(zonedNow(new Date('2026-12-14T03:15:00Z'), 'America/New_York')).toEqual({ day: 6, hour: 22, minute: 15 });
  });
});

describe('buildJobs', () => {
  const wf = (id: string, extra: Partial<WorkflowSummary> = {}): WorkflowSummary => ({
    id,
    name: `wf ${id}`,
    active: true,
    isArchived: false,
    updatedAt: '2026-12-01T00:00:00Z',
    tags: [],
    ...extra,
  });
  const sched = (hour: number) => ({
    id: 'n',
    name: 'T',
    type: 'n8n-nodes-base.scheduleTrigger',
    parameters: { rule: { interval: [{ field: 'days', triggerAtHour: hour }] } },
  });
  const trig = (workflowId: string, nodes: WorkflowTriggers['nodes']): WorkflowTriggers => ({ workflowId, nodes });
  const asg: WorkflowAssignment[] = [{ workflowId: 'a', folderId: 'f1', assignedAt: '2026-12-01T00:00:00Z' }];

  it('takes folder from the assignment, zone from the workflow or the instance', () => {
    const jobs = buildJobs(
      [wf('a', { timezone: 'Asia/Tokyo' }), wf('b')],
      [trig('a', [sched(9)]), trig('b', [sched(9)])],
      asg,
      'Europe/Paris',
    );
    expect(jobs.map((j) => [j.id, j.folderId, j.timeZone, j.active])).toEqual([
      ['a', 'f1', 'Asia/Tokyo', true],
      ['b', null, 'Europe/Paris', true],
    ]);
    expect(jobs[0]!.rules[0]).toMatchObject({ repeat: 'weekly' });
  });
  it('nodes null, or no entry at all, gives one unreadable rule', () => {
    const jobs = buildJobs([wf('a'), wf('b')], [trig('a', null)], [], 'UTC');
    for (const j of jobs) {
      expect(j.rules).toEqual([{ repeat: 'unreadable', label: 'The published version could not be loaded' }]);
    }
  });
  it('leaves out archived workflows and ones with no schedule', () => {
    const jobs = buildJobs(
      [wf('a', { isArchived: true }), wf('b'), wf('c')],
      [trig('a', [sched(9)]), trig('b', []), trig('c', [sched(9)])],
      [],
      'UTC',
    );
    expect(jobs.map((j) => j.id)).toEqual(['c']);
  });
});

describe('cron text with full ranges and steps runs on the days that n8n runs it', () => {
  it.each([
    // [cron, days with a run in the week of Monday 14 December 2026, next run listed under Monthly]
    ['0 9 1 * 1-7', [], '2027-01-01'],
    ['0 9 1 * 0-6', [], '2027-01-01'],
    ['0 9 1 * */1', [], '2027-01-01'],
    ['0 9 */1 * 1-5', [0, 1, 2, 3, 4], undefined],
    ['0 9 1-31 * 1-5', [0, 1, 2, 3, 4], undefined],
    ['0 9 * * 1/2', [0, 2, 4, 6], undefined],
  ])('%s', (expression, days, next) => {
    const node = { id: 'n', name: 'T', type: 'n8n-nodes-base.scheduleTrigger', parameters: { rule: { interval: [{ field: 'cronExpression', expression }] } } };
    const week = placeWeek([job(readScheduleRules([node]), 'UTC')], new Date('2026-12-17T05:00:00Z'), 'UTC');
    expect(week.cells.flatMap((hours, day) => (hours[9]!.length ? [day] : []))).toEqual(days);
    expect(week.monthly[0]?.next?.toISOString().slice(0, 10)).toBe(next);
  });
});
