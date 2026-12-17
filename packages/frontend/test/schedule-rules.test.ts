import { describe, expect, it } from 'vitest';
import type { TriggerNode } from '../src/host/n8n-client.js';
import { parseCron, readScheduleRules } from '../src/hub/schedule-rules.js';

const SCHEDULE = 'n8n-nodes-base.scheduleTrigger';
const CRON = 'n8n-nodes-base.cron';
const INTERVAL = 'n8n-nodes-base.interval';

const node = (type: string, parameters: Record<string, unknown>, extra: Partial<TriggerNode> = {}): TriggerNode => ({
  id: 'n1',
  name: 'T',
  type,
  parameters,
  ...extra,
});
const sched = (interval: unknown): TriggerNode => node(SCHEDULE, { rule: { interval: [interval] } });
const oldCron = (item: unknown): TriggerNode => node(CRON, { triggerTimes: { item: [item] } });

const EXPR = 'The time is set by an expression';
const BAD = 'The time cannot be read';
const w = (label: string, cron: string) => ({ repeat: 'weekly', label, cron });
const m = (label: string, cron: string) => ({ repeat: 'monthly', label, cron });
const always = (label: string) => ({ repeat: 'always', label });
const other = (label: string) => ({ repeat: 'other', label });
const unread = (label: string) => ({ repeat: 'unreadable', label });
const cronRow = (expression: string, expected: object): [string, TriggerNode, object] => [
  `cron ${expression}`,
  sched({ field: 'cronExpression', expression }),
  expected,
];

