// @vitest-environment happy-dom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManagedFolder } from '@n8n-fm/shared';
import type { ScheduleRule } from '../src/hub/schedule-rules.js';
import { SchedulesView, type ScheduleScope, type SchedulesViewProps } from '../src/hub/SchedulesView.js';
import { placeWeek, type ScheduleJob } from '../src/hub/week.js';

vi.mock('../src/hub/week.js', async (load) => {
  const real = await load<typeof import('../src/hub/week.js')>();
  return { ...real, placeWeek: vi.fn(real.placeWeek) };
});

const BKK = 'Asia/Bangkok';
const NOW = new Date('2026-12-17T05:00:00Z'); // Thursday 12:00 in Bangkok
const EMPTY = 'No schedules yet. Add a Schedule Trigger to a workflow and it shows here.';

const at = (label: string, cron: string): ScheduleRule => ({ repeat: 'weekly', label, cron });
const monthly = (label: string, cron: string): ScheduleRule => ({ repeat: 'monthly', label, cron });
const always: ScheduleRule = { repeat: 'always', label: 'Every 5 minutes' };
const other: ScheduleRule = { repeat: 'other', label: 'Every 2 weeks, Fri at 17:00' };
const broken: ScheduleRule = { repeat: 'unreadable', label: 'The time is set by an expression' };
const thu9 = at('Thu at 09:00', '0 9 * * 4');
const thu12 = at('Thu at 12:00', '0 12 * * 4');

const job = (name: string, rules: ScheduleRule[], extra: Partial<ScheduleJob> = {}): ScheduleJob => ({
  id: `id-${name}`,
  name,
  active: true,
  folderId: null,
  timeZone: BKK,
  rules,
  ...extra,
});
const folder = (id: string, name: string, parentId: string | null = null): ManagedFolder => ({
  id,
  name,
  parentId,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
});

// The page lives in a Shadow Root in n8n, so the tests mount it in one.
let root: ShadowRoot;
let props: SchedulesViewProps;

function show(change: Partial<SchedulesViewProps> = {}) {
  props = { ...props, ...change };
  act(() => render(h(SchedulesView, props), root));
}

const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const page = () => text(root.querySelector('.ch-root'));
const nameOf = (el: HTMLElement) => el.getAttribute('aria-label') ?? text(el);
const ROLES: Record<string, string> = { button: 'button:not([role])', heading: 'h1, h2, h3' };
const byRole = (role: string, name: string | RegExp = '') =>
  all(ROLES[role] ?? `[role="${role}"]`).filter((el) =>
    typeof name === 'string' ? nameOf(el).includes(name) : name.test(nameOf(el)),
  );
function one(role: string, name: string | RegExp = ''): HTMLElement {
  const found = byRole(role, name);
  if (found.length !== 1) throw new Error(`${found.length} elements with role ${role} and name ${name}`);
  return found[0]!;
}
const cell = (name: string) => one('gridcell', name);
const pickedHour = () => text(one('heading', /^\w+day \d\d:00/));
const picked = () => all('[role="gridcell"][aria-selected="true"]').map(nameOf);
const click = (el: HTMLElement) => act(() => el.click());
function press(el: Element, key: string, held: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...held });
  act(() => void el.dispatchEvent(event));
  return event;
}
const search = (value: string) =>
  act(() => {
    const input = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const scoped = (name: string, ids: string[], extra: Partial<ScheduleScope> = {}): ScheduleScope => ({
  name,
  key: name,
  has: (id) => ids.includes(id),
  hidesArchived: false,
  clear: vi.fn(),
  ...extra,
});
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  const host = document.createElement('div');
  document.body.append(host);
  root = host.attachShadow({ mode: 'open' });
  props = {
    jobs: [],
    folders: [],
    timeZone: BKK,
    theme: 'dark',
    status: 'ready',
    error: null,
    onToggle: vi.fn(async () => {}),
    onOpen: vi.fn(),
    onRetry: vi.fn(),
    now: () => NOW,
  };
});

