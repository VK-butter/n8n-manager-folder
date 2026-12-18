# ADR-0004: Preact Single-File IIFE Bundle & Open Shadow DOM Float Modal

Status: accepted (supersedes [ADR-0005](./0005-mascot-as-a-second-bundle.md), amended by [ADR-0006](./0006-command-hub-page-and-sidebar-entry.md) and [ADR-0007](./0007-command-hub-as-the-single-window.md))

## Context

`EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js` injects a nonce-stamped synchronous `<script>` tag into n8n's `<head>` under strict `'strict-dynamic'` CSP. Rather than injecting folder UI into n8n's `#side-menu` or swapping `#content` (keeping n8n's native sidebar clean for future standalone Dashboard and Schedule pages), the **Actopus Mascot** serves as the floating launcher for a centered 2-pane **Folder Modal** accessible from any authenticated route, including `/workflow/:id`.

## Decision

1. **Single-File Bundle (`/_folder-manager/plugin.js`)**:
   - **Preact + TypeScript + Vite (library IIFE build)** compiles `packages/frontend` together with `@n8n-fm/mascot` into one self-contained `packages/frontend/dist/plugin.js` with inline CSS (`?inline`) and **zero external runtime imports**.
   - The Mascot animation loop runs inside its own error guard: if the SVG rig fails, it tears down cleanly and yields to a static floating Actopus launcher button inside the portal Shadow Root so the Folder Modal remains usable.

2. **Open Shadow DOM Mount Topology (Zero Native DOM Injection)**:
   - **`[data-n8n-mascot-host]`**: Floating corner Actopus launcher attached to `document.body` (`attachShadow({ mode: 'open' })`); click or `Enter`/`Space` opens the Folder Modal, drag snaps to any corner, hover exposes Pause & Hide.
   - **`[data-n8n-folder-portal-host]`**: Attached to `document.body` (`attachShadow({ mode: 'open' })`) hosting the centered `min(1140px, 92vw) × 84vh` 2-pane **Folder Modal** (left: Pinned Items / Managed Folders / Smart Groups; right: workflow list & parity actions), sub-modals (**Bulk Organizer**, Smart Group editor, tag editor, delete confirmation), and static fallback launcher. Also toggled globally via `Alt+F` and closed via `Esc` or backdrop click.
   - **`[data-n8n-folder-fallback-toast]`**: Standalone body Shadow Root for the once-per-version **Graceful Fallback** notice.

3. **Styling & Theme Inheritance**:
   - Apply styles inside each Shadow Root via `new CSSStyleSheet()` + `shadowRoot.adoptedStyleSheets`, with automatic fallback to a nonce-stamped `<style>` element (reading `.nonce` IDL property from `meta[property="csp-nonce"]`).
   - Map all plugin colors to layered n8n CSS custom properties (3.x semantic tokens -> 2.x double-dash tokens -> safe fallbacks), so Dark/Light/System theme switches apply instantaneously.

4. **Per-Browser View Preferences**:
   - Persist local-only UI state in `localStorage['n8n-fm:prefs:v1']`: `{ expandedFolderIds, showArchived, sortBy, dismissedFallbackVersions }` and Mascot corner/pause/hide in `localStorage['n8n-fm:mascot:v1']`.

## Consequences

- Zero coupling to n8n's `#side-menu` / `#content` layout eliminates remount race conditions across `DefaultLayout` and `WorkflowLayout` and lets users organize or switch workflows directly while editing a canvas.
- A single `EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js` entry simplifies installation across Docker and native n8n deployments.
