# Command Hub: Schedules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Command Hub page inside n8n that shows every scheduled workflow on a 7 by 24 week grid.

**Architecture:** The browser reads trigger nodes from n8n's own list endpoint, 100 workflows per request, and turns them into rules, then into a placed week. The page is a Preact view in its own Shadow Root, laid over the area right of n8n's sidebar. The Folder Service does not change.

**Tech Stack:** Preact, TypeScript, Vite (IIFE), Vitest with happy-dom, and one new dependency: `croner@11.1.0` (MIT, no dependencies, 12.5 KB gzipped) for cron and time zones.

**Spec:** [docs/specs/command-hub.md](../../specs/command-hub.md)

## Base

Branch `feat/command-hub` from `71e29ee`, which holds the Folder Modal rework this plan builds on.

## Global Constraints

- n8n 2.0.0 and newer, and 3.x. No licensed endpoints.
- Works offline and over plain HTTP: no remote fonts, no `crypto.subtle`.
- One bundle, `plugin.js` (ADR-0004). New code lives in `packages/frontend/src/hub/`.
- Never change, move or hide a node that Vue owns. The sidebar entry is an added sibling.
- Interface text is English. Days are Monday = 0 in our code; n8n and cron use Sunday = 0.
- The repository is public: no real workflow names, hosts or addresses in code, tests or commits.
- Run tests with `pnpm --filter @n8n-fm/frontend test` and types with `pnpm typecheck`. Tests are `.ts`, so build elements with `h()`.

## Facts checked against n8n

Read from the source of 2.0.0, 2.44.7, 2.50.12, 3.5.6 and 3.6.4, or run inside the 2.44.7 and 3.5.6 images. Not yet tried on a signed-in instance; Task 1 does that.

- `GET /rest/workflows?select=["id","nodes"]` returns nodes for up to 100 workflows per page. This replaces the one request per workflow assumed earlier.
- Those nodes are the **draft**. The published nodes are only in `GET /rest/workflows/:id`, as `activeVersion.nodes`. They differ when `versionId !== activeVersionId`.
- `settings` can be selected only on 3.x, but the plain list that the plugin already loads includes it on every version. `settings.timezone` may be missing or `"DEFAULT"`; both mean the instance's.
- `GET /rest/settings` gives the instance's `timezone` to a signed-in user.
- `POST /rest/workflows/:id/activate` accepts an earlier `versionId` on 2.0.0, 2.44.7 and 3.5.6. It answers 404 `Version not found` when that version has been removed from the history.
- n8n fills in missing trigger values before it computes the time, so a missing minute is 0. It randomises only the second.
- n8n accepts cron text that croner rejects by default, such as `0/15 9 * * *`. `sloppyRanges: true` makes croner accept it with the same run times.
- n8n 2.x still runs the old `n8n-nodes-base.cron` and `n8n-nodes-base.interval` nodes. 3.5.6 no longer has them.
- n8n listens for canvas shortcuts on `document`. It skips them when focus is inside `.ignore-key-press-canvas`, but it does not notice focus moving within one Shadow Root.
- For repeats that cron cannot express, n8n decides at run time from stored state that the list does not return.

## Review Focus

- The hub is open over the editor and the user types or presses Backspace: nothing on the canvas changes (Task 5).
- A workflow with unpublished edits is switched off and on again: the version that ran before runs again, not the edits (Task 5).
- A workflow edited but not republished: the page shows the published time, not the draft (Task 1).
- A workflow in another time zone, whose run lands on another day: the right day and hour (Task 3).
- A trigger whose time is an expression, or broken cron text: listed under Needs a look while the rest of the page works (Tasks 2 and 3).
- Switching two workflows quickly, or without permission: each switch ends on the real state, and a failure shows its reason (Tasks 4 and 5).

## Files

