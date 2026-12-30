# Command Hub

Status: design agreed on 2026-12-17. Visual reference: prototype variant I (`pnpm prototype`, then `/?variant=I`).

## Purpose

When the page opens, show at once what runs when, which hours are crowded and which are free.

## Delivery

Three slices, each usable on its own. A tab appears only when its slice is built.

1. **Schedules**: the page itself and the week grid. Runs in the browser only. Plan: [2026-12-17-command-hub-schedules.md](../superpowers/plans/2026-12-17-command-hub-schedules.md)
2. **Forms and webhooks**: reuses the trigger data from slice 1. Spec: [Form & Webhook tab](./form-webhook-tab.md)
3. **Dashboards**: needs new storage in the Folder Service. Spec: [Dashboard tab](./command-hub-dashboard.md)

## Opening the page

> Replaced on 2026-12-18 by [Command Hub as one window](./command-hub-window.md). What follows describes the page as merged on 2026-12-17.

- A **Command Hub** entry in n8n's left sidebar, below n8n's own navigation. When the sidebar is collapsed, only the icon shows.
- `Alt+H` opens and closes it on any signed-in page. It is the way in if a future n8n changes its sidebar.
- The page covers everything to the right of the sidebar. `Esc`, any n8n navigation and opening a workflow close it.
- If the sidebar cannot be found, only the entry is missing. If the page itself fails, it closes and leaves one console warning. Neither may affect n8n, the Folder Modal or the Mascot.
- Keys pressed and text pasted in the page never reach n8n's canvas behind it.

## Schedules

> Changed on 2026-12-18 by [Command Hub as one window](./command-hub-window.md): the Folder Scope of the Folder Panel replaces the folder filter and includes subfolders, and opening with a scope on can pick a later hour than the current one.

### Week grid

- 7 days (Monday first) by 24 hours, for the current calendar week. Each cell shows how many workflows run in that hour. Stronger coral means more.
- A workflow counts once per hour, however often it runs in that hour.
- Free cells hold faint ASCII that reacts to the mouse. It stays still when the system asks for reduced motion.
- Switched off workflows are not counted.
- Times are shown in the n8n instance's time zone, which the page names. A workflow with its own time zone is converted.
- Search by name and filter by Managed Folder, including Unassigned.

### Picked hour

- Under the grid: every workflow in that hour, placed by minute, with its folder, an on/off switch and Open. Switched off workflows are shown muted.
- The heading gives the count, how many are switched off, and how many more run around the clock.
- The current hour is picked when the page opens.

### Tabs under the picked hour

- **Around the clock**: runs in every hour of the week. Not counted in the grid.
- **Monthly**: every monthly schedule with its next run. One that falls in this week is also on the grid. A second group, **Other repeats**, holds schedules whose rhythm n8n does not reveal, such as every 2 weeks, every 3 days or every 5 hours. These have no next run and are not on the grid.
- **Needs a look**: shown only when it has entries. Schedules that cannot be read, because the time comes from an expression, the cron text cannot be read, or the published version could not be loaded.

Every schedule in n8n appears in at least one of these places. None is dropped silently.

### What counts as the schedule

- A switched on workflow runs its **published** version, which can differ from the draft. The page shows the published one.
- Switching a workflow off and on from this page brings back the version that was running, never newer unpublished edits.
- The old Cron and Interval nodes of n8n 2.x count as schedules too.
- Disabled trigger nodes and archived workflows are ignored.
- Values missing from a saved trigger take n8n's defaults: every day, 00:00, minute 0, Sunday, day 1.

## Look

Neutral greys, one coral accent, one small dot per folder, in n8n's light and dark themes. Interface text is English. Thai names must render. Type is inherited from n8n, so nothing is downloaded.

## Not in this design

Editing a schedule, run history, run duration, alerts about clashes, and a link that opens the page directly.
