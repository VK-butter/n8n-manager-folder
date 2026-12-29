# Command Hub as one window

Status: design agreed on 2026-12-18. Decision record: [ADR-0007](../adr/0007-command-hub-as-the-single-window.md). Visual reference for the frame only: prototype variant L (`pnpm prototype`, then `/?variant=L`). Terms are those of [CONTEXT.md](../../CONTEXT.md).

## Problem Statement

Our extension opens in two unrelated places. The folder window comes from the Mascot, the schedule page from an entry in n8n's sidebar. Each has its own shortcut, its own choice of folder and its own rules for keys. A user who looks at one folder and wants to know when its workflows run has to close one, find the other and pick the folder again. The entry also takes a place in n8n's own menu, and two more pages are coming.

## Solution

One window, the **Command Hub**, opened from the Mascot. The **Folder Panel** stays on the left. Beside it lie the pages as stacked folders, and a click on a folder tab at the top left brings a page to the front. The folder picked on the left holds for every page. n8n's sidebar is n8n's again.

The pages themselves do not change: the Folder Panel, Workflow and Schedule keep the look, the toolbars and the functions that they have today.

This spec covers the window with the **Workflow** and **Schedule** tabs. Form & Webhook and Dashboard follow in specs of their own.

## User Stories

### Opening and closing

1. As an n8n user, I want to open the Command Hub by clicking the Mascot, so that there is one place to go for everything the extension does.
2. As an n8n user, I want the Mascot to always open Workflow, so that I know what a click gives me.
3. As an n8n user, I want `Alt+A` to open Workflow and `Alt+S` to open Schedule, so that I reach either page without the mouse.
4. As an n8n user, I want the key of the page on screen to close the window, so that one key opens and closes it.
5. As an n8n user, I want the key of the other page to switch to it, so that I do not have to close the window first.
6. As a Thai user, I want the shortcuts to work on a Thai keyboard layout, so that I do not have to change the layout first.
7. As an n8n user, I want the shortcuts to do nothing while I type in a field, so that they never interrupt my text.
8. As an n8n user, I want `Esc`, the close button and a click beside the window to close it, so that I can leave it the way I expect.
9. As an n8n user, I want `Esc` to close an open dialog or menu of the window first, so that one press closes one thing and I do not lose the whole window by accident.
10. As an n8n user, I want the window to close when I open a workflow or n8n goes to another page, so that it is never in front of what I asked for.
11. As a user who hid the Mascot, I want the shortcuts and the tab at the edge of the screen to keep working, so that hiding it does not lock me out.
12. As a user whose Mascot failed to load, I want the plain launcher button to open the same window, so that nothing is out of reach.
13. As an n8n user, I want nothing of the extension in n8n's sidebar, so that its menu holds only what belongs to n8n.
14. As a visitor on the sign-in page, I want no window, no shortcuts, no Mascot and no launcher button, so that the extension shows nothing before I am signed in.

### Moving between pages

15. As an n8n user, I want the pages to look like stacked folders with their tabs at the top left, so that I see which pages there are and which one is in front.
16. As an n8n user, I want the picked tab to look like one sheet with its page, so that I can tell at a glance where I am.
17. As a keyboard user, I want to move between the tabs with the arrow keys, so that I can change pages without the mouse.
18. As a screen reader user, I want the tabs announced as tabs with their selected state, so that I know how many pages there are and which one is open.
19. As an n8n user, I want a page to be as I left it when I come back to its tab, so that looking something up elsewhere costs me nothing.
20. As an n8n user, I want to see only tabs whose page works, so that I never click into an empty promise.

### Folder Panel and Folder Scope

21. As an n8n user, I want the Folder Panel to stay in place on every tab, so that my folders are always at hand.
22. As an n8n user, I want the folder that I pick to hold for every tab, so that I can go from the workflows of a team to their schedules in one click.
23. As an n8n user, I want a parent folder to include its subfolders on every tab, so that the same choice means the same thing everywhere.
24. As an n8n user, I want Unassigned and Smart Groups to limit Schedule as well, so that everything in the panel works on both pages.
25. As an n8n user, I want Schedule to name the scope that is on, so that I do not mistake a filtered hour for a free one.
26. As an n8n user, I want to clear the scope from the Schedule page, so that I am back at the whole instance in one click.
27. As an n8n user, I want Schedule to say why the week is empty when all schedules in scope are switched off, so that I do not think something is broken.
28. As an n8n user, I want each page to keep its own search, so that a word that I typed on one page does not empty the other.
29. As an n8n user, I want to pin, create, rename, delete, drag and reorder folders from any tab, so that the panel does not lose functions on Schedule and Schedule shows the result at once.
30. As an n8n user, I want to resize the panel as I can today and find the same width on every tab, so that long folder names stay readable.