| File (under `packages/`) | Job |
| :--- | :--- |
| `shared/src/types.ts` | Two optional fields on `WorkflowSummary` |
| `frontend/src/host/n8n-client.ts` | Read trigger nodes and the instance time zone |
| `frontend/src/hub/schedule-rules.ts` | Trigger node to rules |
| `frontend/src/hub/week.ts` | Rules to a placed week |
| `frontend/src/hub/SchedulesView.tsx`, `WeekGrid.tsx`, `HourDetail.tsx`, `AsciiGlyphCanvas.tsx`, `hub.css` | The page |
| `frontend/src/hub/host-layout.ts` | Sidebar entry, page position, theme |
| `frontend/src/hub/command-hub.tsx` | Open, close, load, contain errors |
| `frontend/src/host/lifecycle.ts` | Create the hub and pass events to it |

---

### Task 1: Read triggers from n8n

**Files:** Modify `shared/src/types.ts`, `frontend/src/host/n8n-client.ts`. Test `frontend/test/n8n-triggers.test.ts`.

**Produces:**

```ts
// WorkflowSummary gains:
activeVersionId?: string | null;
timezone?: string; // undefined when missing or "DEFAULT"

export interface TriggerNode {
  id: string; name: string; type: string; disabled?: boolean;
  parameters: Record<string, unknown>;
}
export interface WorkflowTriggers { workflowId: string; nodes: TriggerNode[] | null } // null: could not be loaded

N8nRestClient.listTriggers(workflows: WorkflowSummary[]): Promise<WorkflowTriggers[]>
N8nRestClient.activateVersion(workflowId: string, versionId: string): Promise<void> // no fallback: a 404 is an error
N8nRestClient.getInstanceTimezone(): Promise<string> // falls back to the browser's zone
```

- [ ] **Step 1: Check the assumption on a real instance.** Start the dev stack and ask the user to sign in at `http://localhost:8088`. Save one workflow with a Schedule Trigger at 09:00, publish it, change the draft to 10:00 and do not publish. Give a second workflow its own time zone in its settings. Then run this in the page:

```js
const h = { 'browser-id': localStorage['n8n-browserId'] };
const get = (u) => fetch(u, { headers: h }).then((r) => r.json());
const list = await get('/rest/workflows?take=100&skip=0&select=' + encodeURIComponent('["id","nodes","versionId","activeVersionId"]'));
const one = await get('/rest/workflows/' + list.data.find((w) => w.activeVersionId && w.versionId !== w.activeVersionId).id);
const plain = await get('/rest/workflows?take=100&skip=0');
console.log(list.data.find((w) => w.id === (one.data ?? one).id).nodes, (one.data ?? one).activeVersion.nodes);
console.log((await get('/rest/settings')).data.timezone, plain.data.map((w) => w.settings?.timezone));
```

Expected: the list shows 10, `activeVersion` shows 9, and the last line shows the instance's zone and the second workflow's own zone. If any is missing, stop and revise this plan.

- [ ] **Step 2: Write the failing tests** with a stubbed `fetch`:

```ts
it('asks for nodes 100 at a time and never once per workflow', async () => {
  // 150 workflows, none with a draft that differs
  expect(calls).toHaveLength(2);
  expect(JSON.parse(new URL(calls[0], 'http://x').searchParams.get('select')!)).toEqual(['id', 'nodes']);
  expect(result).toHaveLength(150);
});
it('uses the published nodes when the draft differs', async () => {
  // active, versionId 'v2', activeVersionId 'v1'; draft hour 10, published hour 9
  expect(hourOf(result[0])).toBe(9);
});
it('uses the draft of a switched off workflow without a second request', ...);
it('returns nodes: null when the published version cannot be loaded', ...); // detail request answers 500
it('throws when the list has no nodes field', ...); // an n8n that stops supporting it
it('keeps only trigger nodes', ...); // drops 'n8n-nodes-base.set', keeps 'n8n-nodes-base.cron' and '.interval'
it('reads the workflow time zone and treats DEFAULT as none', ...);
it('activates exactly the version it was given, and fails when n8n answers 404', ...); // never a PATCH { active: true }
```

