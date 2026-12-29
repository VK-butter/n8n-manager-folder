# ADR-0007: The Command Hub Is One Window, Opened From the Mascot

Status: accepted (amends [ADR-0004](./0004-frontend-bundle-and-shadow-dom.md) and [ADR-0006](./0006-command-hub-page-and-sidebar-entry.md))

The folder window and the schedule page were two surfaces with two ways in, two folder choices and different key handling. They become one **Command Hub** window with a **Hub Tab** per page (Workflow, Schedule, Form & Webhook, Dashboard) beside one **Folder Panel**. Nothing of ours stays in n8n's sidebar, which takes back decision 1 of ADR-0006.

## Decision

- The Mascot always opens the Workflow tab. `Alt+A` opens Workflow and `Alt+S` opens Schedule, in place of `Alt+F` and `Alt+H`. The key of the tab on screen closes the window, the key of another tab switches to it. They go by `event.code`, so a Thai keyboard layout works.
- The **Folder Scope** holds for every tab, and each tab names it on screen: an hour that looks free because of a forgotten scope would be a wrong answer. Search stays with its own tab. The scope stays when the window closes and is back at all workflows after a page reload.
- The Folder Panel is a card of its own on the left. The pages are folders beside it, with overlapping tabs at their top left (prototype variant L).
- Only the frame is new. The Folder Panel and the pages keep the look, the toolbars and the functions that they have. The one control that goes is the folder choice of Schedule, which the Folder Scope replaces. Close buttons and the name "Command Hub" in page headings move to the frame.
- A tab appears only when its page works. Workflow and Schedule come first, then Form & Webhook, then Dashboard.
- The window covers n8n's sidebar, so the rules of ADR-0006 for keys and focus (3 and 4) now hold for the whole window, the Workflow tab included. The parts about the sidebar entry go away with it. n8n's sidebar counts as covered and no longer keeps keys or focus, `Tab` and `Shift+Tab` go round inside the window, and the picked tab takes the place of the page heading.
- The window lies below n8n's dialogs, menus and notices, where the schedule page was, so that they can be seen and used. The folder window was above everything.
- While a dialog of ours or of n8n's is open, the two shortcuts do nothing, so that no input is lost.
- Switching a workflow on from Schedule still brings back the version that ran (ADR-0006, 5).
- An error in one tab stays in that tab. An error in the frame, the Folder Panel or a dialog of ours sets off the **Graceful Fallback**. This replaces decision 6 of ADR-0006.

## Considered options

- **Keep the page beside n8n's sidebar**: n8n's menu stays in reach, but with the Folder Panel next to it the week grid gets too narrow.
- **A folder choice per tab**: the highlighted row in the panel would jump at each tab change.

## Consequences

- With the Mascot hidden, the ways in are the tab that peeks from the edge of the screen and the two shortcuts.
- A renamed sidebar in a new n8n no longer affects us. Dialogs and menus of n8n's above the window still do.
- People who use `Alt+F` or `Alt+H` have to relearn them. `Alt+F` comes back as the key of Form & Webhook ([spec](../specs/form-webhook-tab.md)).
