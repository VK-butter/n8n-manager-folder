# Research: can the last page of a form open "Add dashboard" filled in?

**Tested on:** n8n 3.5.6 and 2.44.7, each behind Caddy on one origin, in Chromium, on 2026-12-29. A small probe script stood in for the extension. "Tested" means tried in the browser on both versions. "Read" means only read in the installed code.

## Answer

**Yes.** A form can end with a redirect to `/home/workflows#dashName=…&dashUrl=…` on n8n's own address. A script loaded by n8n can read both values at load, signed in or signed out. Four rules make it reliable:

1. Read the values **at script load**. n8n may remove them a few seconds later.
2. Save them in `sessionStorage` and clear the address bar **at once**. The copy survives sign-in.
3. Use the **#** part, not the query.
4. Give the form the **full address**, with `http://` or `https://`. A path alone leads to a wrong site.

The fallback, a webhook called with `fetch`, works too but is not needed.

## 1. Do the values survive? (tested)

At load, name and card address were complete on every path below. The name was Thai with spaces, `&`, `#`, `+`, `%` and quotes. The card address had its own query and `#`.

| Landing path, signed in | Address bar after 8 seconds |
| --- | --- |
| `/home/workflows?…` | Values still there |
| `/home/workflows#…` | 3.5.6: still there. 2.44.7: gone after 5 to 7 seconds |
| `/?…` and `/#…` | Gone after 6 to 8 seconds, n8n moved on to `/assistant` |
| `/workflow/new?…` / `/workflow/new#…` | Still there / gone. A new workflow is open |

Land on `/home/workflows`. All values were still there after 3 seconds, but the machine was busy, so do not build on these times. When the probe cleared the address at load, it stayed clean, for the query and for the # part.

## 2. Signed out, and which tab (tested)

| Landing | On the sign-in page | After sign-in |
| --- | --- | --- |
| `/home/workflows?…` | Inside n8n's `redirect` parameter | Back in the address, with spaces as `+`. Complete when read with `URLSearchParams` |
| `/home/workflows#…` | **Lost** from the address | `/home/workflows` without values |
| `/?…` | Inside `redirect` | `/assistant` without values |

- **Saving in `sessionStorage` at load works.** The script loads before n8n moves to the sign-in page. The copy was complete after sign-in, also after a reload of the sign-in page. A tab opened by hand does not see it. A tab opened by a script with `window.open` from a tab that holds the copy **gets its own copy**, unless `noopener` is set.
- **n8n does not reload the page after sign-in**, so the script does not run again. The extension must look for the copy when somebody has signed in, not only at load.
- The redirect opens in the **same tab** as the form. A form that was opened in a new tab therefore returns there, not to the tab with the Command Hub (a conclusion, not a separate test).
- The form pages are replaced in the history. One step Back goes to the page before the form, not to the sent form.
- From Submit to landing took about 1.5 seconds. In one run, on a busy machine, six forms still showed "Redirecting" after 7 seconds. Run again alone, the same forms went through.
- A form that asks for the n8n login works too, for a person who is signed in and for one who is signed out. Signed out, n8n shows its sign-in page before the form, and the way back to the form is not lost. The first time, n8n also shows its own permission page. The script loads on both pages, so the extension must show nothing there.

## 3. The form setting (tested)

Workflow: **n8n Form Trigger**, **Edit Fields** (makes `name`, `address`, `home`), **n8n Form**. In the last node: **Page Type** = Form Ending, **On n8n Form Submission** = Redirect to URL, **URL** as an expression:

```
{{ $json.home }}/home/workflows#dashName={{ encodeURIComponent($json.name) }}&dashUrl={{ encodeURIComponent($json.address) }}
```

`home` is n8n's address as text, or `{{ $execution.resumeFormUrl.split('/form-waiting')[0] }}`, which also worked. That one is n8n's address for forms. If the editor has another address, write it as text.

| URL in the last node | Result |
| --- | --- |
| Full address, both values encoded | Works |
| Full address, Thai name with a space not encoded | Works, the browser encodes it |
| Full address, card address not encoded | **Card address is cut** at its first `&` |
| Path only | **Wrong site.** n8n puts `https://` in front, and the browser goes to `https://home/workflows` |
| `javascript:…` | n8n refuses it with an error page |

| Length of the card address | # part | Query |
| --- | --- | --- |
| 2000 and 8000 | Works | Works, 8000 also through sign-in |
| 15000 | Not tried | Works |
| 40000 | Works | Not tried |
| Name of 2000 Thai letters, 18000 characters once encoded | Works | **Error 431** |

The 431 comes from n8n itself: asked directly, without Caddy, it accepted a query of 16000 characters and refused 17000. Login cookies count too, so less may fit in practice. The browser never sends the # part to a server, so this limit does not apply to it, and it does not show in a proxy's log. Do not name a value `redirect`: n8n uses and removes that name (read).

## 4. What the extension must do

A link on another site delivered the same values just as the form did (tested). The sending page (`document.referrer`) was different, but it can be missing, so do not decide by it. Treat the values as a suggestion from a stranger. These rules follow from that. Only reading, saving and clearing were tried.

- **Confirm:** only open "Add dashboard" filled in, and say that a link filled it in. A person presses the button. The button does not have the focus.
- **`http` and `https` only:** check `new URL(value).protocol`, and again when the card is opened. Refuse the rest and say so.
- **Show the full address** as text, never as HTML, and never shortened without a way to see it all.
- **Clear the address bar** at load with `history.replaceState`. Take out only our two values.
- **Use the copy once.** Delete it when the window opens, and drop it when it is old, so that it does not appear for the next person in that tab. Open cards and forms with `noopener`, so that the new tab does not take a copy along.
- **Limit the length**, and say when it is passed. Do not cut silently.

## Fallback: a webhook called with `fetch` (short test, signed in)

- GET and POST to `/webhook/…` on n8n's own origin returned `{name, url}`, without a CORS setting. An n8n on another port answered too, with default settings.
- The webhooks had no sign-in of their own, and the workflow did not see n8n's login cookie. A workflow that is not published gives 404.
- An answer after 20 seconds arrived; longer was not tried. The extension would also have to know the webhook's address. Part 4 holds here too.

## Not tried

- Other browsers, phones, other n8n versions, n8n under a sub-path, and the real extension.
- `fetch` while signed out.
- Two-factor and single sign-on. In 3.5.6 the single sign-on code drops a return address over 2048 bytes (read).
- The redirect option of the Form Trigger itself. It is prepared when the form is shown, so it cannot hold values made after Submit (read).