const rows: [string, TriggerNode, object][] = [
  ['no rule at all', node(SCHEDULE, {}), w('Every day at 00:00', '0 0 0 * * *')],
  ['{}', sched({}), w('Every day at 00:00', '0 0 0 * * *')],
  ['hour 9', sched({ triggerAtHour: 9 }), w('Every day at 09:00', '0 0 9 * * *')],
  ['hour 9 min 30', sched({ triggerAtHour: 9, triggerAtMinute: 30 }), w('Every day at 09:30', '0 30 9 * * *')],
  ['text 9 is the number 9', sched({ triggerAtHour: '9' }), w('Every day at 09:00', '0 0 9 * * *')],
  ['every 3 days', sched({ daysInterval: 3, triggerAtHour: 9 }), other('Every 3 days at 09:00')],
  ['weeks Mon Wed', sched({ field: 'weeks', triggerAtDay: [1, 3], triggerAtHour: 8 }), w('Mon, Wed at 08:00', '0 0 8 * * 1,3')],
  ['weeks default', sched({ field: 'weeks' }), w('Sun at 00:00', '0 0 0 * * 0')],
  ['weeks empty days', sched({ field: 'weeks', triggerAtDay: [], triggerAtHour: 8 }), w('Every day at 08:00', '0 0 8 * * *')],
  ['weeks Sun first, label Mon to Sun', sched({ field: 'weeks', triggerAtDay: [0, 5, 1] }), w('Mon, Fri, Sun at 00:00', '0 0 0 * * 0,1,5')],
  ['weeks all seven', sched({ field: 'weeks', triggerAtDay: [0, 1, 2, 3, 4, 5, 6] }), w('Every day at 00:00', '0 0 0 * * *')],
  ['every 2 weeks', sched({ field: 'weeks', weeksInterval: 2, triggerAtDay: [5], triggerAtHour: 17 }), other('Every 2 weeks, Fri at 17:00')],
  ['months', sched({ field: 'months', triggerAtHour: 7 }), m('Monthly, day 1 at 07:00', '0 0 7 1 * *')],
  ['every 3 months', sched({ field: 'months', monthsInterval: 3, triggerAtHour: 7 }), m('Every 3 months, day 1 at 07:00', '0 0 7 1 */3 *')],
  ['every 5 months', sched({ field: 'months', monthsInterval: 5, triggerAtHour: 7 }), other('Every 5 months, day 1 at 07:00')],
  ['hours', sched({ field: 'hours' }), always('Every hour at :00')],
  ['every 2 hours', sched({ field: 'hours', hoursInterval: 2 }), w('Every 2 hours at :00', '0 0 */2 * * *')],
  ['every 5 hours', sched({ field: 'hours', hoursInterval: 5 }), other('Every 5 hours')],
  ['minutes', sched({ field: 'minutes' }), always('Every 5 minutes')],
  ['minutes 50', sched({ field: 'minutes', minutesInterval: 50 }), always('Every 50 minutes')],
  ['seconds', sched({ field: 'seconds' }), always('Every 30 seconds')],
  cronRow('0 6 * * 1-5', w('Cron 0 6 * * 1-5', '0 6 * * 1-5')),
  cronRow('*/5 * * * *', always('Cron */5 * * * *')),
  cronRow('0 6 1 * *', m('Cron 0 6 1 * *', '0 6 1 * *')),
  cronRow('99 * * * *', unread('Cannot read cron text: 99 * * * *')),
  cronRow('*/90 * * * *', unread('Cannot read cron text: */90 * * * *')),
  cronRow('0/15 9 * * *', w('Cron 0/15 9 * * *', '0/15 9 * * *')),
  cronRow('0 9 ? * 1-5', w('Cron 0 9 ? * 1-5', '0 9 * * 1-5')),
  // the cron package takes a full range for a *, croner does not; the label keeps the user's own text
  cronRow('0 9 1 * 1-7', m('Cron 0 9 1 * 1-7', '0 9 1 * *')),
  cronRow('0 9 1 * 0-6', m('Cron 0 9 1 * 0-6', '0 9 1 * *')),
  cronRow('0 9 1 * 0-7', m('Cron 0 9 1 * 0-7', '0 9 1 * *')),
  cronRow('0 9 1 * */1', m('Cron 0 9 1 * */1', '0 9 1 * *')),
  cronRow('0 9 1 * 1/1', m('Cron 0 9 1 * 1/1', '0 9 1 * *')),
  cronRow('0 9 */1 * 1-5', w('Cron 0 9 */1 * 1-5', '0 9 * * 1-5')),
  cronRow('0 9 1-31 * 1-5', w('Cron 0 9 1-31 * 1-5', '0 9 * * 1-5')),
  cronRow('0 9 * 1-12 *', w('Cron 0 9 * 1-12 *', '0 9 * * *')),
  cronRow('0 9 * * 1/2', w('Cron 0 9 * * 1/2', '0 9 * * 1-7/2')),
  cronRow('5 0 9 * * 0/3,5', w('Cron 5 0 9 * * 0/3,5', '5 0 9 * * 0-7/3,5')),
  cronRow('*/1 1-12 1-31 1-5 *', m('Cron */1 1-12 1-31 1-5 *', '* 1-12 * 1-5 *')),
  cronRow('0-6 0-7 * * *', w('Cron 0-6 0-7 * * *', '0-6 0-7 * * *')),
  cronRow('@monthly', m('Cron @monthly', '0 0 1 * *')),
  cronRow('@weekdays', w('Cron @weekdays', '0 0 * * 1-5')),
  cronRow('  0 6 * * 1-5  ', w('Cron 0 6 * * 1-5', '0 6 * * 1-5')),
  cronRow('={{ $json.x }}', unread(EXPR)),
  ['hour expression', sched({ triggerAtHour: '={{ 9 }}' }), unread(EXPR)],
  ['hour NaN', sched({ triggerAtHour: NaN }), unread(BAD)],
  ['hour object', sched({ triggerAtHour: {} }), unread(BAD)],
  ['hour 25', sched({ triggerAtHour: 25 }), unread(BAD)],
  ['unknown field', sched({ field: 'years' }), unread(BAD)],
  ['interval is not an object', sched('x'), unread(BAD)],
  // the old nodes of n8n 2.x
  ['old cron {}', oldCron({}), w('Every day at 14:00', '0 0 14 * * *')],
  ['old cron week', oldCron({ mode: 'everyWeek', hour: 9 }), w('Mon at 09:00', '0 0 9 * * 1')],
  ['old cron month', oldCron({ mode: 'everyMonth', hour: 9 }), m('Monthly, day 1 at 09:00', '0 0 9 1 * *')],
  ['old cron minute', oldCron({ mode: 'everyMinute' }), always('Every minute')],
  ['old cron hour', oldCron({ mode: 'everyHour' }), always('Every hour at :00')],
  ['old cron every 10 min', oldCron({ mode: 'everyX', unit: 'minutes', value: 10 }), always('Every 10 minutes')],
  ['old cron everyX', oldCron({ mode: 'everyX' }), other('Every 2 hours')],
  ['old cron custom', oldCron({ mode: 'custom', cronExpression: '0 6 * * 1-5' }), w('Cron 0 6 * * 1-5', '0 6 * * 1-5')],
  ['old cron unknown mode', oldCron({ mode: 'sometimes' }), unread(BAD)],
  ['interval {}', node(INTERVAL, {}), always('Every 1 second')],
  ['interval 3 hours', node(INTERVAL, { interval: 3, unit: 'hours' }), other('Every 3 hours')],
  // fix round 1
  ['minutes 60 is always', sched({ field: 'minutes', minutesInterval: 60 }), always('Every 60 minutes')],
  ['minutes 61 is other', sched({ field: 'minutes', minutesInterval: 61 }), other('Every 61 minutes')],
  ['seconds 3600 is always', sched({ field: 'seconds', secondsInterval: 3600 }), always('Every 3600 seconds')],
  ['seconds 3601 is other', sched({ field: 'seconds', secondsInterval: 3601 }), other('Every 3601 seconds')],
  ['field expression', sched({ field: '=x' }), unread(EXPR)],
  ['rule expression', node(SCHEDULE, { rule: '={{ x }}' }), unread(EXPR)],
  ['interval expression', node(SCHEDULE, { rule: { interval: '=x' } }), unread(EXPR)],
  ['triggerAtDay expression', sched({ field: 'weeks', triggerAtDay: '=x' }), unread(EXPR)],
  ['old cron mode expression', oldCron({ mode: '=x' }), unread(EXPR)],
  ['old cron unit expression', oldCron({ mode: 'everyX', unit: '=x' }), unread(EXPR)],
  ['interval unit expression', node(INTERVAL, { unit: '=x' }), unread(EXPR)],
  ['triggerTimes expression', node(CRON, { triggerTimes: '=x' }), unread(EXPR)],
  ['triggerTimes.item expression', node(CRON, { triggerTimes: { item: '=x' } }), unread(EXPR)],
  ['old cron every 1 hour is always', oldCron({ mode: 'everyX', unit: 'hours', value: 1 }), always('Every 1 hour')],
  ['old cron every 2 hours is other', oldCron({ mode: 'everyX', unit: 'hours', value: 2 }), other('Every 2 hours')],
  ['null day is unreadable', sched({ field: 'weeks', triggerAtDay: [1, null] }), unread(BAD)],
  ['undefined day is unreadable', sched({ field: 'weeks', triggerAtDay: [undefined] }), unread(BAD)],
  ['triggerTimes.item not an array', node(CRON, { triggerTimes: { item: {} } }), unread(BAD)],
];