- [ ] **Step 3: Run them.** Expected: FAIL, `listTriggers is not a function`.
- [ ] **Step 4: Implement.** Skip archived workflows. Keep nodes whose type ends in `trigger` (any case) or is one of `n8n-nodes-base.webhook`, `n8n-nodes-base.cron` and `n8n-nodes-base.interval`, so slice 2 can reuse the result and the rest of each workflow is released at once. Load differing published versions at most 5 at a time. Share the paging loop with `listWorkflows`.
- [ ] **Step 5: Run tests and types.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(frontend): read trigger nodes from the workflow list`

---

### Task 2: Turn triggers into rules

**Files:** Create `frontend/src/hub/schedule-rules.ts`. Modify `frontend/package.json` (`croner`). Test `frontend/test/schedule-rules.test.ts`.

**Consumes:** `TriggerNode`. **Produces:**

```ts
export type ScheduleRule =
  | { repeat: 'weekly' | 'monthly'; label: string; cron: string }
  | { repeat: 'always' | 'other'; label: string }
  | { repeat: 'unreadable'; label: string }; // label is the reason

export function readScheduleRules(nodes: TriggerNode[]): ScheduleRule[]
export function parseCron(text: string, timeZone?: string): Cron // the only place that calls new Cron(...)
```

- [ ] **Step 1: Write the failing test** as one table. Inputs are `parameters` of `n8n-nodes-base.scheduleTrigger`. The default values come from running n8n's own code.

| Interval (`rule.interval[0]`) | repeat | cron | label |
| :--- | :--- | :--- | :--- |
| no `rule` at all | weekly | `0 0 0 * * *` | `Every day at 00:00` |
| `{}` | weekly | `0 0 0 * * *` | `Every day at 00:00` |
| `{triggerAtHour:9}` | weekly | `0 0 9 * * *` | `Every day at 09:00` |
| `{triggerAtHour:9,triggerAtMinute:30}` | weekly | `0 30 9 * * *` | `Every day at 09:30` |
| `{daysInterval:3,triggerAtHour:9}` | other | | `Every 3 days at 09:00` |
| `{field:'weeks',triggerAtDay:[1,3],triggerAtHour:8}` | weekly | `0 0 8 * * 1,3` | `Mon, Wed at 08:00` |
| `{field:'weeks'}` | weekly | `0 0 0 * * 0` | `Sun at 00:00` |
| `{field:'weeks',triggerAtDay:[],triggerAtHour:8}` | weekly | `0 0 8 * * *` | `Every day at 08:00` |
| `{field:'weeks',weeksInterval:2,triggerAtDay:[5],triggerAtHour:17}` | other | | `Every 2 weeks, Fri at 17:00` |
| `{field:'months',triggerAtHour:7}` | monthly | `0 0 7 1 */1 *` | `Monthly, day 1 at 07:00` |
| `{field:'months',monthsInterval:3,triggerAtHour:7}` | monthly | `0 0 7 1 */3 *` | `Every 3 months, day 1 at 07:00` |
| `{field:'months',monthsInterval:5,triggerAtHour:7}` | other | | `Every 5 months, day 1 at 07:00` |
| `{field:'hours'}` | always | | `Every hour at :00` |
| `{field:'hours',hoursInterval:2}` | weekly | `0 0 */2 * * *` | `Every 2 hours at :00` |
| `{field:'hours',hoursInterval:5}` | other | | `Every 5 hours` |
| `{field:'minutes'}` | always | | `Every 5 minutes` |
| `{field:'minutes',minutesInterval:50}` | always | | `Every 50 minutes` |
| `{field:'seconds'}` | always | | `Every 30 seconds` |
| `{field:'cronExpression',expression:'0 6 * * 1-5'}` | weekly | `0 6 * * 1-5` | `Cron 0 6 * * 1-5` |
| `{field:'cronExpression',expression:'*/5 * * * *'}` | always | | `Cron */5 * * * *` |
| `{field:'cronExpression',expression:'0 6 1 * *'}` | monthly | `0 6 1 * *` | `Cron 0 6 1 * *` |
| `{field:'cronExpression',expression:'99 * * * *'}` | unreadable | | `Cannot read cron text: 99 * * * *` |
| `{field:'cronExpression',expression:'0/15 9 * * *'}` | weekly | `0/15 9 * * *` | `Cron 0/15 9 * * *` |
| `{field:'cronExpression',expression:'0 9 ? * 1-5'}` | weekly | `0 9 ? * 1-5` | `Cron 0 9 ? * 1-5` |
| `{field:'cronExpression',expression:'@monthly'}` | monthly | `0 0 1 * *` | `Cron @monthly` |
| `{field:'cronExpression',expression:'@weekdays'}` | weekly | `0 0 * * 1-5` | `Cron @weekdays` |
| `{field:'cronExpression',expression:'={{ $json.x }}'}` | unreadable | | `The time is set by an expression` |
| `{triggerAtHour:'={{ 9 }}'}` | unreadable | | `The time is set by an expression` |

The old nodes of n8n 2.x, from `triggerTimes.item[0]` of `n8n-nodes-base.cron` and the parameters of `n8n-nodes-base.interval`:

| Parameters | repeat | cron | label |
| :--- | :--- | :--- | :--- |
| cron `{}` | weekly | `0 0 14 * * *` | `Every day at 14:00` |
| cron `{mode:'everyWeek',hour:9}` | weekly | `0 0 9 * * 1` | `Mon at 09:00` |
| cron `{mode:'everyMonth',hour:9}` | monthly | `0 0 9 1 * *` | `Monthly, day 1 at 09:00` |
| cron `{mode:'everyMinute'}` | always | | `Every minute` |
| cron `{mode:'everyHour'}` | always | | `Every hour at :00` |
| cron `{mode:'everyX',unit:'minutes',value:10}` | always | | `Every 10 minutes` |
| cron `{mode:'everyX'}` | other | | `Every 2 hours` |
| cron `{mode:'custom',cronExpression:'0 6 * * 1-5'}` | weekly | `0 6 * * 1-5` | `Cron 0 6 * * 1-5` |
| interval `{}` | always | | `Every 1 second` |
| interval `{interval:3,unit:'hours'}` | other | | `Every 3 hours` |

The old Cron node picks a random minute for "every X hours", and the Interval node counts from activation. Both are `other`, because no fixed time is known.

Also: a trigger with two intervals gives two rules; a disabled node gives none; a `webhook` node gives none.

- [ ] **Step 2: Run it.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `parseCron` uses `{ paused: true, sloppyRanges: true, timezone }` and throws when croner cannot read the text. First replace the presets `@yearly`, `@annually`, `@monthly`, `@weekly`, `@daily`, `@hourly`, `@minutely`, `@weekdays` and `@weekends` with their five fields. To classify, read `?` and `*/1` as `*`: `always` when hour, day, month and weekday are all `*`, `monthly` when day of month or month is not `*`, otherwise `weekly`.
Mark the limit: `// ponytail: on n8n 2.x, "0 9 */1 * 1-5" runs on weekdays only, croner says every day. Rewrite full-range fields to * if anybody writes cron like that`.
- [ ] **Step 4: Run tests and types.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(frontend): read n8n schedule triggers as rules`

---

### Task 3: Place rules on a week

**Files:** Create `frontend/src/hub/week.ts`. Test `frontend/test/week.test.ts`.

**Consumes:** `WorkflowTriggers`, `readScheduleRules`, `parseCron`. **Produces:**

```ts
export interface ScheduleJob {
  id: string; name: string; active: boolean; folderId: string | null;
  timeZone: string; rules: ScheduleRule[];
}
export interface ListedJob { job: ScheduleJob; label: string; next: Date | null }
export interface PlacedWeek {
  start: Date;                  // Monday 00:00 in the shown zone
  cells: ScheduleJob[][][];     // [day][hour], each job at most once, switched off ones included
  always: ListedJob[]; monthly: ListedJob[]; other: ListedJob[]; unreadable: ListedJob[];
}
export function buildJobs(
  workflows: WorkflowSummary[], triggers: WorkflowTriggers[],
  assignments: WorkflowAssignment[], instanceZone: string
): ScheduleJob[]
export function placeWeek(jobs: ScheduleJob[], now: Date, timeZone: string): PlacedWeek
export function minutesInHour(job: ScheduleJob, week: PlacedWeek, day: number, hour: number): number[]
export function zonedNow(now: Date, timeZone: string): { day: number; hour: number; minute: number }
```

- [ ] **Step 1: Write the failing tests.** `now` is `2026-12-17T05:00:00Z` (a Thursday) and the shown zone is `Asia/Bangkok`. These values come from a trial run with croner:

| Rule and its zone | Expected |
| :--- | :--- |
| any | `start` is `2026-12-13T17:00:00.000Z`, also when `now` is exactly that instant |
| `0 0 9 * * *`, Bangkok | hour 9 on all 7 days |
| `0 6 * * 1-5`, UTC | hour 13, days 0 to 4 |
| `0 22 * * 0`, UTC | one cell: day 0, hour 5 |
| `30 9 * * *`, `Asia/Kolkata` | hour 11 on all 7 days, `minutesInHour` is `[0]` |
| `0 0 */2 * * *`, Bangkok | 84 cells |
| `*/10 8-18 * * 1-5`, Bangkok | 55 cells, minutes `[0,10,20,30,40,50]`, not in `always` |
| `* 0-23 * * *`, Bangkok | no cells, in `always` |
| `0/15 9 * * *`, Bangkok | hour 9 on all 7 days, minutes `[0,15,30,45]` |
| monthly `0 0 7 1 */1 *`, Bangkok | no cells, in `monthly` with next `2027-01-01T00:00:00.000Z` |
| monthly `0 0 7 17 */1 *`, Bangkok | day 3, hour 7, and also in `monthly` |
| `0 9 * * 1#5` as `weekly`, Bangkok | no cells, so listed in `monthly` with its next run |