afterEach(() => {
  act(() => render(null, root));
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('SchedulesView: header', () => {
  it('names the page and the zone, and leaves the name of the window and its close button to the window', () => {
    show({ theme: 'light', jobs: [job('A', [thu9])] });
    const title = one('heading', 'Schedules');
    expect(title.tagName).toBe('H1');
    expect(text(title)).toBe('Schedules Times in Asia/Bangkok');
    expect(page()).not.toContain('Command Hub');
    expect(byRole('button', 'Close Command Hub')).toEqual([]);
    expect(root.querySelector('.ch-root')!.getAttribute('data-theme')).toBe('light');
  });

  it('says so when the browser does not know the zone of n8n', () => {
    show({ jobs: [job('A', [thu9])], unknownZone: 'Europe/Kyiv' });
    expect(text(one('heading', 'Schedules'))).toBe(
      'Schedules Times in Asia/Bangkok. This browser does not know Europe/Kyiv.',
    );
  });

  it('names no zone before the first load, when it is not known yet', () => {
    show({ status: 'loading' });
    expect(text(one('heading', 'Schedules'))).toBe('Schedules');
  });
});

describe('SchedulesView: week and picked hour', () => {
  it('counts switched on workflows per hour', () => {
    show({ jobs: [job('A', [thu9]), job('B', [thu9]), job('C', [thu9], { active: false })] });
    expect(text(cell('Thursday 09:00'))).toBe('2');
    expect(nameOf(cell('Thursday 09:00'))).toBe('Thursday 09:00, 2 workflows');
    expect(text(cell('Thursday 10:00'))).toBe('');
  });

  it('opens on the current hour', () => {
    show({ jobs: [job('A', [thu12])] });
    expect(pickedHour()).toBe('Thursday 12:00 1 workflow');
    expect(picked()).toEqual(['Thursday 12:00, 1 workflow, now']);
  });

  it('shows switched off workflows in the picked hour', () => {
    show({ jobs: [job('A', [thu12]), job('B', [thu12]), job('C', [thu12], { active: false })] });
    expect(pickedHour()).toContain('2 workflows, 1 switched off');
    expect(one('switch', 'Run A').getAttribute('aria-checked')).toBe('true');
    expect(one('switch', 'Run C').getAttribute('aria-checked')).toBe('false');
    expect(page()).toContain('2 start together at 12:00');
  });

  it('counts around the clock workflows in the heading', () => {
    show({ jobs: [job('A', [always, always]), job('B', [always], { active: false })] });
    expect(pickedHour()).toBe('Thursday 12:00 Free, plus 1 around the clock');
    expect(page()).toContain('Only the around the clock workflows below run in this hour.');
  });

  it('moves with the arrow keys, round the edges, and keeps focus in the grid', () => {
    show({ jobs: [job('A', [thu9])] });
    click(cell('Monday 00:00'));
    press(cell('Monday 00:00'), 'ArrowLeft');
    expect(picked()).toEqual(['Monday 23:00, free']);
    press(cell('Monday 23:00'), 'ArrowUp');
    expect(picked()).toEqual(['Sunday 23:00, free']);
    expect(root.activeElement).toBe(cell('Sunday 23:00'));
    click(one('button', 'Go to now, Thu 12:00'));
    expect(pickedHour()).toContain('Thursday 12:00');
  });

  it('counts as more around the clock only what the hour does not list already', () => {
    show({ jobs: [job('Both', [thu12, always]), job('Only', [always])] });
    expect(pickedHour()).toBe('Thursday 12:00 1 workflow, plus 1 around the clock');
    show({ jobs: [job('Both', [thu12, always])] });
    expect(pickedHour()).toBe('Thursday 12:00 1 workflow');
  });

  it('does not deny switched off runs later that day', () => {
    show({ jobs: [job('A', [at('x', '0 17 * * 4')], { active: false })] });
    expect(page()).toContain('Later that day there are only switched off workflows, first in the 17:00 hour.');
    expect(page()).not.toContain('has nothing else');
    show({ jobs: [job('A', [at('x', '0 17 * * 4')], { active: false }), job('B', [at('y', '0 20 * * 4')])] });
    expect(page()).toContain('The next run that day is in the 20:00 hour.');
  });

  it('leaves arrow keys with Alt, Ctrl or Meta to the browser', () => {
    show({ jobs: [job('A', [thu12])] });
    for (const held of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
      expect(press(cell('Thursday 12:00'), 'ArrowLeft', held).defaultPrevented).toBe(false);
      expect(press(one('tab', 'Around the clock'), 'ArrowRight', held).defaultPrevented).toBe(false);
    }
    expect(pickedHour()).toContain('Thursday 12:00');
    expect(one('tab', 'Around the clock').getAttribute('aria-selected')).toBe('true');
  });

  it('places the week again when it rolls over', () => {
    vi.useFakeTimers();
    let clock = new Date('2026-12-20T16:59:30Z'); // Sunday 23:59 in Bangkok
    show({ jobs: [job('A', [monthly('x', '0 9 21 12 *')])], now: () => clock });
    expect(text(cell('Monday 09:00'))).toBe('');
    clock = new Date('2026-12-20T17:00:30Z');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(text(cell('Monday 09:00'))).toBe('1');
    expect(pickedHour()).toContain('Monday 00:00');
  });

  it('labels up to 4 runs and only names more than 4 in the accessible text', () => {
    show({ jobs: [job('Four', [at('x', '*/15 12 * * 4')]), job('Six', [at('y', '*/10 12 * * 4')])] });
    const rows = all('li');
    const row = (name: string) => rows.find((li) => text(li).includes(name))!;
    expect(text(row('Four'))).toContain('12:0012:1512:3012:45');
    expect(text(row('Six'))).not.toMatch(/12:\d\d/);
    expect(nameOf(one('img', 'Runs at'))).toBe('Runs at 12:00, 12:10, 12:20, 12:30, 12:40, 12:50');
  });

  it.each([
    [43, [':00', ':15', ':30']],
    [45, [':00', ':15', ':30']],
    [48, [':00', ':15', ':30']],
    [1, [':15', ':30', ':45']],
    [22, [':00', ':15', ':30', ':45']],
    [38, [':00', ':15', ':30', ':45']],
  ])('leaves out the label of a quarter that is close to now (minute %i)', (minute, labels) => {
    show({ jobs: [job('A', [thu12])], now: () => new Date(+NOW + minute * 60_000) });
    const scale = root.querySelector('.ch-scale')!;
    expect([...scale.querySelectorAll('span span')].map(text)).toEqual(labels);
    expect(text(scale.querySelector('b'))).toBe('now');
    click(cell('Thursday 13:00'));
    show({ jobs: [job('A', [at('x', '0 13 * * 4')])] });
    expect(root.querySelectorAll('.ch-scale span span')).toHaveLength(4);
  });

  it('animates the ASCII behind the grid, but not when the system asks for reduced motion', () => {
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    const context = new Proxy({}, { get: () => () => {}, set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    const reduce = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
    const ofCanvas = () => frame.mock.calls.filter(([run]) => run.name === 'loop').length;
    show({ jobs: [job('A', [thu12])] });
    expect(ofCanvas()).toBe(1);
    act(() => render(null, root));
    frame.mockClear();
    reduce.mockReturnValue({ matches: true } as MediaQueryList);
    show();
    expect(root.querySelector('canvas')).not.toBeNull();
    expect(ofCanvas()).toBe(0);
    vi.restoreAllMocks();
  });

  it('opens a workflow from the picked hour and from a tab', () => {
    show({ jobs: [job('Hourly', [thu12]), job('Constant', [always])] });
    click(one('button', 'Open Hourly'));
    click(one('button', 'Constant'));
    expect(vi.mocked(props.onOpen).mock.calls).toEqual([['id-Hourly'], ['id-Constant']]);
  });

  it('moves to the right hour when the zone arrives after the first render', () => {
    show({ jobs: [job('A', [thu12])], timeZone: 'UTC' });
    expect(pickedHour()).toBe('Thursday 05:00 1 workflow');
    show({ timeZone: BKK });
    expect(pickedHour()).toBe('Thursday 12:00 1 workflow');
  });

  it('keeps the picked hour when new jobs arrive', () => {
    show({ jobs: [job('A', [thu9])] });
    click(cell('Thursday 09:00'));
    show({ jobs: [job('A', [thu9]), job('B', [thu9])] });
    expect(pickedHour()).toBe('Thursday 09:00 2 workflows');
  });

  it('follows the clock every minute and stops on unmount', () => {
    vi.useFakeTimers();
    let clock = new Date('2026-12-17T05:59:30Z');
    const now = vi.fn(() => clock);
    show({ jobs: [job('A', [thu12])], now });
    expect(page()).toContain('Go to now, Thu 12:59');
    clock = new Date('2026-12-17T06:00:30Z');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(page()).toContain('Go to now, Thu 13:00');
    expect(pickedHour()).toBe('Thursday 13:00 Free');
    act(() => render(null, root));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('SchedulesView: tabs under the picked hour', () => {
  it('lists monthly and other repeats under Monthly', () => {
    show({
      jobs: [
        job('Close books', [monthly('Monthly, day 1 at 07:00', '0 7 1 * *')]),
        job('Pay', [other]),
        job('Leap', [monthly('Cron 0 0 29 2 *', '0 0 29 2 *')]),
        job('Never', [monthly('Cron 0 0 30 2 *', '0 0 30 2 *')]),
      ],
    });
    expect(text(one('tab', 'Monthly'))).toBe('Monthly 4');
    click(one('tab', 'Monthly'));
    const panel = text(one('tabpanel'));
    expect(panel).toContain('Monthly, day 1 at 07:00');
    expect(panel).toContain('Next run Fri 1 Jan, 07:00');
    expect(panel).toContain('Next run Tue 29 Feb 2028, 00:00');
    expect(panel).toContain('No upcoming run');
    expect(panel).toMatch(/Other repeats.*Pay.*Every 2 weeks, Fri at 17:00/);
    expect(one('heading', 'Other repeats')).toBeTruthy();
  });

  it('does not promise a run of a switched off workflow', () => {
    show({
      jobs: [
        job('Rent', [monthly('Monthly, day 1 at 07:00', '0 7 1 * *')], { active: false }),
        job('Never', [monthly('x', '0 0 30 2 *')], { active: false }),
        job('Ping', [always], { active: false }),
      ],
    });
    expect(text(one('tabpanel'))).toContain('When switched on, these run in every hour. Not counted in the grid.');
    click(one('tab', 'Monthly'));
    expect(text(one('tabpanel'))).toContain('Next run when switched on: Fri 1 Jan, 07:00');
    expect(text(one('tabpanel'))).toContain('No upcoming run');
  });

  it('adds the year only when the next run is more than 11 months away', () => {
    show({
      jobs: [
        job('Nov', [monthly('a', '0 8 10 11 *')]),
        job('Dec', [monthly('b', '0 8 1 12 *')]),
      ],
    });
    click(one('tab', 'Monthly'));
    expect(page()).toContain('Next run Wed 10 Nov, 08:00');
    expect(page()).toContain('Next run Wed 1 Dec 2027, 08:00');
  });

  it('moves on to the following run once a run has passed, without placing the week again', () => {
    vi.useFakeTimers();
    let clock = NOW;
    show({ jobs: [job('A', [monthly('x', '30 12 17 * *')])], now: () => clock });
    click(one('tab', 'Monthly'));
    expect(page()).toContain('Next run Thu 17 Dec, 12:30');
    vi.mocked(placeWeek).mockClear();
    clock = new Date('2026-12-17T05:30:00Z');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(page()).toContain('Next run Sun 17 Jan, 12:30');
    expect(placeWeek).not.toHaveBeenCalled();
  });

  it('tells workflows with the same name apart by their folder', () => {
    show({
      folders: [folder('ops', 'Ops'), folder('day', 'Daily', 'ops')],
      jobs: [
        job('Sync', [always], { id: '1', folderId: 'day' }),
        job('Sync', [always], { id: '2' }),
        job('Other', [always], { folderId: 'ops' }),
      ],
    });
    expect(byRole('switch').map(nameOf)).toEqual(['Run Other', 'Run Sync (Ops / Daily)', 'Run Sync (Unassigned)']);
    expect(byRole('img').map(nameOf)).toEqual(['Folder: Ops', 'Folder: Ops / Daily', 'Folder: Unassigned']);
    expect(one('button', 'Sync (Unassigned)')).toBeTruthy();
  });

  it('ends the label with the zone when it is not the shown one', () => {
    show({
      jobs: [
        job('Tokyo', [monthly('Monthly, day 1 at 07:00', '0 7 1 * *')], { timeZone: 'Asia/Tokyo' }),
        job('Lost', [thu9], { timeZone: 'Mars/Base' }),
      ],
    });
    click(one('tab', 'Monthly'));
    expect(page()).toContain('Monthly, day 1 at 07:00 (Asia/Tokyo)');
    expect(page()).toContain('Next run Fri 1 Jan, 05:00'); // the shown zone
    click(one('tab', 'Needs a look'));
    expect(text(one('tabpanel'))).toMatch(/Cannot use time zone: Mars\/Base$/); // not named twice
  });

  it('always shows the first two tabs, with a text when they are empty', () => {
    show({ jobs: [job('A', [thu9])] });
    expect(byRole('tab').map(text)).toEqual(['Around the clock 0', 'Monthly 0']);
    expect(text(one('tabpanel'))).toBe('No workflow runs around the clock.');
    click(one('tab', 'Monthly'));
    expect(text(one('tabpanel'))).toBe('No monthly schedules.');
  });

  it('shows Needs a look only when there is something', () => {
    show({ jobs: [job('A', [always]), job('B', [broken])] });
    click(one('tab', 'Needs a look'));
    expect(text(one('tab', 'Needs a look'))).toBe('Needs a look 1');
    expect(text(one('tabpanel'))).toContain('The time is set by an expression');
    show({ jobs: [job('A', [always])] });
    expect(byRole('tab', 'Needs a look')).toEqual([]);
    expect(one('tab', 'Around the clock').getAttribute('aria-selected')).toBe('true');
    show({ jobs: [job('A', [always]), job('B', [broken])] }); // it does not jump back
    expect(one('tab', 'Around the clock').getAttribute('aria-selected')).toBe('true');
  });

  it('moves between tabs with the left and right arrow keys', () => {
    show({ jobs: [job('A', [always]), job('B', [broken])] });
    const chosen = () => byRole('tab').filter((t) => t.getAttribute('aria-selected') === 'true');
    press(one('tab', 'Around the clock'), 'ArrowRight');
    expect(chosen()).toEqual([one('tab', 'Monthly')]);
    expect(root.activeElement).toBe(one('tab', 'Monthly'));
    press(one('tab', 'Monthly'), 'ArrowLeft');
    press(one('tab', 'Around the clock'), 'ArrowLeft');
    expect(chosen()).toEqual([one('tab', 'Needs a look')]);
    expect(root.activeElement).toBe(one('tab', 'Needs a look'));
    expect(byRole('tab').map((t) => t.tabIndex)).toEqual([-1, -1, 0]);
    const panel = one('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(one('tab', 'Needs a look').id);
    expect(one('tab', 'Needs a look').getAttribute('aria-controls')).toBe(panel.id);
  });
});

describe('SchedulesView: filters', () => {
  const folders = [folder('ops', 'Ops'), folder('day', 'Daily', 'ops'), folder('unassigned', 'Tricky')];

  it('limits the week to the scope and by name, and names the scope', () => {
    const jobs = [
      job('Root', [thu12], { folderId: 'ops' }),
      job('Nested', [thu12], { folderId: 'day' }),
      job('รายงานยอดขาย', [thu12]),
      job('Loose', [thu9, broken]),
    ];
    show({ folders, jobs });
    const switches = () => byRole('switch').map(nameOf);
    expect(text(root.querySelector('.ch-scope'))).toBe('All folders');
    expect(byRole('button', 'Clear')).toEqual([]);
    expect(root.querySelector('select')).toBeNull();
    show({ scope: scoped('Ops', ['id-Root', 'id-Nested']) });
    expect(text(root.querySelector('.ch-scope'))).toBe('OpsClear');
    expect(switches()).toEqual(['Run Nested', 'Run Root']);
    expect(text(cell('Thursday 12:00'))).toBe('2');
    show({ scope: scoped('Unassigned', ['id-รายงานยอดขาย', 'id-Loose']) });
    expect(switches()).toEqual(['Run รายงานยอดขาย']);
    expect(text(one('tab', 'Needs a look'))).toBe('Needs a look 1');
    search(' ยอดขาย ');
    expect(text(cell('Thursday 09:00'))).toBe('');
    expect(switches()).toEqual(['Run รายงานยอดขาย']);
    show({ scope: undefined });
    search('LOOSE');
    expect(pickedHour()).toBe('Thursday 09:00 1 workflow'); // moved to its next run
    search('nothing like this');
    expect(text(one('status'))).toBe('No schedule matches this search.');
    expect(byRole('grid')).toEqual([]);
  });

  it('clears the scope with its button', () => {
    const scope = scoped('Ops / Daily', []);
    show({ folders, jobs: [job('A', [thu12])], scope });
    click(one('button', 'Clear the folder scope Ops / Daily'));
    expect(scope.clear).toHaveBeenCalledOnce();
  });

  it('says why the week is empty', () => {
    const jobs = [job('A', [thu12], { active: false }), job('B', [thu9], { active: false }), job('C', [thu9])];
    show({ jobs, scope: scoped('Sales', ['id-A', 'id-B']) });
    expect(text(one('status'))).toBe('All 2 schedules in Sales are switched off.');
    search('b');
    expect(text(one('status'))).toBe('All 2 schedules in Sales are switched off.'); // counted without the search
    expect(pickedHour()).toBe('Thursday 09:00 Free, 1 switched off');
    show({ scope: scoped('Sales', ['id-A']) });
    search('');
    expect(text(one('status'))).toBe('The one schedule in Sales is switched off.');
    show({ scope: scoped('Empty', []) });
    expect(text(one('status'))).toBe('No schedule in Empty.');
    show({ scope: scoped('Archived', [], { hidesArchived: true }) });
    expect(text(one('status'))).toBe('No schedule in Archived. Archived workflows are not shown here.');
  });

  it('finds a switched off workflow', () => {
    show({ jobs: [job('Report', [at('x', '0 9 * * 1')], { active: false }), job('A', [thu12])] });
    search('report');
    expect(pickedHour()).toBe('Monday 09:00 Free, 1 switched off');
    expect(one('switch', 'Run Report').getAttribute('aria-checked')).toBe('false');
    expect(text(cell('Monday 09:00'))).toBe('');
  });

  it('prefers the next hour with a switched on match', () => {
    show({
      jobs: [job('Report off', [at('x', '0 15 * * 4')], { active: false }), job('Report on', [at('y', '0 9 * * 2')])],
    });
    search('report');
    expect(pickedHour()).toContain('Tuesday 09:00');
  });

  it('returns to the hour from before the filter', () => {
    vi.useFakeTimers();
    let clock = NOW;
    show({ jobs: [job('Report', [at('x', '0 9 * * 1')]), job('A', [thu12])], now: () => clock });
    search('report');
    expect(pickedHour()).toContain('Monday 09:00');
    search('');
    expect(pickedHour()).toContain('Thursday 12:00');
    clock = new Date('2026-12-17T06:00:00Z');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(pickedHour()).toContain('Thursday 13:00'); // still follows the clock
    click(cell('Friday 20:00'));
    search('report');
    expect(pickedHour()).toContain('Monday 09:00');
    search('');
    expect(pickedHour()).toContain('Friday 20:00');
  });

  it('keeps an hour picked while a filter is on', () => {
    show({ jobs: [job('Report', [at('x', '0 9 * * 1')])] });
    search('report');
    click(cell('Wednesday 03:00'));
    expect(pickedHour()).toContain('Wednesday 03:00');
    search('');
    expect(pickedHour()).toContain('Wednesday 03:00');
  });

  it('does not place the week again', () => {
    show({ folders, jobs: [job('A', [thu9]), job('B', [thu12], { folderId: 'ops' })] });
    vi.mocked(placeWeek).mockClear();
    search('a');
    show({ scope: scoped('Ops', ['id-B']) });
    expect(placeWeek).not.toHaveBeenCalled();
  });

  it('says what the search field does', () => {
    show();
    const input = root.querySelector('input[type="search"]')!;
    expect(input.getAttribute('aria-label')).toBe('Search workflows');
    expect(input.getAttribute('placeholder')).toBe('Search');
  });

  it('moves the hour only when another scope is picked', () => {
    const jobs = [job('A', [thu12]), job('B', [at('x', '0 15 * * 4')])];
    show({ jobs, scope: scoped('Ops', ['id-B']) });
    expect(pickedHour()).toContain('Thursday 15:00');
    show({ scope: scoped('Ops', ['id-A', 'id-B']) }); // A entered after a refresh
    expect(pickedHour()).toContain('Thursday 15:00');
    show({ scope: undefined });
    expect(pickedHour()).toContain('Thursday 12:00');
  });
});

describe('SchedulesView: switching', () => {
  it('puts the switch back and shows the reason when switching fails', async () => {
    const answer = deferred();
    const onToggle = vi.fn(() => answer.promise);
    show({ jobs: [job('Report', [thu12])], onToggle });
    const toggle = one('switch', 'Run Report');
    toggle.focus();
    click(toggle);
    expect(onToggle).toHaveBeenCalledWith('id-Report');
    expect(toggle.getAttribute('aria-disabled')).toBe('true');
    expect(toggle.hasAttribute('disabled')).toBe(false);
    expect(toggle.getAttribute('aria-checked')).toBe('true'); // not ahead of the answer
    click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
    await act(async () => answer.reject(new Error('You may not change this workflow.')));
    expect(text(one('alert'))).toContain('Report');
    expect(text(one('alert'))).toContain('You may not change this workflow.');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.hasAttribute('aria-disabled')).toBe(false);
    expect(root.activeElement).toBe(toggle);
  });

  it('clears the message on the next switch and then follows the jobs', async () => {
    const onToggle = vi.fn<(id: string) => Promise<void>>().mockRejectedValueOnce(new Error('No.')).mockResolvedValue();
    show({ jobs: [job('A', [always])], onToggle });
    await act(async () => one('switch', 'Run A').click());
    expect(one('tabpanel').contains(one('alert'))).toBe(true);
    await act(async () => one('switch', 'Run A').click());
    expect(byRole('alert')).toEqual([]);
    show({ jobs: [job('A', [always], { active: false })] });
    expect(one('switch', 'Run A').getAttribute('aria-checked')).toBe('false');
  });

  it('keeps two quick switches apart and shows both reasons', async () => {
    const answers: Record<string, ReturnType<typeof deferred>> = { 'id-A': deferred(), 'id-B': deferred() };
    show({ jobs: [job('A', [thu12]), job('B', [thu12])], onToggle: (id) => answers[id]!.promise });
    click(one('switch', 'Run A'));
    click(one('switch', 'Run B'));
    await act(async () => answers['id-A']!.reject(new Error('First reason.')));
    expect(one('switch', 'Run A').hasAttribute('aria-disabled')).toBe(false);
    expect(one('switch', 'Run B').getAttribute('aria-disabled')).toBe('true');
    await act(async () => answers['id-B']!.reject(new Error('Second reason.')));
    expect(text(one('alert'))).toMatch(/First reason\..*Second reason\./);
  });

  it('names the folder in the messages when two workflows share a name', async () => {
    show({
      folders: [folder('ops', 'Ops')],
      jobs: [job('Sync', [thu12], { id: '1', folderId: 'ops' }), job('Sync', [thu12], { id: '2' })],
      onToggle: () => Promise.reject(new Error('No.')),
    });
    await act(async () => byRole('switch').forEach((el) => el.click()));
    const messages = [...one('alert').children].map(text);
    expect(messages).toEqual(['Could not switch off Sync (Ops). No.', 'Could not switch off Sync (Unassigned). No.']);
  });

  it('keeps focus on the same switch when the list comes back in another order', () => {
    const a = job('A', [always]);
    const b = job('B', [always, always]);
    show({ jobs: [a, b] });
    const toggle = one('switch', 'Run A');
    toggle.focus();
    show({ jobs: [{ ...b }, { ...a, active: false }] });
    expect(root.activeElement).toBe(one('switch', 'Run A'));
    expect(byRole('switch').map(nameOf)).toEqual(['Run A', 'Run B', 'Run B']);
  });
});

describe('SchedulesView: status', () => {
  it('has one status element that stays, so that a screen reader says its text', () => {
    show({ status: 'loading' });
    const status = one('status');
    expect(text(status)).toBe('Loading schedules...');
    show({ status: 'ready', jobs: [job('A', [thu12])] });
    expect(text(status)).toBe('');
    search('zzz');
    expect(one('status')).toBe(status);
    expect(text(status)).toBe('No schedule matches this search.');
    search('');
    expect(one('status')).toBe(status);
    expect(text(status)).toBe('');
  });

  it('explains an empty instance', () => {
    show();
    expect(page()).toContain(EMPTY);
    expect(byRole('grid')).toEqual([]);
  });

  it('shows a loading text and no grid before the first load', () => {
    show({ status: 'loading' });
    expect(text(one('status'))).toBe('Loading schedules...');
    expect(page()).not.toContain(EMPTY);
    expect(byRole('grid')).toEqual([]);
  });

  it('offers Try again after a failed load', () => {
    show({ status: 'error', error: 'n8n did not answer.' });
    expect(text(one('alert'))).toContain('n8n did not answer.');
    expect(byRole('grid')).toEqual([]);
    expect(page()).not.toContain(EMPTY);
    click(one('button', 'Try again'));
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the page during later loads and when a later load fails', () => {
    show({ jobs: [job('A', [thu9])] });
    const nine = cell('Thursday 09:00');
    click(nine);
    nine.focus();
    show({ status: 'loading' });
    expect(pickedHour()).toContain('Thursday 09:00');
    expect(root.activeElement).toBe(nine);
    show({ status: 'error', error: 'Connection lost.' });
    expect(root.activeElement).toBe(nine);
    expect(pickedHour()).toContain('Thursday 09:00');
    const message = one('alert');
    expect(text(message)).toContain('Connection lost.');
    expect(message.compareDocumentPosition(one('grid')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    one('button', 'Try again').focus();
    click(one('button', 'Try again'));
    show({ status: 'loading', error: null });
    expect(byRole('alert')).toEqual([]);
    expect(props.onRetry).toHaveBeenCalledTimes(1); // which puts focus on the picked tab of the window
  });
});