describe('readScheduleRules', () => {
  it.each(rows)('%s', (_name, n, expected) => {
    expect(readScheduleRules([n])).toEqual([expected]);
  });

  it('gives two rules for two intervals, and keeps the good one next to a broken one', () => {
    const n = node(SCHEDULE, { rule: { interval: [{ triggerAtHour: 9 }, { triggerAtHour: NaN }, { field: 'seconds' }] } });
    expect(readScheduleRules([n])).toEqual([
      w('Every day at 09:00', '0 0 9 * * *'),
      unread(BAD),
      always('Every 30 seconds'),
    ]);
  });

  it('gives nothing for a disabled node, a webhook, and an old cron without times', () => {
    expect(readScheduleRules([node(SCHEDULE, {}, { disabled: true })])).toEqual([]);
    expect(readScheduleRules([node('n8n-nodes-base.webhook', {})])).toEqual([]);
    expect(readScheduleRules([node(CRON, {})])).toEqual([]);
    expect(readScheduleRules([node(CRON, { triggerTimes: { item: [] } })])).toEqual([]);
    expect(readScheduleRules([node(SCHEDULE, { rule: { interval: [] } })])).toEqual([]);
  });

  it('never throws, whatever parameters holds', () => {
    const junk = [null, undefined, 5, 'x', [], { rule: null }, { rule: { interval: 'x' } }, { triggerTimes: 3 }, { triggerTimes: { item: [null] } }];
    for (const type of [SCHEDULE, CRON, INTERVAL]) {
      for (const p of junk) {
        expect(() => readScheduleRules([node(type, p as never)])).not.toThrow();
      }
    }
  });
});

describe('parseCron', () => {
  it('reads n8n cron text and throws on what it cannot read', () => {
    expect(parseCron('0/15 9 * * *', 'UTC').nextRun(new Date('2026-01-05T08:00:00Z'))?.toISOString()).toBe('2026-01-05T09:00:00.000Z');
    expect(() => parseCron('99 * * * *')).toThrow();
  });
});