The last row is the safety net: a rule with a cron text that places nothing this week always goes to `monthly`, whatever its `repeat` says. Nothing may disappear because the text was classified wrongly.

Also: two rules of one job in the same hour give one entry with both minutes; a job with a daily and a monthly rule appears in both places; a job with no rules appears nowhere.

`buildJobs`: `nodes: null` gives one unreadable rule labelled `The published version could not be loaded`; `folderId` comes from the assignment, or is null; `timeZone` is the workflow's own, or else the instance's; workflows that are archived or have no schedule are left out.

- [ ] **Step 2: Run them.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** This is the one algorithm the tests do not settle. Walk each rule hour by hour, not run by run, so a rule that runs every second costs at most 168 steps:

```ts
// After a hit, continue from the start of the next hour in the shown zone.
from = new Date(Math.floor(+hit / 60_000) * 60_000 + (60 - zoned.minute) * 60_000 - 1000);
```

Week start is the next run of `0 0 * * 1` in the shown zone, counted from 7 days before `now`. Use one cached `Intl.DateTimeFormat` per zone. A rule with 168 hits moves to `always`.
Mark the limit: `// ponytail: cells are start + n hours, off by one hour after a clock change in that week`.

- [ ] **Step 4: Check speed in a test:** 300 daily jobs place in under 1 second. The trial took 58 ms for 100.
- [ ] **Step 5: Run tests and types.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(frontend): place schedules on the current week`

---

### Task 4: The Schedules page

**Files:** Create `frontend/src/hub/SchedulesView.tsx`, `WeekGrid.tsx`, `HourDetail.tsx`, `AsciiGlyphCanvas.tsx`, `hub.css`. Test `frontend/test/schedules-view.test.ts`.

**Consumes:** `ScheduleJob`, `placeWeek`, `minutesInHour`, `zonedNow`. **Produces:**

```ts
export interface SchedulesViewProps {
  jobs: ScheduleJob[];
  folders: ManagedFolder[];
  timeZone: string;
  theme: 'dark' | 'light';
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  onToggle(id: string): Promise<void>; // rejects with a readable message
  onOpen(id: string): void;
  onRetry(): void;
  onClose(): void;
  now?: () => Date; // for tests
}
export function SchedulesView(props: SchedulesViewProps): VNode
```

Port `packages/frontend/prototype/VariantI.tsx`, `variant-i.css` and `AsciiGlyphCanvas.tsx`. Keep the layout, sizes, colours, arrow keys, labels and empty texts. Change only this:

- Class prefix `vi-` becomes `ch-`. Theme is `data-theme` on the root element, not on `html`. Drop the `@import` of Google Fonts and the `font-family`; use `font-family: var(--font-family, system-ui, sans-serif)`.
- No tab bar yet: the heading reads **Command Hub**, followed by `Schedules, times in Asia/Bangkok`. Add a close button with the label `Close Command Hub`.
- The mock clock becomes `zonedNow`, refreshed every minute.
- `Around the clock` becomes the first of the tabs under the picked hour: `Around the clock`, `Monthly`, `Needs a look`, each with its count. Monthly rows add `Next run Fri 1 Jan, 07:00`. The second group in Monthly is headed `Other repeats`. When a workflow's zone is not the shown one, its label ends with the zone, as in `Monthly, day 1 at 07:00 (Asia/Tokyo)`.
- Folder dots use the folder's position in the list modulo 6. Unassigned is grey.
- More than 4 runs in an hour: show the dots without their time labels, so the labels do not overlap.
- While a switch is being saved it has `aria-disabled="true"` and ignores clicks. Not `disabled`, because that drops keyboard focus to the n8n page behind.
- Until the user picks an hour, the picked hour is the current one in the shown zone, so it corrects itself when the instance's zone arrives.
- `loading` is shown only before the first successful load. Later loads keep the week, the picked hour and the focus as they are. A later load that fails shows its message above the grid.

- [ ] **Step 1: Write the failing tests** with fixed `now` and zone:

```ts
it('counts switched on workflows per hour', ...);           // 2 on, 1 off at Thu 09: cell text '2'
it('opens on the current hour', ...);                       // heading 'Thursday 12:00'
it('shows switched off workflows in the picked hour', ...); // heading contains '2 workflows, 1 switched off'
it('counts around the clock workflows in the heading', ...);// 'Free, plus 1 around the clock'
it('lists monthly and other repeats under Monthly', ...);   // 'Next run Fri 1 Jan, 07:00' and 'Every 2 weeks, Fri at 17:00'
it('shows Needs a look only when there is something', ...);
it('filters by folder, including Unassigned, and by name', ...); // Thai name found by Thai text
it('puts the switch back and shows the reason when switching fails', async ...); // role="alert" has the message
it('moves to the right hour when the zone arrives after the first render', ...);
it('keeps the picked hour when new jobs arrive', ...);
it('explains an empty instance', ...);                      // 'No schedules yet. Add a Schedule Trigger to a workflow and it shows here.'
it('offers Try again after a failed load', ...);
```

- [ ] **Step 2: Run them.** Expected: FAIL, module not found.
- [ ] **Step 3: Port the components.** Place the week with `useMemo` on jobs, zone and the current hour, not on every minute.
- [ ] **Step 4: Run tests and types.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(frontend): add the Schedules page`

