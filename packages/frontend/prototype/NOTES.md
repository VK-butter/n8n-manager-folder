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
- **Forms and webhooks**: one row per URL. (Replaced on 2026-12-29: the tab shows production addresses only, without a Production / Test switch.)
- **Dashboards**: bright flat poster cards with artwork. This is the only playful part.
- **Colour** everywhere else: neutral greys, one coral accent, and a small dot per folder.

Rejected on the way: many colours at once, large illustrated cards across the page, cramped layouts, and dropping the ASCII.

## What came after

The agreed design is in [docs/specs/command-hub.md](../../../docs/specs/command-hub.md). It adds two things the prototype does not show: the page opens from n8n's left sidebar, and monthly schedules have a tab under the grid.

The 100 schedules here are invented. The number on a real instance has not been checked.

# Round 3: folder tabs of the single window

**Question (2026-12-17):** what do the stacked folder tabs of the one Command Hub window (ADR-0007) look like?

- **J**: one folder holds the Folder Panel and the page, tabs on its top edge.
- **K**: a stack of folders, the clicked one comes to the front.
- **L**: the Folder Panel lies beside the folders, and search shares the row with the tabs.

**Answer (2026-12-18):** L, for the frame only: the Folder Panel as its own card, the folder tabs, and the way they overlap.

The pages here are mock-ups. Their look is **not** a design for the real pages: the Folder Panel, the Workflow page and the Schedule page keep the interface that they have. So search also stays in the toolbar of each page, not in the row of the tabs as L shows it.

Seen while building it: a Smart Group such as Drafts leaves the week grid empty, because switched off workflows are not counted. The scope title "All workflows" does not fit the Dashboard tab.

## Round 4: adding, picking and editing a Dashboard card (M, N, O)

Question (issue 62): how do adding, picking and editing a card look? The poster cards (I) and the frame (L) are decided and the same in all three.

- **M, Side drawer:** a drawer beside the cards. One box takes an address or searches the forms and webhooks. While it was compared, cards had their own Trash on the tab.
- **N, On the card:** the poster opens in the grid, its name is typed on it, both ways to add lie side by side. Deleted cards are listed under the cards.
- **O, Full list:** a page with every form and webhook, one click adds a card. Changing is a dialog. One Trash for cards and folders, in the Folder Panel.

Verdict (2026-12-30): **M for adding and for editing, with the one Trash of O.** The Trash row in the Folder Panel holds deleted cards and deleted folders. M now shows this combination.
