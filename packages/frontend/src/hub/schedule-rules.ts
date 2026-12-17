import { Cron } from 'croner';
import type { TriggerNode } from '../host/n8n-client.js';

export type ScheduleRule =
  | { repeat: 'weekly' | 'monthly'; label: string; cron: string }
  | { repeat: 'always' | 'other'; label: string }
  | { repeat: 'unreadable'; label: string }; // label is the reason

const EXPR = 'The time is set by an expression';
const BAD = 'The time cannot be read';

const PRESETS: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@hourly': '0 * * * *',
  '@minutely': '* * * * *',
  '@weekdays': '0 0 * * 1-5',
  '@weekends': '0 0 * * 0,6',
};
const expand = (text: string) => PRESETS[text.trim().toLowerCase()] ?? text.trim();

export function parseCron(text: string, timeZone?: string): Cron {
  return new Cron(expand(text), { paused: true, sloppyRanges: true, timezone: timeZone });
}

// A whole number in [min, max]; missing gives def. Throws a reason string.
function num(v: unknown, def: number, min = 0, max = Infinity): number {
  if (v === undefined || v === null) return def;
  if (typeof v === 'string' && v.startsWith('=')) throw EXPR;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) throw BAD;
  return n;
}

// An "=" string in a field that decides the time is an expression, whatever the field.
const plain = (v: unknown): unknown => {
  if (typeof v === 'string' && v.startsWith('=')) throw EXPR;
  return v;
};

export const pad = (n: number) => String(n).padStart(2, '0');
const at = (h: number, min: number) => `${pad(h)}:${pad(min)}`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // cron numbering
export const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

const weekly = (label: string, cron: string): ScheduleRule => ({ repeat: 'weekly', label, cron });
const monthly = (label: string, cron: string): ScheduleRule => ({ repeat: 'monthly', label, cron });
const always = (label: string): ScheduleRule => ({ repeat: 'always', label });
const other = (label: string): ScheduleRule => ({ repeat: 'other', label });
const unreadable = (label: string): ScheduleRule => ({ repeat: 'unreadable', label });

