# Dashboard tab

Status: draft for review, 2026-12-30. The fourth **Hub Tab** of the [Command Hub window](./command-hub-window.md), whose rules for the frame, keys, focus and Folder Scope hold here too. Terms are those of [CONTEXT.md](../../CONTEXT.md). A **Dashboard** is shown as a card, and this spec calls it "card" where it is about the screen.

The decisions behind it are in the tickets of the [Dashboard map](https://github.com/VK-butter/n8n-manager-folder/issues/50). Points that no ticket decided are marked **(new)**.

Visual reference: variant M on the branch [`prototype/dashboard-cards`](https://github.com/VK-butter/n8n-manager-folder/tree/prototype/dashboard-cards/packages/frontend/prototype), with [screenshots](https://github.com/VK-butter/n8n-manager-folder/tree/prototype/dashboard-cards/packages/frontend/prototype/screens). It stands for the cards, the drawer and the Trash dialog. Where it differs from this text, the text counts.

## Problem Statement

A team works with pages that lie outside n8n's own screens: a monitoring page, a sheet, a wiki, and more and more pages that n8n makes itself, such as a webhook that answers with an HTML summary or a form for a request. The addresses of those pages live in chats and private bookmarks. A webhook address cannot be guessed, and when its workflow is renamed, moved or switched off, nobody who saved the address is told.

## Solution

One page of poster cards that the whole team shares. A click opens the page in a new browser tab. A person adds each card, in one of two ways: type a name and an address, or pick a form or webhook that exists. A picked one is a **Linked Dashboard**: it takes its name, address and folder from its workflow and keeps following it.

```
Dashboard   All folders                                  Search
Pages your team opens next to n8n.              [+ Add dashboard]

+----------------+ +----------------+ | Add dashboard           [x]
| Grafana        | | New summary    | | Paste an address, or search
| grafana.exam.. | | Request form   | | your forms and webhooks
| (pin)          | | (pin)          | | [________________________]
+----------------+ +----------------+ |  Daily sales summary   Growth
+----------------+ +----------------+ |  Leave requests    Has a card
| Stock levels   | | Supplier form  | |  Order intake
| All branches   | | Sign-up form   | |    Takes only POST, so a link
|                | | [Switched off] | |    cannot open it
+----------------+ +----------------+ |
```

The names are made up. This is a sketch of the content, not of the look.

## User Stories

### Using the page

1. As an n8n user, I want one page with the pages that my team uses, so that I do not search chats and bookmarks for an address.
2. As an n8n user, I want a click on a card to open its page in a new browser tab, so that n8n stays where it was.
3. As an n8n user, I want the cards that matter to everyone at the top, so that a new colleague finds them first.
4. As an n8n user, I want the folder that I picked on the left to hold here too, so that I see the pages of one team.
5. As an n8n user, I want to search the cards, so that I find one among many.
6. As an n8n user, I want a card to say when its page cannot be opened, so that I do not take an error page for a fault of mine.
7. As an n8n user, I want a key that opens this page, so that I reach it without the mouse.

### Adding

8. As an n8n user, I want to add a card with a name and an address, so that any page can be on it.
9. As a workflow builder, I want to pick one of my forms or webhooks, so that I do not have to look up its address.
10. As a workflow builder, I want to see why a webhook cannot be picked, so that I know what to change in it.
11. As a workflow builder, I want to be told when a page has no sign-in and when opening it runs my workflow, so that I share it knowingly.
12. As an n8n user, I want to be told when the address that I paste seems to hold a secret, so that I do not show it to everyone by mistake.
13. As an n8n user, I want to be told that an address has a card already, so that I do not add it twice without meaning to.
14. As a workflow builder, I want to be asked whether to link when I paste the address of my own webhook, so that the card stays up to date.

### Keeping cards right

15. As a workflow builder, I want the card to follow when I rename or move the workflow or change its address, so that nobody has to repair it.
16. As an n8n user, I want to repair a card whose workflow is gone, so that the place at the top is not lost.
17. As an n8n user, I want to change every card, also one that a colleague added, so that a broken one does not wait for that person.
18. As an n8n user, I want to see who added and who last changed a card, so that I know whom to ask.
19. As an n8n user, I want to choose another artwork, so that I can tell cards apart at a glance.
20. As an n8n user, I want a deleted card back within 30 days, so that a mistake costs nothing.

## Two kinds of Dashboard

| | Typed address | Linked Dashboard |
| --- | --- | --- |
| Points to | Any `http` or `https` address | One form or webhook: a workflow id together with a node id |
| Name | Typed by a person | The name of the workflow |
| Second line | The host of the address | The name of the trigger |
| Folder | Its own, or none | The folder of its workflow |
| Can be changed | Name, address, folder, artwork, link | Artwork and link |

- A node id alone is not enough for the link, because a copied workflow can have the same ones.
- One workflow can have several cards, one for each form or webhook. The second line tells them apart.
- One form or webhook has one Linked Dashboard at most. This counts the Trash too. Cards with a typed address do not count, also when they have the same address.
- A Dashboard keeps no state such as "switched off". That is worked out each time, so a card recovers by itself.

### What can be linked

A form or webhook of the **published** version of a workflow that is not archived. A draft counts for nothing. The trigger is not disabled, and a link can open it:

- It takes `GET`. A form always does.
- It does not ask for something that a link cannot send: Header auth, JWT or a bearer token. Basic auth and the n8n login of a form are fine, the browser asks for them. A webhook with a sign-in through n8n (`n8nOAuth2`) is fine only when it sends browsers to the login: its option `oauthClient` is `auto` or `browser`, or it is not set and the node has version 2.2 or later. A sign-in that we do not know cannot be linked. **(new: the part about `n8nOAuth2` and unknown ones)**
- Its address is fixed: no part to fill in (`team/:name`), nothing from an expression, and no `..` that leads out of its own start. When an expression sets the methods or the sign-in, it cannot be linked either, because nobody can tell what holds **(new)**.

Everything else can still be a card with a typed address, for example `team/blue` or `summary?team=Blue`. Chats, MCP servers and app triggers cannot be linked.

One function decides this, for the list in the drawer, for the label on a card and in the Folder Service.

## The page

### Cards

- The poster of the prototype: full colour, artwork at the lower right, name and second line at the top. The name takes up to two lines and is cut off after that, with the full name in the tooltip. With the drawer open the cards are narrow, and two cards of one workflow must stay easy to tell apart.
- A click on the card opens its page in a new browser tab, with `noopener` and `noreferrer`. It asks nothing, also for a webhook. The window stays open.
- Three buttons show when the pointer is on the card or the focus is in it: **Pin for everyone**, **Change** and **Delete**. On a device without a pointer that can hover they always show **(new)**. The pin of a card with a Team Pin always shows.
- **Delete** turns into "Delete?" and has to be pressed again. Moving the pointer or the focus away takes that back.
- The poster shows nothing about sign-in, about secrets, or about who added it.

### Order and Folder Scope

- Cards with a **Team Pin** come first, then the others. Any number of cards can have one. In both groups the newest is first, by the time at which it was added, and by id when that is the same. A change or a restore does not move a card. Nobody sorts by hand.
- The scope is the choice in the Folder Panel, with the heading and the button to clear it as on Schedule. With nothing picked it says **All folders**.
- A Managed Folder shows its cards and those of its subfolders. **Unassigned** shows the cards without a folder, and those of workflows without one.
- A **Smart Group** shows the Linked Dashboards whose workflow matches its rule. A line says how many cards with a typed address are left out. A card whose workflow the user may not read, or whose workflow was deleted, does not show in a Smart Group, because the rule cannot be checked.
- The rule for the scope is the shared one of the window (`folder-scope.ts`). For All folders, Unassigned and a folder it needs only the id of a workflow, so it also works for one that is not in the user's list. Two things are added: a card with a typed address is placed by its own folder, and a card whose workflow was deleted counts as Unassigned before the rule is asked, because its old assignment can still be on record. A helper that looks only at workflows in the list is not enough here.
- Search goes through name, second line and address. Like on the other tabs it stays when the tab changes and is gone when the window closes.

### Nothing to show

The page says which it is: no cards at all, none in this folder (and that a new card with a typed address goes there), none of a workflow in this Smart Group, or none that matches the search.

## The drawer

Adding and changing use the same drawer to the right of the cards. The cards stay in view and make room. When there is no room for two columns of cards beside it, the drawer lies over them **(new)**. The buttons to save and cancel stay at its lower edge, also when the rest scrolls.

### Adding

1. **Add dashboard** opens the drawer with one field: *Paste an address, or search your forms and webhooks*. Below it is the list.
2. Text that starts with `http://` or `https://` is an address. The drawer turns into the form with address, name, folder and artwork, and typing goes on without a break. All other text searches the list, by workflow, trigger and folder. When nothing matches, the drawer says so, that only published forms and webhooks are listed, and how an address has to start **(new: the exact rule)**.
3. A click on a row in the list picks it. The drawer then shows what the card is linked to, its sign-in, the notes below, and the artwork.
4. **Save dashboard** adds the card for everyone.

Once the form shows, it stays, also when the address is emptied or no longer valid. Then it says how an address has to start, and cannot be saved. The form and a picked row both have a button **Back to the list**, which shows the field and the list again. Artwork, and a typed name and folder, are kept for the next choice **(new)**.

The list:

- It holds the forms and webhooks of the published versions of the workflows that the user may read, by workflow name and then trigger name, each with its folder. Workflows that are switched off or archived, and disabled triggers, are not in it. It ignores the Folder Scope, because the card goes to the folder of its workflow anyway **(new)**.
- One that cannot be linked is faded, with the reason, and cannot be picked.
- One that has a card says **Has a card**. When that card is in the Trash, it says so and has a **Restore** button.
- While it loads it says so, and an address can be typed already. When it cannot be read, it says that with Try again.
- When the user can read no published form or webhook, it says that, and that an address can be pasted.

After saving, a line says that the card was added. When the scope or the search hides the new card, the line names its folder **(new)**.

A new card with a typed address starts in the folder that is open in the Folder Panel, else in Unassigned. Every new card gets an artwork at random, which can be changed before saving.

### Notes in the drawer

They inform and never block. There is nothing to tick. They show while adding, and while changing as soon as the address or the link is a new one, also after **Link it** **(new: while changing)**.

| When | What the drawer says |
| --- | --- |
| A form or webhook without a sign-in | Anyone who has the address and can reach the server can open the page, also without an n8n account. A sign-in with n8n can be set in the workflow. |
| The same, limited to IP addresses | Only the IP addresses that are set in the workflow can open the page. |
| A webhook | The workflow runs once each time the card is opened. |
| Any form or webhook | Everyone who uses this page sees the name of the workflow and the trigger, and the address, also people who may not open the workflow in n8n. **(new)** |
| The address seems to hold a secret | Everyone who sees the card can read it. |
| There is a card for this address already | Its name and folder. It can still be saved: this is how two teams both get a link to one page. |
| A card for this address is in the Trash | Its name, and that it can be restored there. |

- An address seems to hold a secret when a parameter in its query or after its `#` has a value and one of the words `token`, `key`, `apikey`, `secret` or `password` in its name, or when a user name or password stands in front of the host. Names are split at `-`, `_`, `.` and at capital letters, and case does not count: `access_token` and `apiKey` match, `keyword` does not **(new: the exact rule)**. The check cannot find every secret and the note does not claim to.
- The card that is being changed does not count as a card for its own address.
- Two addresses are the same when they are equal after the browser has parsed them, without a slash at the end **(new)**.

### The question about a typed address

When a typed address is that of a form or webhook that can be linked, that the user may read and that has no card yet, the drawer asks below the address: *This is a webhook here: Daily sales summary, Summary page. Link the card to it?* It says that name and folder then come from the workflow.

- **Link it** turns the draft into a Linked Dashboard.
- **Keep what I typed** leaves a normal card.
- A question that is on screen holds back Save. While the triggers are still being read, or when that failed, Save works and nothing is asked **(new)**.
- It comes when a person types or changes the address, while adding and while changing. Opening **Change** asks nothing as long as the address is not touched. The answer holds until the drawer closes and is not kept **(new)**.
- When that form or webhook has a card already, the note about the same address shows instead.

### Changing

- **Change** on a card opens the drawer with its values. The card has an outline while it is open.
- A card with a typed address: address, name, folder, artwork, and **Link to a form or webhook**, which shows the list.
- A Linked Dashboard: what it is linked to, that name, address and folder come from the workflow and that the workflow is moved on the Workflow tab, the sign-in, **Choose another**, **Use a typed address**, and the artwork.
  - The sign-in shows only to somebody who may read the workflow. It is read from the workflow and not kept.
  - **Use a typed address** starts from the present name and address. The card is Unassigned unless a folder is chosen. Saving then sends name, address and folder as the form showed them, also when they were not touched.
- Below **Save** and **Cancel**, in the part that stays in view: who added the card and who changed it last, with the day. It shows the email of the n8n account, or its id when there is none. What a card takes over from its workflow is no change by a person.
- When the workflow was deleted, the drawer says so and offers **Link it again**, **Use a typed address** and **Delete card**. Artwork and Team Pin stay.

### Keys, focus and leaving

All **(new)**, following the rules of the window:

- Opening the drawer puts the focus in its first field. `Tab` is not held inside it. Closing it gives the focus back to the button that opened it, or to the picked tab when that is gone.
- `Escape` takes back "Delete?" first, then closes the drawer, then the window. This holds only while the Dashboard tab is in front. On another tab `Escape` ignores the drawer, which nobody sees there, and closes the window as usual.
- The drawer stays as it is through a tab change and through a new choice in the Folder Panel, with what was typed. That choice does not change the folder in the form.
- **Change** on another card, **Add dashboard**, and closing the window drop what was not saved. So does deleting the card that is open in the drawer, which closes it.
- A refresh does not touch what a person has typed. When it shows that somebody else deleted the card, the drawer stays, says that the card is in the Trash and offers **Restore**.

## When a page cannot be opened

| What happened | Somebody who may read the workflow | Everybody else |
| --- | --- | --- |
| The workflow is switched off | "Switched off" | "Cannot be opened now" |
| The workflow is archived | "Archived" | "Cannot be opened now" |
| The trigger was removed or disabled, or no longer takes `GET` | The reason | "Cannot be opened now" |
| The page now asks for something that a link cannot send, such as Header auth | The reason | No label, because their browser cannot tell **(new)** |
| The workflow was deleted | "Workflow deleted" | "Workflow deleted" |

Where the last column says "Cannot be opened now", it shows only when the check for these people can answer, see below.

- The card loses its colour, and its label stays easy to read. It can still be clicked, because the label can be out of date.
- It stays in its folder, except when the workflow was deleted. Then it is under **Unassigned**, also when the old folder of the workflow is still on record.
- An archived workflow keeps its card in view, also when archived workflows are hidden on the Workflow tab.
- A card with a typed address is never checked and never fades, also when it is the address of a form or webhook here **(new)**.
- Cards show at once with what is kept about them. Labels and new names come when the checks below have answered. A check that fails changes nothing on the card. **(new)**

## Following the workflow

A Linked Dashboard takes over a new name or address without asking. This happens when somebody who may read the workflow opens the Dashboard tab, and is saved for everyone. Until then the others see the old values, and after a change of address a card that says "Cannot be opened now".

### What the browser checks

When the tab first comes to the front in an opening of the window, after the refresh of that opening, and again with every later refresh until the window closes. Nothing is checked while only other tabs were open.

1. **The workflow is in the user's list.** Name, switched off and archived come from the list. For a published workflow the browser also reads its published version (`getPublished`), for the workflows that have a card and not for all **(new)**. When another tab has asked for the triggers in this refresh, it uses that answer instead. A workflow that has no nodes in that answer is still read by itself.
2. **The workflow is not in the list.** `POST /assignments/reconcile` with `dryRun` tells which of these are surely deleted, also to somebody who may not read them. Missing from the list is not enough, because that can mean "not yours".
3. **It is not in the list and not surely deleted.** Either the user may not read it, or n8n could not be asked. An `OPTIONS` request to the address tells which methods it takes, and starts no run. n8n answers 204 for open and closed addresses alike. The card fades only when the header `Access-Control-Allow-Methods` can be read and does not name `GET`. n8n does not document this, so any other answer, a missing header or an error leaves the card as it is.
   - The header can be read only when the pages have the same origin as the editor. Where `WEBHOOK_URL` names another host, the card stays normal for these people.
   - `POST /rest/webhooks/find` may do this better, see the list for a real n8n below.

When name, trigger name or address differ from what is kept, the browser asks the Folder Service to follow and sends only which card. For a takeover it also sends the workflow id and node id of the form or webhook that it found. It never sends a name, an address or a folder for a linked card.

The triggers of **all** workflows are the most expensive request that we make. This tab asks for them only when the list in the drawer is needed, when an address is typed, or when a card is closed or its workflow is gone and another form or webhook may have its address **(new)**. It uses the shared read (`trigger-read.ts`), so it happens once per refresh for all tabs. That read needs one addition: a way to look for an answer without starting a read.

### When another form or webhook takes over the address

The card links itself to that one and takes the name and folder of its workflow. A workflow that was restored or built again at the same address gets its card back this way.

- Only when the old one is known to be closed or gone: its workflow is switched off, archived or deleted, or its trigger is removed, disabled or can no longer be linked.
- Only when the other one can be linked, has exactly that address, and belongs to a workflow that the caller may read. It can be a new trigger in the same workflow **(new)**.
- Not when the old one only moved to another address. The card stays with it and follows it there.
- Not when the caller may not read the old workflow while it still exists.
- Not when the other form or webhook has a card already, also in the Trash. The card stays as it is, and its drawer says why.

## Trash

- Deleted Dashboards and deleted Managed Folders share one **Trash**. It opens from the Trash row in the Folder Panel, on every tab. The number on the row counts both. The Dashboard tab has no Trash button of its own.
- The dialog has a heading for each: **Dashboards**, then **Folders**. Each row says who deleted it and when, where it goes back to, and how many days are left.
- Everyone sees it and can restore from it. After 30 days a Dashboard is gone. No button removes it earlier.
- A restored Dashboard has its artwork and Team Pin again. One with a typed address goes back to its folder, or to Unassigned when that folder is gone. A linked one is where its workflow is.
- While a Dashboard is in the Trash it can only be restored.

## Folders and typed cards

- Deleting a Managed Folder moves its typed cards up to the parent folder, or to Unassigned, in the same step as its workflows. The dialog that asks first also counts the cards **(new)**.
- Cards that are in the Trash at that moment do not move. They keep the old folder and are remembered with it too. Restored while the folder is gone, such a card is Unassigned.
- Restoring the folder brings all of these cards back into it, also one that is in the Trash or was restored in between. Only a change of folder by a person, or linking, takes a card off that record. Deleting or restoring a card does not. So the order of restores does not matter.
- The numbers in the Folder Panel stay numbers of workflows **(new)**.

## Folder Service

### Storage

One table `dashboards`, with the Trash in it: a deleted row is only marked.

- Name and address; the folder of a typed card; for a linked one the workflow id, node id, trigger name and kind (form or webhook); artwork; Team Pin; who added it, who changed it last and who deleted it, each with the time.
- For a linked one, name and address are the last known ones. Somebody who may not read the workflow has only these.
- One row per workflow id and node id, as a rule of the table, with deleted rows included.
- The folder is not a hard reference, because a card in the Trash may name a folder that is gone.
- The migration takes the next free number after the one of the folder trash. It also builds `deleted_folder_items` again, so that it takes Dashboards too.
- The Postgres store answers "not implemented" for these as for everything else.

### Requests

All under `/_folder-manager/api/v1`, for everyone who is signed in.

| Request | What it does |
| --- | --- |
| `GET /bootstrap` | Also brings `dashboards` and `deletedDashboards`, the latter with the time when each expires |
| `POST /dashboards` | Adds one: name, address and folder, or a workflow id and node id. Both with the artwork that the browser picked |
| `PATCH /dashboards/:id` | A change by a person, only the fields that changed. Also Team Pin, linking and unlinking |
| `POST /dashboards/:id/follow` | Brings a linked one up to date, or moves it to the form or webhook that the browser names |
| `DELETE /dashboards/:id` | Moves it to the Trash |
| `POST /dashboards/:id/restore` | Takes it out again |

- A linked one refuses a name, an address or a folder from a person, unless the same request unlinks it. That request carries all three.
- When the form or webhook has a Dashboard already, the answer is 409 with the id of that one and whether it is in the Trash.
- A change to one in the Trash gets 409, which says that it is in the Trash. Deleting it again changes nothing, so its 30 days do not start again.
- When two people change the same field, the last one wins.
- The error format is the one that exists. Its field `details` carries the id and whether it is in the Trash. Three places have to pass it on, which they do not today: the error of the store, the error handler of the service, and the browser's client, which keeps only message and status. Each of the two cases has a code of its own.
- One that was deleted 30 days ago or more, by the clock of the service, is left out of every answer at once. Its row is removed with the next write to a Dashboard or to the Trash, before anything else is checked, so that it never blocks a new card.

### Checks

| Field | Rule |
| --- | --- |
| Address | `http` or `https`. At most 2,048 characters when typed. A user name and password in it are allowed |
| Name | 1 to 128 characters, as n8n allows for a workflow, so that a linked card can always be unlinked **(new: it was 120 for a typed name)** |
| Folder | Has to exist at that moment, else 404 |
| Artwork | A short name, at most 40 characters |

The browser checks the address again before it opens it, because what it gets from the service is still only text.

### Linking and following

For both, the service asks n8n itself, with the session of the caller, for the workflow and for the start of its addresses (`GET /rest/settings`). It takes trigger name, kind and address from the published version, and the name from the workflow. So workflow, trigger and address belong together, and nobody can send an address for a linked one.

- Linking is refused when the caller may not read the workflow or when the form or webhook cannot be linked.
- Following saves only if the Dashboard is still as it was when the service began to ask. Otherwise, or when it is not linked or is in the Trash, it saves nothing. The answer is the Dashboard as it is now.
- Following does not touch who changed it last.
- When the workflow is switched off, or the trigger is gone or can no longer be linked, following updates only the name. The last address stays.
- For a takeover the service checks all the conditions above itself.
- When n8n cannot be asked, nothing is saved. When the service gets no n8n session with the request, which can happen in the modes `none` and `trusted-proxy`, linking and following are refused with a message, no card can say "Workflow deleted", and typed cards work **(new)**.
- When two people open the tab at the moment when somebody publishes, an older address can stay until the next opening. This is accepted.

## Implementation Decisions

- `HubTab` gets a fourth value. The key is `Alt+D` **(new)**, by the position of the key as for the others. n8n 3.5.6 does not use it. Browsers on Windows use it to jump to the address bar; on n8n's pages it then opens this tab. While somebody types in a field our keys do nothing, so there it still jumps to the address bar. `Ctrl+L` does that everywhere.
- The tab row shows Dashboard only when its first version works, as for the other tabs.
- The rules for addresses and sign-in (`entry-points.ts` of the Form & Webhook tab) move to the shared package with the types that they use, into a file of their own without other dependencies, so that the browser and the service use the same ones. They get what this tab needs in addition: the node id, whether an expression sets a method or the sign-in, and whether a link can open the address, for webhooks too.
- The shared package gets a second entry in its `exports` for that file, and the build of the browser code one more alias, placed before the one for the package itself.
- The browser's call to `reconcile` gets `dryRun` as an option. Without it, the call removes folder assignments. No cleanup of assignments ever deletes a Dashboard.
- Artwork is drawn in code, as SVG: the eight drawings of the prototype, and the first letter of the name in four colours. No images are loaded. A name that the browser does not know shows a letter.
- Texts from a workflow or a person are shown as text only.
- An error while the page is drawn or read stays on this page with Try again, as on Schedule. A save that fails keeps the drawer open with what was typed, and says why **(new)**. When the card went to the Trash in the meantime, it says that. These messages, and those of a failed pin or delete, belong to this page. The shared error text of the window does not fit: it shows on the Workflow tab and is cleared by every refresh.
- The data of the cards is part of the shared data of the window. A change shows at once and starts no read of the triggers.
- When it is built, [ADR-0001](../adr/0001-sidecar-api-contract.md) gets the new requests, the README the tab and its key, and the entry **Trash** in the glossary covers Dashboards too.

## Order of work

1. [Restore deleted folders from a Trash for 30 days](https://github.com/VK-butter/n8n-manager-folder/pull/66) first. It brings the runner for numbered migrations, the table of what was in a deleted folder, and the Trash row and dialog.
2. The correction that a starting n8n is not taken for deleted workflows (`verifyWorkflowMissing` in `n8n-gateway.ts`) **(new)**. Without it, cards could say "Workflow deleted" and lie under Unassigned while n8n restarts.
3. Cards with a typed address, with Team Pin and Trash. They need nothing from the Form & Webhook tab and are useful alone.
4. The Form & Webhook tab, because of its rules for addresses.
5. Linked Dashboards: picking, following and the labels, the takeover last.

## Testing Decisions

- **In the browser** the seam is that of the other tabs: the real plugin on a copy of n8n's page, with a stubbed `fetch`. Tests look at the screen and at what is sent. **In the service** it is the HTTP interface with a database in memory, a stand-in for n8n and a clock that the test sets.
- The rule for what can be linked gets a table of cases, one per line of "What can be linked".
- In the browser:
  - both ways to add, with every note, and the question with both answers
  - typing an address into the search field loses no letter
  - each row of the table under "When a page cannot be opened", for both kinds of reader, as the table states it
  - `OPTIONS` with and without `GET` in its header, without the header, and failing
  - the scope: a parent folder, Unassigned, both kinds of Smart Group with the number left out, and a workflow that the user may not read
  - the order with Team Pins, and that a change or a restore does not move a card
  - no read of all triggers while no list is needed and no card is closed, one per refresh for all tabs otherwise, and none of the checks while only other tabs were open
  - `Escape` with "Delete?", with the drawer, with neither, and on another tab while the drawer is open behind it
  - the card in the drawer is deleted, by the same person and by somebody else
  - the drawer keeps what was typed through a tab change, a new scope, a refresh and a failed save
  - an address that is not `http` or `https` never opens, also when the service sends it
  - the shared Trash with both kinds, its number, and Restore from the list in the drawer
  - `Alt+D` on a Thai layout, while typing, and with a dialog open
- In the service:
  - the 409 answers, the 30 days to the minute, and a new card for a form whose old one has just expired
  - deleting and restoring folders and cards in every order
  - following: renamed, moved to another address, switched off, trigger gone, changed by a person in between, n8n not reachable, caller may not read
  - every condition of the takeover, also a new trigger in the same workflow
  - unlinking a card with a name of 128 characters
  - a database of today and one with the folder trash both migrate without loss
- **In a real n8n**, 2.0.0 and 3.5.6, with an owner and a member. The first real case is a webhook that answers with an HTML summary page. These points were only read or tried in part, and decide details:
  - `POST /rest/webhooks/find`, which was read in the source of 2.0.0 and 3.5.6 and not tried. It names the workflow that answers at an address and starts no run. If it works for a member, use it instead of `OPTIONS`, also because it does not depend on the host of the pages, and instead of the read of all triggers for a takeover
  - otherwise `OPTIONS` in Edge and Firefox too, so far it was tried in Chrome only, and for a webhook that takes only `POST`
  - that the published version of only the workflows with a card shows a changed address and a removed trigger
  - that `reconcile` with `dryRun`, asked by a member, does not call somebody else's workflow deleted. In 2.0.0 it falls back to reading the workflow. If that cannot tell the two apart, a card there counts as deleted only for somebody who may read all workflows
  - that the node id stays when a trigger is renamed in the editor
  - `Alt+D` in Chrome, Edge and Firefox on Windows
- By eye: both themes, 1280 and 1920 pixels wide and 768 high, the drawer open and closed, long Thai names, a screen reader once through adding a card, and the other tabs unchanged.

## Out of Scope

- Workflows that add cards with nobody there, and a way back from an n8n form to a filled-in "Add dashboard".
- A card for every form and webhook by itself.
- Drawing charts, and showing the page inside the Command Hub.
- Private cards, personal pins on cards, and rights per person.
- Sorting by hand, own images as artwork, and an earlier removal from the Trash.
- Checking whether a typed address answers.
- A layout for phones.
