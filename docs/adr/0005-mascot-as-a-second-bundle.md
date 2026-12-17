# ADR-0005: The Mascot Is a Second, Optional Bundle

Status: superseded by [ADR-0004](./0004-frontend-bundle-and-shadow-dom.md) (merged into single `plugin.js` bundle with Actopus as the Folder Modal launcher)

## Context

The **Mascot** is an animated figure that floats over the **Host UI** and shows what the current run is doing. It is decoration: not everybody who keeps workflows in folders wants it, and it must never cost anybody their folders.

ADR-0004 builds the whole embedded UI into one file and serves it from one endpoint, `/_folder-manager/plugin.js`. With the Mascot inside that file, every installation would load it (17 KB on top of 33 KB, gzipped), and a fault in either part could take down the other. n8n can also load several files: it adds one nonce-stamped `<script>` for each URL in `EXTERNAL_FRONTEND_HOOKS_URLS`, separated by `;`.

## Decision

1. **A bundle of its own**:
   - `packages/mascot` builds `packages/mascot/dist/mascot.js` by the rules of ADR-0004: one self-contained IIFE, no runtime imports, an open Shadow Root (`[data-n8n-mascot-host]`) with `adoptedStyleSheets`.
   - The **Folder Service** serves it at `/_folder-manager/mascot.js`, the same way as `plugin.js`.
   - This amends ADR-0004: each bundle is still a single file, but the frontend now comes from two endpoints.

2. **Opt-in per installation**:
   - The URL in `EXTERNAL_FRONTEND_HOOKS_URLS` is the switch. The two bundles share no code and no state, load in any order, and each works without the other.

3. **Drawn in code**:
   - The figure is inline SVG, and every loop is a pure function of time. That needs no animation runtime and no image requests, and lets any loop fade into any other.

4. **Run states come from n8n's live messages**:
   - The Mascot listens to the `push` store, which is private to n8n. The public hooks do not say enough: `pushConnection.executionFinished` stays silent for runs that are not saved and does not name its workflow, and no hook reports that a run waits.
   - If the store is not where it is expected, the hooks take over and only those details are lost.

5. **Failure**:
   - Every way into the Mascot's code (hooks, messages, events, timers, frames) goes through one guard. At the first error the Mascot removes itself and leaves one console warning. It shows no notice and does not set off the **Graceful Fallback** of the folder UI.

6. **View Preferences**:
   - Corner, hidden and paused are kept in `localStorage['n8n-fm:mascot:v1']`. The folder UI holds `n8n-fm:prefs:v1` in memory and writes it back whole, so a shared key would lose changes.

## Consequences

- Switching the Mascot on or off for everybody takes a change to n8n's environment and a restart. Each person can hide or pause it in their own browser at any time.
- A new n8n version may move the `push` store or rename the elements that the Mascot keeps clear of (canvas, node panel, node list, notifications). Either one costs it precision, not the folder UI, but both belong on the checklist for an n8n upgrade.
- `<head>` holds one more render-blocking script, which the [hooks research](../research/frontend-hooks-and-dom.md) advised against. The browser fetches both at the same time, so a hung **Folder Service** holds n8n up no longer than it does with `plugin.js` alone: until the proxy gives up, 10 s in `dev/Caddyfile`.
- Builds, tests and the Docker image cover one more package.
