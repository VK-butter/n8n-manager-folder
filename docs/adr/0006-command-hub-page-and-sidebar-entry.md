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
   - n8n listens for shortcuts on `document`, partly in the capture phase, so stopping an event at our own element is too late. While the page is open, `keydown`, `keyup`, `copy`, `cut` and `paste` are stopped on `window`, wherever focus is. The page gets its `keydown` as a copy that cannot leave the Shadow Root.
   - n8n's own fields and dialogs still get everything, and its menus get the keys that move in a menu. While a dialog, menu or popover of n8n's is visible above the page, `Escape` is n8n's and the page stays open.
   - An event whose target is `document` itself passes. n8n sends those to itself, for example a Cmd+K from its search button; a key that a person presses never has that target.
   - The browser's default actions are left alone, so Enter and Space still press a button of n8n's.

4. **Switching on brings back the version that ran**:
   - n8n publishes the newest draft. The page remembers the version of each workflow that it switches off, in memory and in `sessionStorage`, until it sees the workflow switched on or n8n reports that it was published.
   - A switch that fails removes nothing, because an error does not say whether n8n made the change. A refresh that starts after the answer shows it.
   - Each switch first reads the workflow. If somebody else already switched it, the page only refreshes. Otherwise it sends the checksum of that read, and n8n refuses with 409 if the workflow has changed since. The workflow list has no checksum. Without a remembered version, a draft that is newer than the one on screen is not published: the page refreshes and asks the user to check it.

5. **Failure**:
   - An error closes the page or removes the entry and leaves one console warning. It does not set off the **Graceful Fallback**, which removes both when something else does.

## Consequences

- A new n8n version may rename `#side-menu` or `#sidebar`, or build its dialogs and menus without `role` and `.el-overlay`. That costs the entry, the position of the page, or the keys of a dialog that is open above the page. All three belong on the checklist for an n8n upgrade.
- The page shows what somebody publishes elsewhere only after the next refresh, but a switch never replaces it.
- If a switch-off takes effect only after its error and the refresh that follows, the page has seen the workflow on and forgets the version. Switching it on then publishes the draft, which is what the page shows.
- An n8n that sends no checksum cannot refuse a change made between the read and the switch.
- If a workflow was switched off here, and then published and switched off again in another browser, the page does not know. Switching it on brings back the version that it remembers.
