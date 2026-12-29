# Form & Webhook tab

Status: draft for review, 2026-12-29. The third **Hub Tab** of the [Command Hub window](./command-hub-window.md), whose rules for the frame, keys, focus and Folder Scope hold here too. Terms are those of [CONTEXT.md](../../CONTEXT.md).

## Problem Statement

A workflow can be started from outside n8n through a form, a webhook, a chat or the trigger of an app. n8n has no page that lists these. To learn what can be called from outside, and what asks for no sign-in, somebody has to open every workflow and look at its triggers. n8n's own default for forms, webhooks, chats and MCP servers is no sign-in, so an open address is easily left behind.

## Solution

One page that lists every **Entry Point**: what is open now, at which address, and whether it asks for a sign-in. It only shows and copies. Changes are made in the workflow, one click away.

```
Form & Webhook   All folders              [ All | No sign-in ]   Search
9 open, 4 without sign-in

Needs a look  1
  * Workflow name                                                   [Open]
    Webhook · The address comes from an expression

Forms  5, 3 without sign-in
  * Import leads              No sign-in   [Copy link] [Open form]  [Open]
    Form: upload xlsx · /form/import-leads
Webhooks  3, 1 without sign-in
  * Daily check               No sign-in   [Copy link]              [Open]
    Webhook · GET · /webhook/daily-check
Apps  1
  * Support bot               Sign-in unknown   [Copy link]         [Open]
    Telegram Trigger · /webhook/3f…/webhook

> Switched off  2
```

The names, addresses and numbers are made up. This is a sketch of the content, not of the look.

## User Stories

1. As an administrator, I want to see every address at which something outside can start a workflow, so that I know what is open.
2. As an administrator, I want to see which of them ask for no sign-in, so that I can decide whether that is intended.
3. As an administrator, I want to show only those without a sign-in, so that I can go through them one by one.
4. As an administrator, I want to be told when the page cannot know something, so that I never take a gap for an all-clear.
5. As an administrator, I want to see which Entry Points the draft of a switched off workflow has, so that I know what publishing it would open.
6. As an n8n user, I want the list to show what is published and not my unfinished draft, so that it says what callers really reach.
7. As an n8n user, I want to copy an address or open a form, so that I do not have to open the workflow for it.
8. As an n8n user, I want to open the workflow from its row, so that I can change it there.
9. As an n8n user, I want the folder that I picked on the left to hold here too, so that I can check one team's workflows.
10. As an n8n user, I want `Alt+F` to open the page, so that I reach it without the mouse.

## What counts

- An Entry Point is a trigger that receives calls over the web. One trigger is one row, also when it takes several methods. A workflow with two of them has two rows.
- **Open** means that the workflow is published. The rows then come from its published version. When that differs from the draft, the draft does not show.
- **Switched off** means that the workflow is not published. The rows come from its draft, with the address that it gets when that draft is published. Schedule can switch on an older version instead, the one that ran before ([ADR-0006](../adr/0006-command-hub-page-and-sidebar-entry.md), 5), and that one may have other Entry Points. So the group says **From the draft** under its heading. After the switch, the refresh shows what really opened.
- Not counted: archived workflows, disabled triggers, and chats that are not public. Chats are not public by default, and nobody outside reaches them.
- Not Entry Points: triggers that n8n starts itself, such as schedules, and those that ask the app for news, such as Gmail and Google Sheets.
- An app trigger counts when its node has a `webhookId`, which the n8n editor gives to every node that receives calls. Without one, there are two cases:
  - Its type is on a fixed list of n8n's own triggers that never receive calls. It is left out. The list holds the names that n8n 2.0.0 and 3.5.6 have between them, 37 in all. Do not load the node catalogue for this, it is about 17 MB.
  - Any other type goes to **Needs a look**, because it may receive calls.

## The page

### Groups

- In this order: **Needs a look**, **Forms**, **Webhooks**, **Chats**, **MCP**, **Apps**, **Switched off**. A group without rows does not show.
- The heading of a kind gives its number of rows, and how many of them have no sign-in when there are any.
- Inside a group, rows are ordered by workflow name, then by trigger name. They do not jump after a refresh.
- **Switched off** is folded and gives its number. Unfolded, it is one list with the kind on each row.
- **Needs a look** stands on top and says for each row why:
  - The address comes from an expression. n8n works that out when it publishes, and we do not guess it.
  - The published version could not be loaded. The row stands for the whole workflow.
  - It cannot be told whether this trigger receives calls.
- A switched off workflow with one of these faults stays under Switched off and names the fault there.

### A row

- Line 1: the dot of the folder, the workflow name, the sign-in, the buttons.
- Line 2: the trigger name, the methods for a webhook, and the address without the host, because the host is the same for all.
- Sign-in is one of these. It states a fact, in the same calm grey as the rest of the page, not as an alarm: an open form can be intended.

  | Shown | When |
  | --- | --- |
  | No sign-in | The setting is `none` or missing. Form version 1 has no such setting and always shows this. |
  | Basic auth, Header auth, JWT, Bearer token, n8n login, n8n OAuth | The setting says so. |
  | Sign-in unknown | App triggers, and a setting that comes from an expression. |

- Of the 76 triggers in n8n 3.5.6 that receive calls, nearly all app triggers have no setting for this. Some check a signature in their code, which cannot be seen from here. So they are never counted as "without sign-in".
- A webhook, or a form in a newer n8n, can be limited to IP addresses. Then line 2 also says **Only from listed IP addresses**. It still counts as without sign-in.
- Buttons:
  - **Copy link** copies the full address.
  - **Open form** and **Open chat** open the page in a new browser tab. This starts nothing until somebody sends the form or writes. A chat has the button only when n8n hosts its page.
  - **Open** opens the workflow and closes the window, as on Schedule.
  - A webhook has no button that opens its address, because opening it can run the workflow.