### What must stay as it is

31. As a current user, I want the Workflow page to look and work as it does now, so that I have nothing to learn again but the frame.
32. As a current user, I want the Schedule page to look and work as it does now, with the faint ASCII pattern in the free hours, so that I keep what I know.
33. As an n8n user, I want a workflow that I switch off and on in Schedule to come back with the version that ran, so that no unfinished edit goes live.
34. As an n8n user, I want versions remembered before this release to still be known after it, so that an update does not publish a draft.
35. As a workflow builder, I want no key press or paste in the window to reach the canvas behind it, so that I never change a workflow without seeing it. This now holds on the Workflow tab too.
36. As a workflow builder, I want n8n's own dialogs above the window to keep their keys, so that n8n still works while the window is open.
37. As a keyboard user, I want focus to stay inside the window and to return to where it was when the window closes, so that I never press a button that I cannot see.
38. As a user of n8n's light or dark theme, I want the frame to follow it like the pages do, so that the window looks like one piece.
39. As a user who asked the system for less motion, I want the window and its tabs not to move, so that it is comfortable to use.

### When something goes wrong

40. As an n8n user, I want an error that belongs to one page to stay on that page, so that I can go on with the other one.
41. As an n8n user, I want to read why something in the Folder Panel failed, whichever tab is in front, so that I never think it worked.
42. As an n8n user, I want n8n to work as before if the whole window fails, so that the extension never costs me my work.
43. As an administrator, I want to update with the same script address and without a change to the stored data, so that the update is as simple as the last one.

## Implementation Decisions

### The window

- There is one window and one Shadow Root for the frame, the Folder Panel, both pages and their dialogs and menus. The separate page element of the Command Hub, the sidebar entry and everything that only serves them are removed.
- The window keeps the size of today's folder window: 96% of the width and 92% of the height of the screen, with a dimmed n8n behind it. It covers n8n's sidebar.
- The window lies below n8n's dialogs, menus and notices, as the schedule page does today, so that they can be seen and used. Today's folder window lies above everything. The window now also covers n8n's sidebar, so check in a real n8n, on the overview and in the editor, that nothing else of n8n's shows through.
- The Folder Panel is a card of its own. Its width, its limits and the double click that resets it stay.
- The tabs lie above the page area and start at its left edge. They overlap, with the picked one in front. Labels: **Workflow** and **Schedule**.
- The two pages have slightly different backgrounds today. The picked tab takes the background of its page, so that neither page has to change.
- The frame holds the close button and the name Command Hub. The pages lose their own close button and Schedule loses that name in its heading. Schedule keeps naming the time zone. Search and all other controls stay in the toolbar of their page.
- The label in the header of the Folder Panel reads `Alt+A` instead of `Alt+F`, the one visible change in the panel. The tooltip of each tab names its shortcut. The titles of the Mascot and the launcher button name the Command Hub and `Alt+A`.
- The styles of one page must not reach the other. The folder window has rules for every element, scroll bars and focus outlines among them, which today never meet the Schedule page.

### State

- The controller of the folder window becomes the one owner of the window's state: open or closed, the picked tab and the Folder Scope. The Schedule module keeps its own state: triggers, time zone, remembered versions and running switches.
- The picked tab is not stored. The Mascot always opens Workflow, a shortcut opens its page.
- While the window is open, both pages keep their state through a tab change: search, scroll position, picked hour, picked list under the hour. After closing, each page starts as it does today.
- The Folder Scope stays when the window closes, as the choice in the folder window does today, and is back at all workflows after a page reload. So `Alt+S` can open a week with a scope on. That is why Schedule names it.
- Opening the window refreshes the shared data once, whatever the tab. A tab change alone starts no further refresh.
- The triggers and the time zone are read when Schedule first comes to the front in an opening, not before, and after the refresh of that opening has ended. If that refresh failed, Schedule shows its error with Try again and does not stay on loading.
- From then until the window closes, every refresh of the shared data reads the triggers again, as today, also while Workflow is in front.
- Schedule also follows changes that start no refresh: folders, assignments and Smart Groups that are created, renamed, moved or deleted. It shows them at once and does not read the triggers again for them.
- Replaced versions are forgotten after every refresh, on either tab and with the window closed, as today.
- A switch that is still running goes on and ends correctly when the user changes tabs or closes the window.

