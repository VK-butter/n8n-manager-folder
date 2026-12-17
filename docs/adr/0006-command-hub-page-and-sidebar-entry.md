# ADR-0006: The Command Hub Is a Page Over n8n, With One Sidebar Entry

Status: accepted (amends [ADR-0004](./0004-frontend-bundle-and-shadow-dom.md))

## Context

The **Command Hub** is a page that people open many times a day to see what runs when. ADR-0004 keeps our UI out of n8n's sidebar and main content, because n8n rebuilds both when it goes from the overview to the editor. A page that is one click away needs a place in the sidebar all the same.

## Decision

1. **One sidebar entry**:
   - `[data-n8n-command-hub-entry]` is added to `#side-menu` as a sibling below n8n's navigation, in its own Shadow Root. No node of n8n's is changed, moved or hidden.
   - Nothing depends on it. `Alt+H` opens the page without it. Once a second it is added again if n8n has rebuilt the sidebar, which is cheaper than watching every change on the canvas.

2. **The page lies over n8n**:
   - `[data-n8n-command-hub-host]` is a fixed element on `document.body` with its own Shadow Root, from the right edge of the sidebar to the edges of the window. `z-index: 100` keeps it below n8n's dialogs.
   - It is part of `plugin.js`, as ADR-0004 asks.

3. **Keys stay in the page**:
   - n8n listens for shortcuts on `document`, partly in the capture phase, so stopping an event at our own element is too late. While the page is open, `keydown`, `keyup`, `copy`, `cut` and `paste` from the page, from `document.body` and from the canvas behind are stopped on `window`. The page gets its `keydown` as a copy that cannot leave the Shadow Root.

4. **Switching on brings back the version that ran**:
   - n8n publishes the newest draft. The page remembers the version of each workflow that it switches off, in memory and in `sessionStorage`, until it sees the workflow switched on.

5. **Failure**:
   - An error closes the page or removes the entry and leaves one console warning. It does not set off the **Graceful Fallback**, which removes both when something else does.

## Consequences

- A new n8n version may rename `#side-menu`, `#sidebar` or the canvas. That costs the entry, the position of the page, or the protection of a canvas that has focus. All three belong on the checklist for an n8n upgrade.
- A version that somebody publishes elsewhere while the page is open is not known to it until the next refresh.