---

### Task 5: Put it into n8n

**Files:** Create `frontend/src/hub/host-layout.ts`, `frontend/src/hub/command-hub.tsx`, `docs/adr/0006-command-hub-page-and-sidebar-entry.md`. Modify `frontend/src/host/lifecycle.ts`, `version-and-anchors.ts`, `CONTEXT.md`, `README.md`. Test `frontend/test/command-hub.test.ts`.

**Produces:**

```ts
// host-layout.ts
export function mountSidebarEntry(opts: { nonce: string; onClick(): void; onHostNavigation(): void }):
  { setCurrent(open: boolean): void; destroy(): void }
export function watchPageArea(onChange: (area: { left: number; top: number }) => void): () => void
export function watchHostTheme(onChange: (theme: 'dark' | 'light') => void): () => void

// command-hub.tsx
export interface CommandHubDeps {
  nonce: string;
  n8nApi: Pick<N8nRestClient, 'listTriggers' | 'getInstanceTimezone'>;
  shared(): Pick<PluginState, 'workflows' | 'folders' | 'assignments' | 'error'>;
  refreshShared(): Promise<void>;
  switchWorkflow(workflow: WorkflowSummary, on: boolean, versionId?: string): Promise<void>; // switches, then waits for a refresh that started afterwards
  openWorkflow(id: string): void;
  onOpenChange(open: boolean): void;
}
export function createCommandHub(deps: CommandHubDeps):
  { toggle(): void; close(): void; isOpen(): boolean; sharedChanged(): void; destroy(): void }
```