### Folder Scope

- The scope is today's choice in the Folder Panel, with today's meaning: all, Unassigned, a Managed Folder with its subfolders, or a Smart Group. One rule decides whether a workflow is in scope, and both pages use it.
- When the folder or Smart Group in scope is gone after a refresh, for example because a colleague deleted it, the scope goes back to all workflows on both pages. Schedule does this today, the Folder Panel does not.
- This rule is only about the scope. The list that Workflow shows is also narrowed by its search and by the Archived option, and neither may reach Schedule. Schedule must not take that finished list.
- Schedule loses its folder choice. In its place stands the name of the scope, with a button to clear it. Without a scope it says **All folders**, and later tabs do the same.
- This changes one thing in Schedule: a parent folder now includes its subfolders. Today it shows only its own workflows.
- A change of scope moves the picked hour the way the folder choice does today. When the user's hour lists nothing in scope, not even something switched off, it goes to the next hour with a run, or else to the next hour with something switched off. It goes back when the scope is cleared. This also applies when Schedule opens with a scope on. A workflow that enters or leaves the scope after a refresh does not move the hour.
- When every schedule in scope is switched off, Schedule says so in words and gives their number, counted without the search. Picking an hour still shows them muted. When the scope holds no schedule at all, it says that instead. When only the search matches nothing, it says that, and no longer tells the user to choose all folders.
- In a Smart Group for published workflows, one that is switched off leaves the scope after the refresh, as it does on Workflow today.
- Archived workflows stay out of Schedule, so the Archived group is empty there and says why.

### Keys and focus

- `Alt+A` and `Alt+S` replace `Alt+F` and `Alt+H`, which do nothing from now on. (Since 2026-12-29 `Alt+F` is set aside for the [Form & Webhook tab](./form-webhook-tab.md).) They go by the position of the key, not its letter, and ignore a key that is held down. Combined with Ctrl, Meta or Shift they are not ours.
- n8n 3.5.6 uses neither shortcut on its canvas. Check this again at an n8n upgrade.
- The rules of [ADR-0006](../adr/0006-command-hub-page-and-sidebar-entry.md) for keys, clipboard and focus hold for the whole window and both tabs. Two of them change because the window covers the sidebar: the sidebar no longer keeps keys or focus, and `Tab` and `Shift+Tab` go round inside the window.
- While a dialog of n8n's is open, the shortcuts do not open the window. The Mascot is out of sight then too. A window that was open before stays below the dialog and leaves its focus alone.
- One press of `Escape` closes one thing, and one place in the code decides which: a visible field, dialog, menu or popover of n8n's above the window, then a dialog or menu of ours, then an open rename or new folder field, then the window. Today one press in the workflow menu or in a rename field closes the window as well. That is a bug to fix here.
- A change of tab closes an open workflow menu. While a dialog of ours is open, both shortcuts do nothing, so that no input is lost.
- Opening the window and switching with a shortcut put focus on the picked tab. It takes the place of the page heading wherever ADR-0006 sends focus to the heading. Closing gives focus back to where it was.
- A dialog or menu of ours takes focus when it opens, and `Tab` stays inside an open dialog. Closing it gives focus back to the control that opened it, or to the picked tab when that is gone. Today the dialogs take no focus.

### Failure

