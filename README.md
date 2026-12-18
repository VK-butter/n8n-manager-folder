# n8n-manager-folder

An open-source, offline-first Actopus floating modal folder and workflow grouping extension for self-hosted **n8n Community Edition**.

It runs as a lightweight self-contained **Folder Service** sidecar behind your existing reverse proxy (Caddy/Nginx) and loads into n8n's native UI via a single `EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js` entry — requiring **no n8n code fork**, **no n8n license (`feat:folders`)**, **no outbound internet**, and **no direct writes to n8n's database**.

## Actopus Floating Launcher

Actopus, an animated octopus that floats in a corner of n8n, shows what the run on screen is doing, and serves as the primary button to open the **Command Hub** window (or press `Alt+A` from any signed-in page). Everything ships inside the single `plugin.js` bundle (`EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js`), with a static launcher fallback if the animation guard trips:

| When | The Mascot |
| --- | --- |
| nothing runs | floats, and falls asleep after 3 minutes |
| a workflow runs | works |
| the run waits, or listens for a test webhook | thinks |
| the run succeeds | cheers, then floats again |
| the run fails | stays alarmed until the next run or a click |
| you click it, or drag it | waves and opens/closes the Command Hub, or swims to the nearest corner |

Point at it, tap it or go to it with the keyboard (Shift+Tab from the top of the page) to get its two buttons: pause and hide. A small tab at the edge brings it back. Each browser remembers the corner and both choices, and the Mascot starts paused where the system asks for reduced motion.

To see a state without running anything, call `__n8nMascotDebug.set('error')` in the browser console (or `idle`, `running`, `waiting`, `success`).

## Command Hub

One window inside n8n, with the Folder Panel on the left and a tab for each page. Click the Mascot or press `Alt+A` on any signed-in page for the **Workflow** tab, or `Alt+S` for the **Schedule** tab. The shortcut of the tab in front closes the window, and so does `Esc`, one open thing at a time.

The folder or Smart Group picked in the Folder Panel limits every tab, and a parent folder includes its subfolders. Schedule names that choice and has a button to clear it. Each tab keeps its own search.

The Schedule tab shows every scheduled workflow on a grid of 7 days by 24 hours: what runs when, which hours are crowded and which are free.

Workflows can be switched off and on there. Switching one back on brings back the version that was running, not newer unpublished edits. The browser remembers that version, also after it is closed.

Triggers that poll (for example Gmail or Sheets) are not shown as schedules.

## Wayfinder Map

Planning and investigation for this repository are tracked on GitHub Issues using the Wayfinder map:

- [Wayfinder: Embedded Sidebar Folder & Grouping Plugin for n8n Community Edition](https://github.com/VK-butter/n8n-manager-folder/issues/1)

## Documentation

- [Domain Glossary (`CONTEXT.md`)](./CONTEXT.md) — Canonical project terminology and boundaries.
- [Issue Tracker Operations (`docs/agents/issue-tracker.md`)](./docs/agents/issue-tracker.md) — Wayfinder operations on GitHub Issues (sub-issues, native blocking edges, and frontier queries).
