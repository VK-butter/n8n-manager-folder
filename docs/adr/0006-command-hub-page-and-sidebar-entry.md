# ADR-0006: The Command Hub Is a Page Over n8n, With One Sidebar Entry

Status: accepted (amends [ADR-0004](./0004-frontend-bundle-and-shadow-dom.md), amended by [ADR-0007](./0007-command-hub-as-the-single-window.md))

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
   - A field, dialog or menu that the page covers counts as covered: its keys do not reach n8n, and `Escape` and `Alt+H` close the page.
   - Enter and Space on the sidebar entry never reach n8n, also while the page is closed. In the editor they would open or rename the selected node.
   - A `keyup` whose `keydown` reached n8n before the page opened still reaches it. Otherwise n8n would think that Ctrl or Space is still held.
   - The browser's default actions are left alone, so Enter and Space still press a button of n8n's.

4. **Keyboard focus stays on what can be seen**:
   - While the page is open, focus does not stay on a control of n8n's that the page covers, because Enter would press a button that nobody sees. `Shift+Tab` from the page goes to the sidebar entry, and `Tab` from the sidebar to the heading of the page. When n8n moves focus by script, it returns to where it was in the page.
   - n8n's sidebar, toasts, open dialogs and menus keep focus. The page acts once per focus event, after n8n's own listeners, so a focus trap of n8n's has the last word.
   - Covered means that the page is above the element at the middle of its visible part. An element without a visible part is covered too, unless it belongs to the sidebar or to a dialog or menu above the page.

5. **Switching on brings back the version that ran**:
   - n8n publishes the newest draft. The page remembers the version of each workflow that it switches off in `localStorage`, for every tab and without a time limit. It reads the stored versions again at each use and changes one at a time. If the browser refuses to store them, the tab keeps them in memory.
   - A version is forgotten only when switching it on from the page succeeded, when the workflow list shows another version running, or when n8n reports that the workflow was published. A list that was asked for before the version was remembered does not count.
   - Seeing the same version run is no reason to forget it, and neither is a switch that fails: an error does not say whether n8n made the change, and the change can come later.
   - Only the schedule triggers of that version are stored with it, to show its hours.
   - Each switch first reads the workflow. If somebody else already switched it, the page only refreshes. If what is remembered is no longer what the page was drawn with, it sends nothing, refreshes and asks the user to check it. Otherwise it sends the checksum of that read, and n8n refuses with 409 if the workflow has changed since. The workflow list has no checksum. Without a remembered version, only the draft whose hour is on screen is published. The page keeps, with the triggers of each workflow, the version that they are from. When the read before the switch gives another draft, the page sends nothing, refreshes and asks the user to check it. So a switch does not wait while the triggers are read again, and several in a row need one click each.
   - After the triggers or the list could not be read, no draft is published until Try again worked. The message says so.
   - A click that is refused starts no read while one is running.
   - A request without an answer ends after 30 seconds (`requestJson`). For a switch this is an error like any other: the version stays remembered, and the list that is read afterwards decides what the page shows.

6. **Failure**:
   - An error closes the page or removes the entry and leaves one console warning. It does not set off the **Graceful Fallback**, which removes both when something else does.

## Consequences

- A new n8n version may rename `#side-menu` or `#sidebar`, or build its dialogs and menus without `role` and `.el-overlay`. That costs the entry, the position of the page, or the keys and the focus of a dialog that is open above the page. All three belong on the checklist for an n8n upgrade.
- The page shows what somebody publishes elsewhere only after the next refresh, but a switch never replaces it.
- An n8n that sends no checksum cannot refuse a change made between the read and the switch.
- If a workflow was switched off here, and then published and switched off again in another browser, the page does not know. Switching it on brings back the older version that it remembers. This has no time limit.
- The same holds if a switch from the page failed or had no answer and the same version ran on: when somebody later switches it off elsewhere and edits the draft, the page brings back the version that ran, not the draft. The page shows the hours of that version.
- Another browser, or a tab whose browser refuses to store anything, does not know the version. Switching on there publishes the draft that the page shows.