// The cron package of n8n reads a field with every value as *, which decides between "day and weekday" and "day or weekday".
// croner does so only for the text *. It also ends a weekday step like 1/2 on Saturday, and cron on Sunday.
const FULL: (RegExp | undefined)[] = [/^(1-31(\/1)?|1\/1)$/, /^(1-12(\/1)?|1\/1)$/, /^(0-6|[01]-7)(\/1)?$/]; // day, month, weekday
function likeN8n(cron: string): string {
  const fields = cron.split(/\s+/);
  return fields
    .map((text, i) => {
      const fromDay = i - (fields.length - 3);
      const field = fromDay === 2 ? text.replace(/(^|,)(\d)\//g, '$1$2-7/') : text;
      return field === '?' || field === '*/1' || FULL[fromDay]?.test(field) ? '*' : field;
    })
    .join(' ');
}

// Classifies cron text of 5 or 6 fields; croner must accept it.
function fromCron(raw: string, label?: string): ScheduleRule {
  const cron = likeN8n(expand(raw));
  const text = label ?? `Cron ${raw.trim()}`;
  try {
    parseCron(cron);
  } catch {
    return unreadable(`Cannot read cron text: ${raw.trim()}`);
  }
  const [hour, dom, month, dow] = cron.split(' ').slice(-4);
  if (hour === '*' && dom === '*' && month === '*' && dow === '*') return always(text);
  return dom !== '*' || month !== '*' ? monthly(text, cron) : weekly(text, cron);
}

// Generated cron must also be readable by croner, or the time would be wrong.
function generated(label: string, cron: string): ScheduleRule {
  const rule = fromCron(cron, label);
  if (rule.repeat === 'unreadable') throw BAD;
  return rule;
}

// ponytail: names every N minutes as "always" up to an hour; longer intervals have no known times
function every(n: number, unit: 'second' | 'minute' | 'hour'): ScheduleRule {
  const label = `Every ${plural(n, unit)}`;
  const minutes = n * { second: 1 / 60, minute: 1, hour: 60 }[unit];
  return minutes <= 60 ? always(label) : other(label);
}

function dayList(v: unknown, def: number[]): { days: number[]; cron: string; label: string } {
  if (plain(v) !== undefined && v !== null && !Array.isArray(v)) throw BAD;
  const list: unknown[] = (v as unknown[] | null | undefined) ?? def;
  const days = [...new Set(list.map((d) => (d == null ? num('x', 0) : num(d, 0, 0, 6))))].sort((a, b) => a - b);
  if (days.length === 0 || days.length === 7) return { days, cron: '*', label: 'Every day' };
  const monFirst = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  return { days, cron: days.join(','), label: monFirst.map((d) => DAYS[d]).join(', ') };
}

function scheduleInterval(i: unknown): ScheduleRule {
  if (!isObj(plain(i))) throw BAD;
  const p = i as Record<string, unknown>;
  const field = plain(p.field) ?? 'days';
  const minute = () => num(p.triggerAtMinute, 0, 0, 59);
  const hour = () => num(p.triggerAtHour, 0, 0, 23);
  switch (field) {
    case 'cronExpression': {
      if (typeof p.expression !== 'string' || p.expression.trim() === '') throw BAD;
      if (p.expression.startsWith('=')) throw EXPR;
      return fromCron(p.expression);
    }
    case 'seconds':
      return every(num(p.secondsInterval, 30, 1), 'second');
    case 'minutes':
      return every(num(p.minutesInterval, 5, 1), 'minute');
    case 'hours': {
      const n = num(p.hoursInterval, 1, 1);
      const min = minute();
      if (n === 1) return always(`Every hour at :${pad(min)}`);
      if (24 % n !== 0 || n >= 24) return other(`Every ${n} hours`);
      return generated(`Every ${n} hours at :${pad(min)}`, `0 ${min} */${n} * * *`);
    }
    case 'days': {
      const n = num(p.daysInterval, 1, 1);
      const h = hour();
      const min = minute();
      return n === 1
        ? generated(`Every day at ${at(h, min)}`, `0 ${min} ${h} * * *`)
        : other(`Every ${n} days at ${at(h, min)}`);
    }
    case 'weeks': {
      const n = num(p.weeksInterval, 1, 1);
      const d = dayList(p.triggerAtDay, [0]);
      const h = hour();
      const min = minute();
      return n === 1
        ? generated(`${d.label} at ${at(h, min)}`, `0 ${min} ${h} * * ${d.cron}`)
        : other(`Every ${n} weeks, ${d.days.length === 0 || d.days.length === 7 ? 'every day' : d.label} at ${at(h, min)}`);
    }
    case 'months': {
      const n = num(p.monthsInterval, 1, 1);
      const day = num(p.triggerAtDayOfMonth, 1, 1, 31);
      const h = hour();
      const min = minute();
      const when = `day ${day} at ${at(h, min)}`;
      return 12 % n === 0
        ? generated(n === 1 ? `Monthly, ${when}` : `Every ${n} months, ${when}`, `0 ${min} ${h} ${day} */${n} *`)
        : other(`Every ${n} months, ${when}`);
    }
    default:
      throw BAD;
  }
}

function oldCronItem(i: unknown): ScheduleRule {
  if (!isObj(plain(i))) throw BAD;
  const p = i as Record<string, unknown>;
  const hour = () => num(p.hour, 14, 0, 23);
  const minute = () => num(p.minute, 0, 0, 59);
  switch (plain(p.mode) ?? 'everyDay') {
    case 'everyMinute':
      return always('Every minute');
    case 'everyHour':
      return always(`Every hour at :${pad(minute())}`);
    case 'everyDay': {
      const h = hour();
      const min = minute();
      return generated(`Every day at ${at(h, min)}`, `0 ${min} ${h} * * *`);
    }
    case 'everyWeek': {
      const d = num(p.weekday, 1, 0, 6);
      const h = hour();
      const min = minute();
      return generated(`${DAYS[d]} at ${at(h, min)}`, `0 ${min} ${h} * * ${d}`);
    }
    case 'everyMonth': {
      const day = num(p.dayOfMonth, 1, 1, 31);
      const h = hour();
      const min = minute();
      return generated(`Monthly, day ${day} at ${at(h, min)}`, `0 ${min} ${h} ${day} * *`);
    }
    case 'everyX': {
      const unit = plain(p.unit) ?? 'hours';
      if (unit !== 'minutes' && unit !== 'hours') throw BAD;
      // the old node picks a random minute for hours: every hour at 1, no known time above
      return every(num(p.value, 2, 1), unit === 'hours' ? 'hour' : 'minute');
    }
    case 'custom':
      if (typeof p.cronExpression !== 'string' || p.cronExpression.trim() === '') throw BAD;
      if (p.cronExpression.startsWith('=')) throw EXPR;
      return fromCron(p.cronExpression);
    default:
      throw BAD;
  }
}

// The Interval node counts from activation, so only intervals up to an hour have known hours.
function intervalNode(p: Record<string, unknown>): ScheduleRule {
  const unit = plain(p.unit) ?? 'seconds';
  if (unit !== 'seconds' && unit !== 'minutes' && unit !== 'hours') throw BAD;
  return every(num(p.interval, 1, 1), unit.slice(0, -1) as 'second' | 'minute' | 'hour');
}

const reason = (e: unknown) => unreadable(e === EXPR ? EXPR : BAD);
const guarded = (read: () => ScheduleRule): ScheduleRule => {
  try {
    return read();
  } catch (e) {
    return reason(e);
  }
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function rulesOf(n: TriggerNode): ScheduleRule[] {
  const p = isObj(n.parameters) ? n.parameters : {};
  if (n.type === 'n8n-nodes-base.scheduleTrigger') {
    if (plain(p.rule) !== undefined && !isObj(p.rule)) return [unreadable(BAD)];
    const interval = isObj(p.rule) ? plain(p.rule.interval) : undefined;
    if (interval === undefined) return [guarded(() => scheduleInterval({}))];
    if (!Array.isArray(interval)) return [unreadable(BAD)];
    return interval.map((i) => guarded(() => scheduleInterval(i)));
  }
  if (n.type === 'n8n-nodes-base.cron') {
    const times = plain(p.triggerTimes);
    if (times !== undefined && times !== null && !isObj(times)) return [unreadable(BAD)];
    const item = plain((times as Record<string, unknown> | undefined | null)?.item);
    if (item === undefined || item === null) return [];
    return Array.isArray(item) ? item.map((i) => guarded(() => oldCronItem(i))) : [unreadable(BAD)];
  }
  if (n.type === 'n8n-nodes-base.interval') return [guarded(() => intervalNode(p))];
  return [];
}

export function readScheduleRules(nodes: TriggerNode[]): ScheduleRule[] {
  return nodes.flatMap((n) => {
    try {
      return n?.disabled ? [] : rulesOf(n);
    } catch (e) {
      return [reason(e)];
    }
  });
}