- A switched off row has only **Open**. Its address does not answer yet.
- There is no switch for the workflow here. n8n can only switch a whole workflow, which would stop its schedules and its other Entry Points too.

### Toolbar

- The scope from the Folder Panel, with a button to clear it, as on Schedule.
- The switch **All / No sign-in** starts on All each time the window opens.
  - On No sign-in, only rows with that label show. **Needs a look** stays, because it may hide one. The numbers in the headings do not change, so that nobody takes the short list for all there is.
  - It applies to Switched off too.
- Search goes through workflow name, trigger name and address.
- The line below counts the open Entry Points in scope, and those without sign-in. Needs a look is not in these numbers.

### Nothing to show

The page says which it is: no Entry Point in this scope, all of them switched off, none without a sign-in, or nothing that matches the search.

## Addresses

- Only production addresses. The Production / Test switch in the notes of the first prototype is dropped: a test address answers only while somebody has the workflow open and waits for a call.
- The start of each address comes from n8n's `GET /rest/settings`: `urlBaseWebhook`, then `endpointForm`, `endpointWebhook` or `endpointMcp`. All of them exist in 2.0.0 and 3.5.6.

| Kind | Prefix | Path |
| --- | --- | --- |
| Webhook | webhook | `path`, or the `webhookId` when it is empty |
| Form, version 2 and later | form | `path`, else `options.path`, else the `webhookId` |
| Form, version 1 | webhook | `path` + `/n8n-form` |
| Chat | webhook | `<webhookId>/chat` |
| MCP, version 2 and later | mcp | `path` |
| MCP, version 1 | mcp | `path` + `/sse`, which is the one that a client is given |
| App | webhook | `<webhookId>/webhook`, for Brevo (`sendInBlueTrigger`) `<webhookId>/webhooks` |

- A node without a `webhookId` gets `<workflow id>/<node name in lower case, encoded>/<path>` instead. Workflows that were made through the API can lack it.
- A webhook path with a part that varies, such as `user/:id`, has the `webhookId` in front.
- A slash at the start or the end of a path is dropped, and so are spaces around it.
- Webhook methods: `httpMethod`, which is a list when `multipleMethods` is on. The default is `GET`.

These rules are n8n's own, read from versions 2.0.0 and 3.5.6. The prefix of form version 1 follows from its node having no prefix of its own; the check in a real n8n below decides it. Check all of them again at an n8n upgrade.

## Implementation Decisions

- Runs in the browser only. The Folder Service, its API and its database do not change.
- `HubTab` gets a third value. The tab row, `Alt+F` and the rules for keys, focus and errors come from the window. This takes back one sentence of the window spec and of ADR-0007, where `Alt+F` does nothing. `Alt+F` is free in n8n 3.5.6, which uses `Alt+X`, `Alt+G`, `Alt+I` and `Shift+Alt+T`.
- The triggers are read as for Schedule: when the page first comes to the front in an opening, after the refresh of that opening, and again with every later refresh. When both pages were opened, one refresh reads the triggers **once** for both. On a large n8n this is the most expensive request that we make.
- That shared read holds the triggers as n8n sent them. Schedule changes its own copy after a switch, to one that holds schedule triggers only. This page must never read that copy.
- Nothing is read while only Workflow was open.
- The trigger data needs three more fields that n8n already sends: `webhookId`, `typeVersion`, and whether the workflow runs. Turning a trigger into a row is a pure function without requests, next to the one that reads schedule rules.
- The scope, the folder dots and the message with Try again are those of Schedule, shared and not copied.
- Search, the switch and the unfolded group survive a tab change and are gone after the window closes.
- An address is text from a workflow, so it is shown as text only. **Open form** builds its link from n8n's own base address and accepts `http` and `https` only, with `noopener`.
- Copying needs a secure page. When the browser refuses, the row says so and shows the full address, selected.

## Testing Decisions

- The seam is that of the other tabs: the real plugin on a copy of n8n's page, with a stubbed `fetch`. Tests look at the screen.
- The rules for addresses and sign-in get a table of cases of their own, one per line of the tables above, because the combinations are many.
- At the seam:
  - a published version that differs from the draft shows the published address
  - two triggers in one workflow, and one workflow with a schedule and a form
  - disabled triggers, archived workflows, chats that are not public and Gmail do not show
  - an expression as address, a published version that cannot be loaded, and an unknown trigger without `webhookId` are under Needs a look
  - the switch leaves Needs a look and the numbers as they are, and is back on All in the next opening
  - a workflow that is switched on from Schedule with its older version shows the Entry Points of that version after the refresh
  - scope, search and each empty message
  - one read of the triggers per refresh when Schedule was opened too, and none while only Workflow was open
  - no request that changes something is ever sent from this page
  - `Alt+F` on a Thai layout, while typing, and with a dialog open
- **In a real n8n**, 2.0.0 and 3.5.6: publish a webhook, both form versions, a chat and an MCP server, call the address that the page gives, and see that n8n answers. An app trigger cannot be published without an account of that app, so compare its address with the production address that the n8n editor shows. This is the only proof that the address rules are right. Also check there that the editor gives an app trigger a `webhookId` and a Gmail trigger none.
- By eye: both themes, 1280 and 1920 pixels wide, long Thai names, and Workflow and Schedule unchanged.

## Out of Scope

- Switching workflows on or off, and adding a sign-in from here.
- Test addresses, and sending a test call.
- When an Entry Point was last called, and by whom.
- The access that n8n's own MCP server gives to workflows ("Enable MCP Access"). It is a setting of the workflow, not a trigger.
- Waiting forms and webhooks inside a workflow that already runs.
- Dashboard.
