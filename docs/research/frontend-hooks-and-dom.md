# Research: `EXTERNAL_FRONTEND_HOOKS_URLS` Loading, DOM Mounting, and Theme/Collapse Integration

**Ticket:** [Research n8n EXTERNAL_FRONTEND_HOOKS_URLS loading, DOM mounting, and theme/collapse integration](https://github.com/VK-butter/n8n-manager-folder/issues/2)  
**Map:** [Wayfinder: Embedded Sidebar Folder & Grouping Plugin for n8n Community Edition](https://github.com/VK-butter/n8n-manager-folder/issues/1)  
**Primary Sources Verified:** `n8n-io/n8n` at tags `n8n@3.6.4` (current 3.x), `n8n@2.50.12` (current 2.x), and `n8n@2.0.0` (early 2.x baseline).

---

## 1. Summary & Target Version Scope

- `EXTERNAL_FRONTEND_HOOKS_URLS` remains an actively maintained, zero-fork injection surface across `n8n@2.0.0`, `n8n@2.50.12`, and `n8n@3.6.4`.
- Starting in `n8n@3.0.0`, n8n enforces a strict per-request nonce Content-Security-Policy (`'strict-dynamic'`) by default; n8n automatically stamps `EXTERNAL_FRONTEND_HOOKS_URLS` `<script>` tags with the request nonce in `n8n@2.50.12` and `n8n@3.6.4`, allowing zero-config execution when served same-origin (or from an origin reachable by the browser).
- The Host UI layout evolved between `n8n@2.0.0` (flat `#app-grid`) and `n8n@2.50.12` / `n8n@3.6.4` (nested `<BaseLayout>` inside `<AppLayout>`), introducing **two `#content` elements in the DOM**. Safe anchor resolution must resolve `#content` relative to `#side-menu`'s `#sidebar` sibling rather than `document.querySelector('#content')`.
- Wrapping the **Sidebar Tree** and **Embedded Folder View** in open **Shadow DOM** containers gives full CSS isolation while automatically inheriting n8n's `data-theme` and `prefers-color-scheme` CSS custom properties across 2.x and 3.x.

---

## 2. `EXTERNAL_FRONTEND_HOOKS_URLS` Loading & Execution Timing

### Mechanism in n8n CLI Startup

At startup, n8n's `start` command runs `generateStaticAssets()` to compile `editor-ui`'s `index.html` into `staticCacheDir`:

- **Source (`n8n@3.6.4`):** [`packages/cli/src/commands/start.ts#L165-L207`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/cli/src/commands/start.ts#L165-L207)
- **Source (`n8n@2.50.12`):** [`packages/cli/src/commands/start.ts#L166-L206`](https://github.com/n8n-io/n8n/blob/n8n@2.50.12/packages/cli/src/commands/start.ts#L166-L206)
- **Source (`n8n@2.0.0`):** [`packages/cli/src/commands/start.ts#L150-L178`](https://github.com/n8n-io/n8n/blob/n8n@2.0.0/packages/cli/src/commands/start.ts#L150-L178)
- **Template:** [`packages/frontend/editor-ui/index.html`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/index.html)

`start.ts` reads `this.globalConfig.externalFrontendHooksUrls` (configured via `EXTERNAL_FRONTEND_HOOKS_URLS`), splits on `;`, and replaces `</title>` in `index.html` with `</title>` followed by concatenated `<script>` tags:

- In `n8n@2.50.12` and `n8n@3.6.4`:
  ```html
  <script nonce="{{CSP_NONCE}}" src="${curr}"></script>
  ```
  where `HTML_NONCE_PLACEHOLDER = '{{CSP_NONCE}}'` ([`packages/@n8n/constants/src/csp.ts#L6`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/@n8n/constants/src/csp.ts#L6)).
- In `n8n@2.0.0`:
  ```html
  <script src="${curr}"></script>
  ```
  (no nonce attribute placeholder).

### Exact Script Execution Order in `<head>`

In [`packages/frontend/editor-ui/index.html`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/index.html), the compiled `<head>` executes in this order:

1. `%CONFIG_TAGS%` &rarr; `<meta name="n8n:config:rest-endpoint">` and `<meta name="n8n:config:sentry">`
2. `/{{BASE_PATH}}/static/prefers-color-scheme.css`
3. `/{{BASE_PATH}}/static/base-path.js` and `/{{BASE_PATH}}/static/posthog.init.js`
4. `<title>...</title>` + **injected `EXTERNAL_FRONTEND_HOOKS_URLS` `<script>` tag(s)** (no `async`, no `defer`)
5. Embedded `window.__n8nSettings` `<script nonce="...">` (inserted just before `</head>` at request time by `server.ts`)
6. `<body>` &rarr; `<div id="app"></div>` &rarr; `<script type="module" src="/src/main.ts"></script>`

### Practical Implications for `n8n-manager-folder`

1. **Synchronous pre-Vue hook registration:** Because the injected `<script>` runs synchronously in `<head>` *before* `src/main.ts` executes, `window.n8nExternalHooks` can be populated synchronously at top-level evaluation, guaranteeing we receive the initial `main.routeChange` event on first load.
2. **DOM is not ready at evaluation time:** `document.body`, `#n8n-app`, `#sidebar`, and `#side-menu` do not exist when the hook script first runs. DOM mounting must defer until `DOMContentLoaded` and track layout changes via `MutationObserver` + `main.routeChange`.
3. **Single same-origin entry bundle:** Multiple URLs are supported via `;`, but configuring a single entry URL (`EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js`) minimizes startup HTML bloat and synchronous blocking.
4. **Boot-blocking risk:** Because `<script src="/_folder-manager/plugin.js">` is render-blocking in `<head>`, a hung upstream response from the **Folder Service** would delay the Host UI. The **Folder Service** should serve `/_folder-manager/plugin.js` quickly with appropriate caching/ETag headers, and reverse-proxy routing should fail fast rather than stall.

---

## 3. CSP & Nonce Behavior (`<meta property="csp-nonce">` & `'strict-dynamic'`)

### Policy Evolution & Enforcement

- **Default Enforced Policy (`n8n@3.0.0+`):**  
  `script-src {{NONCE}} 'strict-dynamic' 'unsafe-eval'; object-src 'none'; base-uri 'none'`  
  ([`packages/@n8n/config/src/configs/content-security-policy.ts#L10`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/@n8n/config/src/configs/content-security-policy.ts#L10), [`packages/cli/BREAKING-CHANGES.md#L164-L168`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/cli/BREAKING-CHANGES.md#L164-L168)).
- Before `3.0.0`, n8n sent this policy as `Content-Security-Policy-Report-Only`. Starting in `3.0.0`, `Content-Security-Policy` is enforced by default (configurable via `N8N_CONTENT_SECURITY_POLICY`, or `{}` to disable).
- **Per-request nonce generation:** [`createContentSecurityPolicyMiddleware`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/cli/src/middlewares/content-security-policy.ts#L112-L164) lazily generates a 16-byte `base64url` nonce per request (`res.locals.cspNonce`).
- **Template stamping:** [`historyApiHandler`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/cli/src/server.ts#L492-L552) splits the compiled `index.html` once on `{{CSP_NONCE}}` and joins with `res.locals.cspNonce` on every HTML response.

### Reading the Nonce at Runtime

- Vite bakes `<meta property="csp-nonce" nonce="{{CSP_NONCE}}">` into `index.html` via `html: { cspNonce: HTML_NONCE_PLACEHOLDER }` ([`packages/frontend/editor-ui/vite.config.mts#L239`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/vite.config.mts#L239)).
- n8n's own code reads the active page nonce via the DOM `.nonce` IDL property ([`packages/frontend/editor-ui/src/features/agents/components/skillMermaidRenderer.ts#L47`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/features/agents/components/skillMermaidRenderer.ts#L47)):
  ```ts
  const nonce =
    document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce ||
    document.currentScript?.nonce ||
    '';
  ```
  > **Important:** Always read `.nonce` (the IDL property), **not** `.getAttribute('nonce')`. Browsers clear the HTML `nonce` attribute after parsing while keeping `.nonce` populated.

### Dynamic Sub-Scripts & CSS Compatibility

- **Dynamic scripts:** Because the `<script>` from `EXTERNAL_FRONTEND_HOOKS_URLS` carries the valid request nonce and the default CSP contains `'strict-dynamic'`, any sub-scripts loaded via `document.createElement('script')` by our bundle are allowed automatically. Explicitly copying `script.nonce = nonce` (when non-empty) also preserves compatibility if an operator configures a custom nonce-only CSP without `'strict-dynamic'`.
- **Stylesheets & `<style>`:** Default CSP omits `style-src`, so external `<link rel="stylesheet" href="/_folder-manager/...">`, inline `<style>`, and Shadow DOM `adoptedStyleSheets` all work without restriction. For defense-in-depth under custom `style-src 'nonce-...'` headers:
  - Prefer `CSSStyleSheet` + `shadowRoot.adoptedStyleSheets` (or same-origin `<link>` / nonce-stamped `<style nonce="...">` when `adoptedStyleSheets` is avoided).

---

## 4. Host UI Version Detection & Runtime Signals

| Signal | Availability Timing | Auth Required? | Reliability & Contents | Primary Source |
| :--- | :--- | :--- | :--- | :--- |
| `<meta name="n8n:config:sentry" content="<b64>">` | Immediate in `<head>` (synchronous) | No | **Primary.** Always generated regardless of Sentry DSN. Decodes to JSON `{ dsn, environment, serverName, release: "n8n@<N8N_VERSION>" }`. | [`packages/cli/src/commands/start.ts#L144-L162`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/cli/src/commands/start.ts#L144-L162) |
| `<meta name="n8n:config:rest-endpoint" content="<b64>">` | Immediate in `<head>` (synchronous) | No | Base64-encoded REST endpoint prefix (default `"rest"`), useful for knowing the Host UI's API path prefix. | [`packages/cli/src/commands/start.ts#L152-L162`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/cli/src/commands/start.ts#L152-L162) |
| `window.__n8nSettings` | After `<head>` parses | No | **Does NOT include `versionCli`.** Embeds `PublicFrontendSettings` only (`defaultLocale`, `userManagement`, `sso`, `authCookie`, `previewMode`, `enterprise`, `communityNodesEnabled`, `activeModules`, `expressionEngine`). | [`packages/cli/src/services/frontend.service.ts#L743-L788`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/cli/src/services/frontend.service.ts#L743-L788) |
| `store` argument in `window.n8nExternalHooks` (`useWebhooksStore`) | On hook execution (`main.routeChange`, etc.) | Partial (populated after `/rest/settings`) | Exposes `store.settings.versionCli`, `store.isFoldersFeatureEnabled`, `store.currentUser`, `store.sidebarMenuCollapsed`, `store.appliedTheme`. | [`packages/frontend/editor-ui/src/app/stores/webhooks.store.ts`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/stores/webhooks.store.ts) |

### Recommended Layered Version Detection

1. **At script evaluation:** Decode `<meta name="n8n:config:sentry">` with `atob()` + `JSON.parse()` and match `release` against `/^n8n@(\d+)\.(\d+)\.(\d+)/`.
2. **After Vue boot:** Cross-check `store?.settings?.versionCli` inside `main.routeChange` as a secondary signal if the meta tag is missing or altered by a proxy.

---

## 5. Vue 3 SPA Routing Lifecycle & `window.n8nExternalHooks`

### Hook Runner Contract

- **Source:** [`packages/frontend/editor-ui/src/app/composables/useExternalHooks.ts`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/composables/useExternalHooks.ts), [`packages/frontend/editor-ui/src/app/types/externalHooks.ts`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/types/externalHooks.ts)
- `window.n8nExternalHooks` is organized as `{ [resource]: { [operator]: Array<(store, metadata) => void | Promise<void>> } }`.
- `runExternalHookInternal` passes `store = useWebhooksStore()` as the first argument and event `metadata` as the second.
- **Note:** `runExternalHookInternal` awaits each hook in a `for...of` loop **without a surrounding `try/catch`**. Our registered callbacks **must never throw or reject**; every callback must wrap its body in `try/catch` and activate **Graceful Fallback** on unexpected errors.

### Useful Events for `n8n-manager-folder`

- `main.routeChange`: Invoked in `router.afterEach((to, from) => void useExternalHooks().run('main.routeChange', { from, to }))` ([`packages/frontend/editor-ui/src/app/router.ts#L1197-L1207`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/router.ts#L1197-L1207)). Fires on initial route resolution and every SPA route change. Provides `{ to, from }` and live `store`.
- `workflow.open`, `workflow.afterUpdate`, `workflow.published`, `workflow.unpublished`: Useful for refreshing active item highlights or **Smart Group** counts/states when workflows are edited or published without polling.

### Route-to-Layout Mapping & Layout Remounting Pitfall

In `n8n@2.50.12` and `n8n@3.6.4`, [`AppLayout.vue`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/components/app/AppLayout.vue) swaps the active layout component based on `route.meta.layout`:

| Layout | Routes | Renders `#side-menu`? | Primary Source |
| :--- | :--- | :--- | :--- |
| `default` (`DefaultLayout`) | `/home/*` (Overview), `/projects/*`, `/templates/*`, `/insights`, `/workflow/:id/history` | **Yes** (`<AppSidebar />`) | [`DefaultLayout.vue`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/layouts/DefaultLayout.vue) |
| `workflow` (`WorkflowLayout`) | `/workflow/new`, `/workflow/:workflowId/:nodeId?`, `/workflow/:workflowId/executions`, `/workflow/:workflowId/evaluation`, `/workflow/:workflowId/debug/:executionId` | **Yes** (unless `isCanvasOnly`) | [`WorkflowLayout.vue`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/layouts/WorkflowLayout.vue) |
| `settings` (`SettingsLayout`) | `/settings/*` | **No** (`<SettingsSidebar />`) | [`SettingsLayout.vue`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/layouts/SettingsLayout.vue) |
| `auth` (`AuthLayout`) | `/signin`, `/setup`, `/signup`, `/forgot-password`, `/mfa` | **No** | [`router.ts#L517-L611`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/router.ts#L517-L611) |
| `demo` / `chat` / `instanceAi` / `agentChat` | Demo preview & standalone AI chat pages | **No** (not standard `MainSidebar`) | [`AppLayout.vue#L8-L17`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/components/app/AppLayout.vue#L8-L17) |

> **Critical Lifecycle Finding:** Moving between Overview (`DefaultLayout`) and the workflow canvas (`WorkflowLayout`) **unmounts and remounts `<AppSidebar />` (`#side-menu`) and its sibling `<main id="content">`**. The **Sidebar Tree** mount controller must watch for `#side-menu` detachment/re-insertion (via `MutationObserver` + `main.routeChange`) and cleanly re-attach without duplicating mounts or leaking observers.

---

## 6. Left-Sidebar DOM Anchors, Dual-`#content` Pitfall, and Collapse/Expand Integration

### DOM Hierarchy Comparison (2.0.0 vs 2.50.12 / 3.6.4)

- **`n8n@2.0.0`** ([`App.vue`](https://github.com/n8n-io/n8n/blob/n8n@2.0.0/packages/frontend/editor-ui/src/app/App.vue)):
  ```text
  div#n8n-app
   └─ div#app-grid
       ├─ div#sidebar  ──▶ N8nResizeWrapper#side-menu
       └─ div#content  ──▶ div._contentWrapper_<hash> ──▶ <RouterView />
  ```
- **`n8n@2.50.12` & `n8n@3.6.4`** ([`App.vue`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/App.vue), [`BaseLayout.vue`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/layouts/BaseLayout.vue)):
  ```text
  div#n8n-app.app-grid (outer BaseLayout)
   └─ main#content (OUTER #content — wraps the entire active layout!)
       └─ div._contentWrapper_<hash>
           └─ div.app-grid (inner BaseLayout inside DefaultLayout / WorkflowLayout)
               ├─ header#header (only in WorkflowLayout)
               ├─ aside#sidebar ──▶ N8nResizeWrapper#side-menu
               └─ main#content (INNER #content — main view slot!)
                   └─ div._contentWrapper_<hash> ──▶ <RouterView />
  ```

### Critical Pitfall: Duplicate `#content` IDs

Because `n8n@2.50.12` and `n8n@3.6.4` nest `BaseLayout` inside `App.vue`'s outer `BaseLayout`, there are **two `#content` elements** in the document:
- `document.querySelector('#content')` and `document.getElementById('content')` return the **outer** `<main id="content">`, which encloses `#sidebar` and `#side-menu`. Replacing or hiding it would hide the sidebar itself.

### Cross-Version Safe Anchor Resolution

Resolve anchors relative to `#side-menu`, which works identically across `2.0.0`, `2.50.12`, and `3.6.4`:

1. **Sidebar root:** `const sideMenu = document.getElementById('side-menu')`
2. **Sidebar grid slot:** `const sidebarSlot = sideMenu?.closest('#sidebar')`
3. **Inner main content slot:**
   ```ts
   const mainContent = sidebarSlot?.parentElement?.querySelector(':scope > #content') ?? null;
   ```
   This resolves the inner `<main id="content">` in `2.50.12` / `3.6.4` and the single `<div id="content">` in `2.0.0`.
4. **Sidebar Tree insertion point inside `#side-menu`:**
   - [`MainSidebar.vue`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/components/MainSidebar.vue#L186-L227) renders:
     1. `<MainSidebarHeader>`
     2. `<div class="_scrollAreaWrapper_<hash>">` &rarr; `<N8nScrollArea>` &rarr; `<ProjectNavigation>` (contains `[data-test-id="project-home-menu-item"]`)
     3. Optional experiment entry, `<BottomMenu>`, `<MainSidebarSourceControl>`, `<MainSidebarAccountMenu>`
   - Avoid hashed CSS module class names (`_scrollAreaWrapper_<hash>`, `_sideMenuCollapsed_<hash>`). Locate the scroll container structurally via `sideMenu.querySelector('[data-test-id="project-home-menu-item"]')` or insert the **Sidebar Tree** host element directly inside `#side-menu` as a flex sibling after the scroll-area wrapper (or inside the scroll area after `ProjectNavigation`), preserving `min-height: 0` flex scrolling without disturbing `N8nResizeWrapper` or bottom menus.

### Collapse / Expand & Resize State

- **Dimensions & Keybinding:** [`useSidebarLayout.ts`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/composables/useSidebarLayout.ts#L5-L7) defines `COLLAPSED_MAIN_SIDEBAR_WIDTH = 42`, `MIN_SIDEBAR_WIDTH = 200`, `MAX_SIDEBAR_WIDTH = 500`. Pressing `[` (`bracketleft`) toggles collapse ([`MainSidebar.vue#L179-L181`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/components/MainSidebar.vue#L179-L181)).
- **Persistence:** [`ui.store.ts`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/stores/ui.store.ts#L129-L135) stores `'sidebar.collapsed'` and `'N8N_SIDEBAR_WIDTH'` in `localStorage`.
- **Reliable Collapse Detection:** Do **not** match hashed class names (`_sideMenuCollapsed_<hash>`). Instead, attach a `ResizeObserver` to `#side-menu`:
  - `width <= 64` &rarr; collapsed (`42px` rail)
  - `width >= 150` &rarr; expanded
  - Cross-check `store?.sidebarMenuCollapsed` when available.
  - Because `ResizeObserver` reacts directly to rendered width, it handles `[` shortcut toggles, header collapse button clicks, drag-resize collapse (`x < 100`), and auto-expand experiments uniformly.

---

## 7. Dark / Light Theme Parity & Shadow DOM vs Scoped CSS Isolation

### How n8n Applies Themes

- [`applyThemeToBody()`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/stores/ui.utils.ts#L4-L10) sets `document.body.setAttribute('data-theme', 'light' | 'dark')` or removes `data-theme` when `'system'` is chosen (persisted under `localStorage` key `'N8N_THEME'`).
- [`_tokens.scss`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/@n8n/design-system/src/css/_tokens.scss#L1251-L1275) applies variables on `:root`, `[data-theme='light']`, `[data-theme='dark']`, and `@media (prefers-color-scheme: dark) { body:not([data-theme]) { ... } }`.

### Cross-Version CSS Custom Property Strategy (2.x &rarr; 3.x)

- `n8n@2.0.0` introduced double-dash tokens (`--color--background--light-2`, `--color--text`, `--color--primary`) with legacy single-dash fallbacks.
- `n8n@3.6.4` added semantic tokens (`--background--surface`, `--background--subtle`, `--background--hover`, `--background--active`, `--text-color`, `--text-color--subtle`, `--border`, `--border-color`, `--icon-color`, `--menu--color--background`) while retaining legacy tokens via `@include tokens-legacy.theme-legacy`.
- Map plugin CSS variables with layered `var()` fallbacks (3.x semantic &rarr; 2.x double-dash &rarr; safe fallback):
  - Sidebar background: `var(--menu--color--background, var(--color--background--light-2, var(--background--surface, #fbfcfe)))`
  - Main surface background: `var(--background--surface, var(--color--background--light-3, #ffffff))`
  - Subtle / hover surface: `var(--background--hover, var(--color--background--light-1, rgba(0, 0, 0, 0.04)))`
  - Primary text: `var(--text-color, var(--color--text--shade-1, var(--color--text, #1f2937)))`
  - Subtle text: `var(--text-color--subtle, var(--color--text--tint-1, #6b7280))`
  - Border: `var(--border, 1px solid var(--border-color, #e5e7eb))`
  - Brand accent: `var(--background--brand, var(--color--primary, #ff6d5a))`
  - Font family: `var(--font-family, system-ui, -apple-system, sans-serif)`

### Recommendation: Open Shadow DOM (`attachShadow({ mode: 'open' })`)

Use an **open Shadow Root** for the **Sidebar Tree** host, the **Embedded Folder View** host, and any top-level modal/popover portal (e.g., **Bulk Organizer**):

- **Automatic theme inheritance:** CSS custom properties (`--*`) defined on `document.body` / `:root` cascade natively into Shadow DOM hosts, so toggling Light/Dark/System themes updates all plugin colors instantly with zero JS style recalculation.
- **Complete CSS isolation:** Protects plugin UI from n8n's `reset.scss` / Element Plus / Tailwind classes and ensures plugin styles cannot leak into n8n's workflow canvas, NDV, or modals.
- **Clean CSP story:** Supports `shadowRoot.adoptedStyleSheets` (`new CSSStyleSheet()`) or a nonce-stamped `<style>` element inside the Shadow Root.
- **Portal & DnD considerations:**
  - Context menus, tooltips, and the **Bulk Organizer** modal should mount into a top-level Shadow Root attached to `document.body` so they are never clipped by `#side-menu`'s `overflow: hidden` or `main#content`'s `isolation: isolate` ([`BaseLayout.vue#L86`](https://github.com/n8n-io/n8n/blob/n8n@3.6.4/packages/frontend/editor-ui/src/app/layouts/BaseLayout.vue#L86)).
  - HTML5 Drag-and-Drop (`dragstart` / `dragover` / `drop`) operates cleanly across separate Shadow Roots on desktop browsers using a custom `dataTransfer` MIME type.
  - If JS ever needs a boolean dark/light flag, observe `data-theme` on `document.body` with a `MutationObserver` combined with `window.matchMedia('(prefers-color-scheme: dark)')`.

---

## 8. Mounting & Unmounting the Embedded Folder View + Clean SPA Route Restoration

### Core Invariant: Never Mutate Vue-Owned Nodes

Never remove, replace, or rewrite `innerHTML` on Vue's `<div class="_contentWrapper_<hash>">` inside `main#content`. Detaching or mutating Vue-managed DOM nodes causes Vue 3 runtime patch errors (`parentNode is null` / `insertBefore` failures) on subsequent reactive updates or navigation.

### Non-Destructive Sibling Swap Pattern

1. Resolve the inner `main#content` (`sidebarSlot.parentElement.querySelector(':scope > #content')`).
2. When the user selects a **Managed Folder** or **Smart Group**:
   - Locate n8n's native child element(s) inside `main#content` (excluding `[data-n8n-folder-view-host]`).
   - Hide them non-destructively using a dedicated marker attribute `data-n8n-fm-hidden="true"` styled via a single rule `[data-n8n-fm-hidden="true"] { display: none !important; }` (avoids overwriting inline `style.display` if Vue manages it).
   - Mount or reveal `<div data-n8n-folder-view-host>` (with `width: 100%; height: 100%; flex: 1; min-height: 0;`) as a direct sibling inside `main#content`, hosting our **Embedded Folder View** Shadow Root.
3. **Opening a workflow (`/workflow/:id`) from the Embedded Folder View:**
   - Unmount/hide `[data-n8n-folder-view-host]` and remove `data-n8n-fm-hidden` from native children first.
   - Prefer instant SPA navigation via Vue Router if accessible (`document.getElementById('app')?.__vue_app__?.config?.globalProperties?.$router?.push('/workflow/' + id)`), with automatic fallback to `window.location.assign('/workflow/' + id)` if `$router` is unavailable.

### Clean Return to Native n8n Views (All Navigation Paths)

| Trigger | Fires `main.routeChange`? | Handling Strategy |
| :--- | :--- | :--- |
| Click `Templates`, `Insights`, `Settings`, `/workflow/:id`, or browser Back/Forward | **Yes** | `window.n8nExternalHooks.main.routeChange` fires &rarr; close **Embedded Folder View** and remove `data-n8n-fm-hidden`. Backed by `window` `popstate` listener. |
| Click native `Overview` (`/` / `/home/workflows`) **while already on `/home/workflows`** | **No** (same route!) | Attach a capture-phase `click` listener on `#side-menu` that ignores clicks inside `[data-n8n-folder-tree-host]`; any click on a native menu item (`a[href]`, `[role="menuitem"]`, `[data-test-id$="-menu-item"]`, logo) immediately closes **Embedded Folder View** and restores native DOM visibility. |
| Clicking a **Managed Folder** / **Smart Group** while currently inside `/workflow/:id` (`WorkflowLayout`) | N/A | `WorkflowLayout` renders `<AppHeader />` above `main#content` and `<LogsPanel />` below it. Navigating first to `Overview` (`/home/workflows` in `DefaultLayout`) before displaying the **Embedded Folder View** avoids dangling workflow headers/footers (exact UX to be finalized in [Define sidebar domain model, 3-tier grouping UX, and version-mismatch fallback behavior](https://github.com/VK-butter/n8n-manager-folder/issues/4)). |

---

## 9. Graceful Fallback Triggers (Version & DOM Mismatch Safety)

Run a deterministic **Capability & Anchor Preflight** at boot and on each route/layout mount:

1. **Version guard:** Parse `<meta name="n8n:config:sentry">` (and cross-check `store.settings.versionCli`). If the Host UI version falls outside the supported range (policy finalized in [Decide sidecar API contract, auth-forwarding model, and version-compatibility policy](https://github.com/VK-butter/n8n-manager-folder/issues/5)), enter **Graceful Fallback** (or warning/read-only behavior per policy).
2. **Bounded DOM anchor check (sidebar-bearing routes only):**
   - Skip anchor checks on non-sidebar routes (`/signin`, `/setup`, `/settings/*`, `/workflows/demo`, standalone chat).
   - On `default` / `workflow` routes, verify `#side-menu`, `#side-menu.closest('#sidebar')`, `:scope > #content`, and at least one native child wrapper appear within a bounded timeout (e.g., 5–8 seconds after mount). If missing, activate **Graceful Fallback**.
3. **Exception boundary:** Wrap all top-level initialization, `window.n8nExternalHooks` handlers, observers, and UI render paths in `try/catch` (plus UI error boundary) so plugin errors never propagate into n8n's `useExternalHooks` runner.
4. **Graceful Fallback cleanup actions:**
   - Remove `data-n8n-fm-hidden` from all native Host UI elements so native views remain 100% visible.
   - Detach all plugin Shadow Hosts (`[data-n8n-folder-tree-host]`, `[data-n8n-folder-view-host]`, modal portals).
   - Disconnect all `MutationObserver`, `ResizeObserver`, and DOM/window listeners.
   - Emit a single `console.warn('[n8n-manager-folder] Graceful Fallback activated:', reason)` without blocking the Host UI.
5. **User-facing hide/show toggle:** Kept separate from **Graceful Fallback** under **View Preferences** in `localStorage`, cleanly hiding the **Sidebar Tree** and restoring native `#content` without altering **Folder Store** data.

---

## 10. Handoffs to Downstream Wayfinder Tickets

- **[Define sidebar domain model, 3-tier grouping UX, and version-mismatch fallback behavior](https://github.com/VK-butter/n8n-manager-folder/issues/4):**
  - Decide exact placement of the **Sidebar Tree** inside `#side-menu` (scrollable with `ProjectNavigation` vs dedicated scrollable flex section), collapsed `42px` rail affordance, behavior when selecting a folder from `WorkflowLayout` (`/workflow/:id` &rarr; route to `DefaultLayout` first), and whether **Graceful Fallback** shows a subtle dismissible indicator.
- **[Decide sidecar API contract, auth-forwarding model, and version-compatibility policy](https://github.com/VK-butter/n8n-manager-folder/issues/5):**
  - Lock the exact supported n8n semver policy (`2.x` + `3.x`) and whether unknown minor/major versions fail closed into **Graceful Fallback** or probe DOM anchors first.
- **[Design sidecar storage engine, backend stack, and frontend bundle architecture](https://github.com/VK-butter/n8n-manager-folder/issues/6):**
  - Choose the lightweight frontend bundle stack to mount inside open Shadow DOM, shared CSS-token mapping layer, and `$router.push` vs `window.location.assign` navigation helper.
- **[Set up local Docker Compose n8n Community Edition + reverse proxy harness for sidecar development](https://github.com/VK-butter/n8n-manager-folder/issues/7):**
  - Wire `EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js`, route `/_folder-manager/*` same-origin through the reverse proxy, and validate against both `n8n` 3.x (enforced `'strict-dynamic'` CSP) and 2.x images.