- An error while a page is drawn, or while Schedule reads its triggers or time zone, leaves a message and Try again on that page. The Folder Panel and the other page go on.
- When the shared data cannot be read, both pages are affected. Schedule shows its message with Try again and Workflow its banner, both as today.
- When an action of the Folder Panel fails (create, rename, pin, drag), its message shows on whichever tab is in front, with the text and the dismiss button of today's banner. Today only the Workflow page shows it.
- An error in the frame, the Folder Panel or a dialog of ours sets off the Graceful Fallback, whatever started the redraw. Today only a redraw that comes from the controller does. The Fallback also ends every timer, animation and listener of the pages.
- The launcher button that stands in for a failed Mascot is hidden on the sign-in and set-up pages, like the Mascot. Today it shows there.

### Stored data and release

- Nothing changes in the Folder Service, its API or its database.
- All keys in the browser's storage keep their names and formats, above all the one with the remembered versions. A renamed key would forget them, and the next switch would publish a draft.
- The bundle, its address and the n8n setting stay the same.
- The README and the help texts name the new shortcuts and the single window.

### Names

- Texts on screen and new code use the terms of the glossary: Command Hub, Hub Tab, Folder Panel, Folder Scope.
- Existing code that says Folder Modal is renamed in a change of its own, after the window works, with no change in behaviour.

## Testing Decisions

- **One seam.** The tests start the real plugin on a copy of n8n's page, with n8n and the Folder Service behind a stubbed `fetch`, and then click, type and look at the screen. The tests of today's Command Hub work this way and are the model. A good test says what a user sees or what is sent to n8n, and never names an internal function.
- The existing tests about switching, remembered versions, loading and time zones are the safety net. They move to the new way of opening and otherwise stay as they are. A changed expectation among them needs a reason. One is known: in the first opening after a page load n8n's module settings are read too, because the window also needs the MCP setting for Workflow.
- The tests about the sidebar entry, about the place of the page beside the sidebar, and about changing places with the folder window go away. Those about keys and focus stay and run on both tabs, with the new rules: focus starts on the picked tab, `Tab` goes round inside the window, and the sidebar counts as covered. The test of a page that throws now expects a message on that page and a window that stays open.
- New tests at this seam:
  - the Mascot, both shortcuts and switching between tabs, also on a Thai layout and while typing
  - the scope on Schedule for a parent folder, Unassigned, a built-in and a custom Smart Group
  - search and the Archived option on Workflow do not change Schedule
  - no triggers are read while only Workflow was open
  - state survives a tab change
  - an error in one page leaves the other working
  - a failed action of the Folder Panel shows its message on Schedule
  - a folder that is renamed, moved or deleted while Schedule is in front
  - a scope whose folder or Smart Group a colleague deleted
  - Escape with a workflow menu, a dialog, a rename field and nothing open, one press at a time
  - both shortcuts while a dialog of ours or of n8n's is open
  - no element of ours is in n8n's sidebar
- The existing tests of the Schedule view and of the folder controller stay at their own level. Those about the folder choice in Schedule become tests of the scope.
- **By eye, in a real n8n** of the development stack: the same screens of the Folder Panel, Workflow and Schedule before and after, in both themes and at 1280 and 1920 pixels wide. Only the differences named in this spec may show. Also check an n8n dialog and a notice above the window, and the canvas behind it.

## Out of Scope

- The pages Form & Webhook and Dashboard. The tab row must take four tabs, but the last two are not shown.
- Any redesign of the Folder Panel, the Workflow page or the Schedule page. The pages in the prototype are mock-ups and no model for them.
- One search for all tabs.
- Remembering the last tab, and a link that opens a page directly.
- Choosing the shortcuts.
- A layout for phones.

## Further Notes

- The Schedule page gets narrower, because the Folder Panel now stands beside it. It already adapts to its own width. The grid at 1280 pixels is the thing to look at first.
- **The two pages do not match in style today**: Schedule uses a larger type, n8n's font, and other greys and coral than the Folder Panel and Workflow. Side by side in one window this will show. It is accepted here, because the look of the pages must not change. The frame follows the Folder Panel. The prototype does not show this difference, as it draws everything in one style. Show the maintainer the first working version before going on.
- Build on `main`: the folder window changed a lot with issues #19 to #24, and the branch `feat/command-hub`, on which Schedule was built, does not have those changes.
- Two decision records carry the number 0006 on `main`. The one about the dependency index should get the next free number.
- [The first Command Hub spec](./command-hub.md) still describes what Schedule shows. Its section on opening the page is replaced by this one, and so are its folder filter and the hour that is picked on opening with a scope.