Decisions:

- **Entry:** host element `[data-n8n-command-hub-entry]` with its own Shadow Root. Find the child of `#side-menu` that contains `[data-test-id="project-home-menu-item"]` and insert after it; otherwise append to `#side-menu`. At a sidebar width of 64 px or less, show only the icon, with a tooltip. Moving between the overview and the editor rebuilds the sidebar, so check once a second whether the entry is still connected, and add it again if not. That is cheaper than watching every change on the canvas.
- **Page:** host element `[data-n8n-command-hub-host]` on `document.body` with its own Shadow Root and `hub.css`. Position `fixed`, from the right edge and the top of `#sidebar` to the window's edges, or the whole window without a sidebar. `z-index: 100`: above the page, below n8n's own dialogs.
- **Closing:** `Esc`, unless a Folder Modal is open above it; `routeChange`; a click on n8n's own sidebar items, because clicking the current page does not fire `routeChange`.
- **Focus:** the page's heading takes focus on opening. On closing, focus returns to what had it.
- **Keys:** nothing typed in the hub may reach the canvas behind it. Stop `keydown`, `keyup`, `copy`, `cut` and `paste` from leaving the hub's host element, and give the page's root the class `ignore-key-press-canvas` and `tabindex="-1"`. While the hub is open, also stop a `keydown` whose target is `document.body`, because focus can fall back to it. `Esc` and `Alt+H` still work: they listen on `window` in the capture phase.
- **Data:** two separate paths, or they call each other forever. Opening and Try again call `refreshShared()`, then read triggers and the time zone. `sharedChanged()` only reads triggers; it does nothing while the hub is closed or its own `refreshShared()` is running. Lifecycle calls it once after each `refreshData` that succeeded, not from `updateState`. Never read triggers in `refreshData` itself, which runs on every navigation. Ignore an answer that arrives after a newer request or after closing.
- **Switching off and on:** switching a workflow on in n8n publishes its latest draft, so switching off and on could put unfinished edits live. The hub remembers the published version id and nodes of every workflow it has seen switched on, for as long as the browser tab lives. When it switches one off, it also keeps that id and those nodes in `sessionStorage`, so a page reload does not lose them, and it removes the entry once the workflow is on again. After a switch-off it keeps showing those nodes, so the workflow stays in its hour, muted. Switching it on again calls `activateVersion` with that id. If n8n no longer has the version, show `The version that was running is no longer in n8n's history. Open the workflow to publish it.` and change nothing. A workflow that was already off when first seen publishes its draft, as n8n does, and that draft is what the page shows.
- **Refreshing after a switch:** today `refreshData` hands a second caller the refresh that is already running, which may have read the list before the switch. Change it: a call that arrives during a refresh makes it run once more, and resolves after that second run. This also fixes the same fault in the Folder Modal.
- **Errors:** an error boundary around the page. A failure closes the hub and leaves one `console.warn`. It does not set off the Graceful Fallback. `fallback.registerCleanup` gets `destroy`, and both host attributes join the list that the fallback removes.
- **Lifecycle:** `Alt+H` next to `Alt+F`, with the same rule about typing in a field. Compare `e.code === 'KeyH'`, not `e.key`, so it works with a Thai keyboard layout. The shortcut and the entry exist only where `isAuthenticatedAppPath` is true. Opening the hub closes the Folder Modal and hides the Mascot through `setModalOpen(true)`. Opening the Folder Modal closes the hub.

