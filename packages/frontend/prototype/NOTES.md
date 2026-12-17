# Command Hub prototype: verdict

**Question:** what should the Command Hub page look like?

**Answer (2026-12-17):** variant I, "Week grid". Run `pnpm prototype` and open `/?variant=I`.
A, B and C were the first round and are kept only for comparison. Five later variants (D to H) were rejected and removed.

## What was decided

The page answers one question: what runs when, which hours are crowded, which are free.

- **Full page** in n8n's main content area, three tabs, English interface. Thai workflow names must render.
- **Schedules** (default tab): a 7 day by 24 hour grid with the number of workflows in each hour. Free hours hold faint ASCII that reacts to the mouse. Picking an hour opens its workflows under the grid, placed by minute.
- **Around the clock** workflows (every few minutes, hourly) stay out of the grid counts, because they fill every cell. They are listed below it and counted in the heading of the picked hour.
- **Switched off** workflows are not counted, but still show in the picked hour.
- **Forms and webhooks**: one row per URL. One Production / Test switch changes what is shown and copied.
- **Dashboards**: bright flat poster cards with artwork. This is the only playful part.
- **Colour** everywhere else: neutral greys, one coral accent, and a small dot per folder.

Rejected on the way: many colours at once, large illustrated cards across the page, cramped layouts, and dropping the ASCII.

## What came after

The agreed design is in [docs/specs/command-hub.md](../../../docs/specs/command-hub.md). It adds two things the prototype does not show: the page opens from n8n's left sidebar, and monthly schedules have a tab under the grid.

The 100 schedules here are invented. The number on a real instance has not been checked.
