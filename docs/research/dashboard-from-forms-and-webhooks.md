# Research: From an n8n form or webhook to a Dashboard card

**Ticket:** Which ways lead from an n8n form or webhook to a Dashboard card?
**Version:** n8n 3.5.6 Community Edition. Browser tests in Chrome 159.
**Date:** 2026-12-29

**Tested** means run on n8n 3.5.6 on a local machine. **Read** means seen only in the source of n8n 3.5.6 or of this repository. **Inferred** means a conclusion from those. Two later trials went further than this report: [the way back from a form](https://github.com/VK-butter/n8n-manager-folder/issues/55) and [what a second account sees](https://github.com/VK-butter/n8n-manager-folder/issues/57). Where they settle a point, this report says so.

## Answer

Four ways fit. In all of them a person confirms a name and an address in the Command Hub.

| Way | What it needs | When it breaks |
| --- | --- | --- |
| 1. Type or paste an address | An add form, and shared storage for cards. The Folder Service has none today (read). | The workflow is unpublished, or published with another path: the old address gives 404 (tested). Also when n8n's public address changes (inferred). Nothing tells the card. |
| 2. Pick an existing form or webhook | Way 1, the triggers that Schedule already reads, and the address rules of the Form & Webhook tab | As 1. The list holds only workflows that this person may read. No fixed address when the path is an expression or has a part that varies. |
| 3. Come back from a form | Way 1, and a form whose last page redirects to n8n with the name and address | The redirect address is not complete, or the extension does not read the values at once. The trip works, see [the trial](https://github.com/VK-butter/n8n-manager-folder/issues/55). |
| 4. A button that starts a workflow | Way 1, a published form or webhook, and a setting that says which one | As 1 or 3. |

- **Start with 1, then 2.** Way 3 [works in a real n8n](https://github.com/VK-butter/n8n-manager-folder/issues/55).
- **A webhook can be a full HTML page**, with scripts that run.
- **The browser cannot tell such a page from a plain answer.** A person has to choose.

Out of scope, because a person confirms every card: a workflow that registers a card when it runs, a row in an n8n Data Table, a hook file or a custom node in n8n, and cards made automatically from triggers or tags.

## What n8n serves

**Webhook pages**

- A Webhook node returned a complete page as `text/html` in two ways (tested):
  - Respond is "Using 'Respond to Webhook' Node", and that node responds with Text.
  - Respond is "When Last Node Finishes" with First Entry JSON, and the option Property Name names the field that holds the HTML.
- No content type has to be set. n8n sends text as `text/html` by default, a plain `ok` as well (tested).
- **Each visit starts a run.** Three visits made three runs (tested). A visit that n8n refuses, for example at the sign-in, starts none (read). So a card should have no live preview, and nothing may check it with a normal request. `HEAD` gave 404 (tested). An `OPTIONS` request can tell open from closed without a run, see [the second account trial](https://github.com/VK-butter/n8n-manager-folder/issues/57).
- A link needs a webhook that accepts `GET`, which is the default (tested).

**Form pages**

- Opening a form starts no run. Sending it starts one (tested).
- Values in the address fill the fields, as in `/form/new-dashboard?team=Blue`. From Form Trigger 2.4 the key is the field name. In 2.3 it was the label (tested).
- The last page has a new address for each submission, `/form-waiting/<run id>?signature=...` (tested). A card can link to the form, but not usefully to its result.

**The sandbox.** n8n sends this header with webhook and form pages, and with their error pages (tested):

```
Content-Security-Policy: sandbox allow-downloads allow-forms allow-modals
  allow-orientation-lock allow-pointer-lock allow-popups
  allow-popups-to-escape-sandbox allow-presentation allow-scripts
  allow-top-navigation-by-user-activation
  allow-top-navigation-to-custom-protocols
```

`allow-same-origin` is missing, so the page has the origin `null`, also in a normal tab. A workflow cannot replace the header (tested).

| In a page with the sandbox | Result (tested) |
| --- | --- |
| Scripts, sending a form | Work |
| `document.cookie`, `localStorage` | `SecurityError` |
| `fetch` to n8n's `/rest` | Fails |
| `fetch` to a webhook with `credentials: 'include'` | Fails |
| `fetch` to a webhook without credentials | Works when that webhook needs no sign-in and its Allowed Origins is the default. With a list of origins it failed. |

So a page can load fresh data from a second webhook, but it cannot remember anything in the browser.

A form's last page that redirects comes without the header (tested). The hosted chat page and some sign-in pages of forms also differ (read). `N8N_INSECURE_DISABLE_WEBHOOK_IFRAME_SANDBOX` and `N8N_INSECURE_DISABLE_FORM_HTML_SANDBOX` turn it off for all pages of their kind (tested). The Dashboard does not need them.

**Pages with a sign-in.** Basic asks for a password. Header and JWT fail from a link, which cannot send the header (both read). n8n User Auth, for forms from 2.6 and webhooks from 2.2, redirects by default to n8n's own authorization address (tested signed out only).

## Way 2: pick an existing form or webhook

What the browser has (read):

- `listTriggers` in `packages/frontend/src/host/n8n-client.ts` returns the triggers of all workflows that are not archived, in the published version where that differs from the draft. Unpublished workflows are in it too. The picker must leave them out.
- With separate accounts, two people can see different lists, because n8n lists only what each may read ([tested later](https://github.com/VK-butter/n8n-manager-folder/issues/57)). So a shared card has to store the address itself.
- The nodes hold the type, path, method, response mode, sign-in and `webhookId`. A form also has `formTitle`, which can suggest a name for the card. These can be expressions.
- `GET /rest/settings` gives the public address and the path prefixes. The extension already calls it for the time zone, but does not read these yet.

What it cannot tell: a form is always a page, but a webhook is a guess. A page and a plain `ok` can have the same Webhook node, and n8n answers both as `text/html` (tested). The Respond to Webhook node could give a hint, but `listTriggers` drops it, and the workflow list does not say which webhook it belongs to (read). So list the forms and the `GET` webhooks and let the person choose. Calling a webhook to find out would start a run.

**Addresses.** The rules are in [Form & Webhook tab, Addresses](../specs/form-webhook-tab.md#addresses). Three differences were found:

| The spec | Found |
| --- | --- |
| Leaves the prefix of form version 1 to a check in a real n8n | Settled for 3.5.6: `/webhook/<path>/n8n-form` answers, `/form/...` gives 404 (tested) |
| Puts the `webhookId` in front of a **webhook** path with a part that varies | Also true for **forms** (tested with version 2.8) |
| Says the default method is `GET` | With `multipleMethods` on and nothing saved, it is `GET` and `POST` (tested) |

- A path with a part that varies, such as `team/:name`, has no single address. The person has to fill in the value.
- That tab has no button to open a webhook, because opening can run the workflow. A card does open it, so the picker should say so.

## Way 3: come back from a form

1. The person fills in a form and sends it.
2. The workflow makes or finds the page and ends with a Form node set to "Redirect to URL". The address leads to n8n and carries the name and address of the card.
3. The extension reads both and opens the add form filled in. The person confirms.

What is known:

- n8n allows the redirect and leaves the sandbox out for it. The last page held the right link, with its query (tested).
- **The redirect address must be complete.** n8n's own check keeps `https://n8n.example.com/home/workflows?x=1` as it is, also with a part after `#`. It turns `/home/workflows?x=1` into `https:///home/workflows?x=1`, which is broken. The last page of a form then holds that broken link (tested).
- The extension already reads one value from n8n's address at start, in `lifecycle.ts` (read).
- Any link can carry such values. So they may only fill in the add form, never save a card (inferred).

[The trial](https://github.com/VK-butter/n8n-manager-folder/issues/55) ran the whole trip. The values arrive, also through a sign-in, when the extension reads and saves them as soon as it loads.

## Way 4: a button that starts a workflow

- **It opens a form.** The rest is way 3, and the button can fill fields in advance. Prefer this.
- **It calls a webhook** that answers with a name and an address to confirm. A Header or JWT secret would then sit in the browser (read). The workflow does not learn from the n8n session who pressed the button, because n8n removes its own cookies before a Webhook node sees the request (tested).

## Limits

- Tested on 3.5.6 only, and in Chromium only.
- Not run for this report: ways 3 and 4 from start to end, and n8n User Auth with a signed-in user. The two trials named at the top cover these.
- Not known: the size and time of the trigger read on an n8n with real workflows, and what a reverse proxy adds.
