# Research: What a second n8n account sees of a linked form or webhook

**Question:** On an unlicensed n8n where people have separate accounts, what does a second account see of the form or webhook behind a Dashboard card?
**Tested on:** `n8nio/n8n:3.5.6` and `n8nio/n8n:2.44.7`, Community plan, no licence, one owner and one member. All answers below were the same on both unless noted.
**Read only:** the source inside those two images, and inside `n8nio/n8n:2.0.0`.

## Answer

- **The page opens for everyone.** A published webhook page or form without a sign-in answers the same to the owner, a member and somebody who is signed out.
- **The workflow behind it does not.** The owner can read every workflow. A member can read only their own. So a member's browser cannot look up the name or the address in the owner's workflow, or whether that workflow is switched off or archived.
- **"May not read" and "is gone" can be told apart**, by the status of `GET /rest/workflows/:id`: 403 against 404. `/exists` tells them apart too. The workflow list does not.
- **Opening the address does not tell why it is closed.** Switched off, archived, deleted and never existed all give the same 404. A page script can ask whether an address is open or closed, for any viewer and without starting a run (section 4).
- So a card has to carry its own name and address. A workflow id alone works only for the owner and for the person who made the workflow.

## How it was tested

The member had workflow A, the owner had workflow B. Each had a webhook that answers with an HTML page, and a form. Both were published. The member joined through an invitation, accepted with the call that n8n's own page uses.

The requests were those of `packages/frontend/src/host/n8n-client.ts`, plus the exists check of the Folder Service, sent directly to n8n with each person's session. They were sent by a script. The pages, and the check whether an address is open, were also tried in headless Chrome, signed out. The extension was not loaded. Extra workflows were created and taken through published, switched off, archived and deleted, once for each person. An id and a path that never existed were the control.

## 1. Who can read whose workflow (tested)

| Request | Owner reads the member's A | Member reads the owner's B |
| --- | --- | --- |
| Workflow list | In the list, with the name of its home project | Not in the list, and not in `count` |
| Trigger read (list with `nodes`) | In the list, with its nodes | Not in the list |
| `GET /rest/workflows/:id` | 200 | **403** "User is missing a scope required to perform this action" |
| `/rest/workflows/:id/exists` | `true` | `true` |

A member who picks an existing form or webhook can therefore pick only from their own workflows. The owner can pick from all. Sharing a workflow, which would change this, is refused without a licence (403, tested).

## 2. Who can open the page (tested)

| Page | Owner | Member | Signed out |
| --- | --- | --- | --- |
| Webhook of either person | 200, the HTML page | 200, the same | 200, the same |
| Form of either person, no sign-in | 200 | 200 | 200 |
| The owner's form that asks for an n8n login | Opens, after one confirmation the first time | Opens, after one confirmation the first time | n8n's sign-in page |

- With the n8n login on a form, n8n asks each person to confirm once for each form, also when they are signed in. The second visit opened the form without asking. How long n8n remembers this was not tested. Being unable to read the workflow did not matter to the member.
- The confirmation was sent with HTTP calls, not clicked. The sign-in page was seen in Chrome. Signing in there and coming back to the form was not tried.
- A form without a sign-in can also be submitted by the other person and by somebody who is signed out. Each time it started a run.
- This holds for webhooks that accept `GET`. A published webhook that accepts only `POST` gives 404 when it is opened as a page: "not registered for GET requests. Did you mean to make a POST request?"

## 3. Switched off, archived, deleted (tested)

What the **member** gets for the **owner's** workflow:

| State | List and trigger read | `GET` by id | `/exists` |
| --- | --- | --- | --- |
| Published | absent | 403 | `true` |
| Switched off | absent | 403 | `true` |
| Archived | absent | 403 | `true` |
| Deleted | absent | **404** | **`false`** |
| Never existed | absent | 404 | `false` |

What the **owner** gets for the **member's** workflow, which is also what each person gets for their own:

| State | List | `GET` by id | `/exists` |
| --- | --- | --- | --- |
| Published | there, active | 200, active | `true` |
| Switched off | there, not active | 200, not active | `true` |
| Archived | there, `isArchived` | 200, `isArchived` | `true` |
| Deleted | absent | 404 | `false` |