- [ ] **Step 1: Write the failing tests** on a fake `#sidebar` / `#side-menu` / `#content`:

```ts
it('adds one entry after n8n navigation and adds it again when the sidebar is rebuilt', ...);
it('still opens with Alt+H when there is no sidebar', ...);
it('loads triggers on opening, not before', ...);
it('closes on Escape, route change and a click on an n8n sidebar item', ...);
it('ignores a load that finishes after closing', ...);
it('refreshes once and reads triggers once per opening', ...);
it('reads triggers once more after one later shared change', ...);
it('switches the version that ran before back on, not the newer draft', ...); // published v1 at 09, draft v2 at 10: off, still at 09 muted, on sends v1
it('shows the new state when a switch is saved during an older refresh', ...);
it('lets no key or paste inside the hub reach a listener on document', ...); // Backspace, 'd', paste; also with focus on body
it('opens with Alt+H on a Thai layout', ...);  // key 'H' replaced by a Thai letter, code 'KeyH'
it('does nothing on /signin', ...);
it('closes itself and leaves the Folder Modal working when the page throws', ...);
it('leaves no hub element behind after the Graceful Fallback', ...);
it('does not change any existing child of #side-menu or #content', ...); // compare outerHTML of each
```

- [ ] **Step 2: Run them.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all tests, types and `pnpm build`.** Expected: PASS. Compare the gzipped size of `plugin.js` with the base commit; more than 35 KB extra needs a reason.
- [ ] **Step 5: Write the records.** ADR-0006 amends ADR-0004: one sidebar entry is allowed, because the user wants the page one click away; nothing depends on it, and `Alt+H` works without it. In `CONTEXT.md`, add **Command Hub**, and change the Folder Modal entry so it no longer calls the sidebar free. In `README.md`, add the entry and `Alt+H`.
- [ ] **Step 6: Commit** `feat(frontend): open the Command Hub from n8n's sidebar`

