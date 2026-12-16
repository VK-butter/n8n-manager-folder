# ADR-0004: Preact Single-File IIFE Bundle & Open Shadow DOM Isolation

Status: accepted, amended by [ADR-0005](./0005-mascot-as-a-second-bundle.md) (a second, optional bundle)

## Context

`EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js` injects a nonce-stamped synchronous `<script>` tag into n8n's `<head>` under strict `'strict-dynamic'` CSP. The embedded UI must render a stateful nested **Sidebar Tree**, an **Embedded Folder View**, a **Bulk Organizer** modal, and a **Graceful Fallback** toast while inheriting n8n's Dark/Light themes and avoiding any CSS collisions or Vue 3 DOM patch errors.

## Decision

1. **Frontend UI Stack & Single-File Build**:
   - **Preact + TypeScript + Vite (library IIFE build)** outputting a single self-contained `packages/frontend/dist/plugin.js` with CSS bundled inline (`?inline` string) and **zero external runtime imports**.
   - Guarantees offline safety and strict CSP compliance without secondary chunk fetches.

2. **Open Shadow DOM Mount Topology**:
   - **`[data-n8n-folder-tree-host]`**: Attached inside `#side-menu` below native `ProjectNavigation` (`attachShadow({ mode: 'open' })`).
   - **`[data-n8n-folder-view-host]`**: Attached inside the **inner** `main#content` (resolved via `#side-menu -> closest('#sidebar') -> parentElement.querySelector(':scope > #content')`) while hiding native Vue wrappers non-destructively via `data-n8n-fm-hidden="true"`.
   - **`[data-n8n-folder-portal-host]`**: Attached directly to `document.body` for the **Bulk Organizer** modal, Smart Group editor, collapsed `42px` rail flyout, and **Graceful Fallback** corner toast so none are clipped by `overflow: hidden` or `isolation: isolate`.

3. **Styling & Theme Inheritance**:
   - Apply styles inside each Shadow Root via `new CSSStyleSheet()` + `shadowRoot.adoptedStyleSheets`, with automatic fallback to a nonce-stamped `<style>` element (reading `.nonce` IDL property from `meta[property="csp-nonce"]`).
   - Map all plugin colors to layered n8n CSS custom properties (3.x semantic tokens -> 2.x double-dash tokens -> safe fallbacks), so Dark/Light/System theme switches apply instantaneously without JS recalculation.

4. **Per-Browser View Preferences**:
   - Persist local-only UI state in `localStorage['n8n-fm:prefs:v1']`: `{ expandedFolderIds, pluginHidden, showArchived, sortBy, dismissedFallbackVersions }`.

## Consequences

- Complete CSS and DOM boundary between Preact's virtual DOM and n8n's Vue 3 tree prevents `insertBefore`/`parentNode` runtime patch errors.
- Single-file IIFE output keeps `<head>` loading deterministic and lets the **Folder Service** serve the entire frontend from one cached `/_folder-manager/plugin.js` endpoint.