- From these requests a member can learn "it exists, but you may not read it" and "it is gone". They do not show a member whether it is published, switched off or archived.
- Absent from the list proves nothing. For a member it means "not yours" or "gone".
- Use the status, not the text. For a deleted workflow the owner's 404 says "you can only access workflows owned by you", which is misleading there.
- Without a session, `/exists` answers 401. That is a third case and must not be read as "gone".
- n8n deletes only an archived workflow (400 otherwise), and refuses a published one (409). So a deleted workflow was closed before.
- In 2.0.0 there is no `/exists`. The code that gives 403 or 404 for `GET` by id is there too. Read in source only.

## 4. What the page address answers (tested)

| State | Webhook address | Form address |
| --- | --- | --- |
| Published | 200, the page | 200, the form |
| Switched off, archived, deleted, never existed | 404, JSON: the webhook "is not registered" | 404, HTML page "Problem loading form" |

- The answers are the same for owner, member and signed out. Somebody who opens a card of a closed webhook sees raw JSON. A closed form at least shows a readable page.
- n8n opens and closes an address a moment after it answers the request. It took up to about 0.4 seconds in 15 changes on each version.
- **An address is not tied to one workflow.** While the owner's workflow was on, the member could not publish the same path (409). This holds only once the address is open. When the member published the same path at once after the owner, both got 200 every time, and both workflows counted as published, but the address kept showing the owner's page. With a pause of one second the member got 409. After the owner switched it off, the member could, and the same address then showed the member's page. The owner could not switch theirs on again (409).
- **An address can move.** After the owner published a version with a new path, the old address gave 404 and the new one worked. A saved draft alone changed nothing. A card with the old address does not notice, and a member cannot look up the new one.
- **Checking a form is harmless, checking a webhook is not.** A `GET` on the form started no run. A `GET` on the webhook started one. `HEAD` gave 404 for open pages too.
- **`OPTIONS` tells open from closed without a run.** The browser gets 204 for both, but the header `Access-Control-Allow-Methods` differs: `OPTIONS, GET` for an open webhook, `OPTIONS, GET, POST` for an open form, and only `OPTIONS` for a closed address. A page script on n8n's own origin can do this with `fetch(address, { method: 'OPTIONS' })`; in Chrome it told published addresses from ones that never existed. Switched off, archived and deleted were tested by script and answer like never existed. The request needs an `Origin` header, which the browser adds itself; without it the methods are missing. In Chrome it was tried signed out; sent by script, the owner, the member and a signed-out visitor got the same answer. This is a side effect of how n8n answers browsers, not a documented check. It says that something answers at the address, not which workflow.

## 5. Instance admin

- Not possible without a licence (tested). Changing the member's role gave 403 "Plan lacks license for this feature". Inviting somebody as admin gave 403 as well. The member stayed a member.
- With a licence, an admin should see what the owner sees: in the source the admin's rights are a copy of the owner's, including reading and listing all workflows. Read in source, not tested.

## What a card must keep to work for everyone

These are facts, not a design.

1. **Its name.** A member cannot read the workflow's name.
2. **The address itself.** It is the only thing that works for everybody. It has to be stored when the card is added, by somebody whose browser can read it, because it cannot be worked out later for each viewer.
3. **Whether it is a form, a webhook or a typed address.** The viewer cannot look it up in the workflow, and an ordinary `GET` is harmless for a form only.
4. **The workflow id and the trigger's node id, if it was picked,** as an extra. With them, somebody who may read the workflow can see that it is off, archived or has a new address. Everybody who is signed in to n8n can tell that it was deleted. They cannot replace the address.

What a card cannot promise: the same state for every viewer. For a closed address a member can get "closed, and you may not see why" where the owner gets "switched off" or "archived". And a page that answers is not proof that it is still the page that was linked.

## Limits

- Not tested: other versions, a licensed n8n, shared projects, forms and webhooks with basic auth, header auth or JWT, paths with a part that varies, n8n with several processes, and page addresses on another host than the editor.
- The `OPTIONS` check was tried in Chrome only.
- The extension was not loaded.
- The admin's view and the notes on 2.0.0 come from source only.