---

### Task 6: Check it in n8n

Needs the user to sign in to the dev instance. Create test workflows with invented names only.

- [ ] **Step 1:** On n8n 3.5.6, create: daily 09:00, weekdays by cron, every 5 minutes, monthly on day 1, every 2 weeks, one with another time zone, one with an expression, one switched off, one with a Thai name, one with cron `0/15 9 * * *`, and the published 09:00 / draft 10:00 workflow from Task 1.
- [ ] **Step 2:** Confirm that each appears where the spec says. For the daily and cron ones, compare with the next run that n8n itself shows.
- [ ] **Step 3:** Switch one off and on from the page, and confirm both in n8n. Do the same with the published 09:00 / draft 10:00 workflow: it must stay at 09:00 throughout, and n8n must still show unpublished changes.
- [ ] **Step 4:** In the editor, select a node, open the hub, type `dpn` and press Backspace in the search box, then click an empty part of the page and press Delete. The canvas must be unchanged.
- [ ] **Step 5:** Check both themes, sidebar open and collapsed, window widths 820 and 1920 px, keyboard only, and opening from the editor. Check for console errors.
- [ ] **Step 6:** Repeat steps 2 to 5 on n8n 2.44.7, whose image is already on this machine, and add one workflow with the old Cron node (paste its JSON, since the node picker hides it). Use a separate compose project so the 3.5.6 data is not downgraded. Both stacks use port 8088, so ask the user to stop the 3.5.6 one first:

```powershell
$env:N8N_IMAGE = "n8nio/n8n:2.44.7"
docker compose -p hub-2x -f dev/docker-compose.yml up -d --build
docker compose -p hub-2x -f dev/docker-compose.yml exec n8n n8n --version
Remove-Item Env:N8N_IMAGE
```

Expected: `2.44.7`. Anything else means the wrong image is running.
- [ ] **Step 7:** Ask the user to try it on their own instance with the real number of workflows. Then ask whether the prototype can be deleted.

## Not covered here

Forms and webhooks, and Dashboards, each get a plan after this one works. Known for them already:

- **Forms and webhooks:** base address and path prefixes come from `GET /rest/settings`. Webhook, Form (versions 1 and 2) and Chat build their paths differently.
- **Dashboards:** the migration runner and the server's build script each name `001_init.sql` and must handle more files. The server must accept only `http` and `https` addresses.
