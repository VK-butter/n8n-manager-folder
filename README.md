# n8n-manager-folder

An open-source, offline-first embedded sidebar folder and workflow grouping extension for self-hosted **n8n Community Edition**.

It runs as a lightweight self-contained **Folder Service** sidecar behind your existing reverse proxy (Caddy/Nginx) and mounts directly into n8n's native UI via `EXTERNAL_FRONTEND_HOOKS_URLS` — requiring **no n8n code fork**, **no n8n license (`feat:folders`)**, **no outbound internet**, and **no direct writes to n8n's database**.

## Mascot (optional)

Actopus, an animated octopus that floats in a corner of n8n and shows what the run on screen is doing. It is a file of its own, so folders work the same with or without it. To turn it on, add `mascot.js` to n8n's environment and restart n8n:

```
EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js;/_folder-manager/mascot.js
```

| When | The Mascot |
| --- | --- |
| nothing runs | floats, and falls asleep after 3 minutes |
| a workflow runs | works |
| the run waits, or listens for a test webhook | thinks |
| the run succeeds | cheers, then floats again |
| the run fails | stays alarmed until the next run or a click |
| you click it, or drag it | waves, or swims to the nearest corner |

Point at it, tap it or go to it with the keyboard (Shift+Tab from the top of the page) to get its two buttons: pause and hide. A small tab at the edge brings it back. Each browser remembers the corner and both choices, and the Mascot starts paused where the system asks for reduced motion.

To see a state without running anything, call `__n8nMascotDebug.set('error')` in the browser console (or `idle`, `running`, `waiting`, `success`).

## Wayfinder Map

Planning and investigation for this repository are tracked on GitHub Issues using the Wayfinder map:

- [Wayfinder: Embedded Sidebar Folder & Grouping Plugin for n8n Community Edition](https://github.com/VK-butter/n8n-manager-folder/issues/1)

## Documentation

- [Domain Glossary (`CONTEXT.md`)](./CONTEXT.md) — Canonical project terminology and boundaries.
- [Issue Tracker Operations (`docs/agents/issue-tracker.md`)](./docs/agents/issue-tracker.md) — Wayfinder operations on GitHub Issues (sub-issues, native blocking edges, and frontier queries).
