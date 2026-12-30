# Sidebar Domain Model, 3-Tier Grouping UX & Graceful Fallback Specification

**Ticket:** [Define sidebar domain model, 3-tier grouping UX, and version-mismatch fallback behavior](https://github.com/VK-butter/n8n-manager-folder/issues/4)  
**Map:** [Wayfinder: Embedded Sidebar Folder & Grouping Plugin for n8n Community Edition](https://github.com/VK-butter/n8n-manager-folder/issues/1)

---

## 1. Ownership & Multi-User Boundaries

| Entity | Scope | Storage | Notes |
| :--- | :--- | :--- | :--- |
| **Managed Folder** & workflow assignment | Shared across the n8n instance | **Folder Store** (SQLite / PostgreSQL) | Strict 1-to-1 workflow-to-folder membership. |
| **Smart Group** (user-defined rules) | Shared across the n8n instance | **Folder Store** | Built-in presets (`Published`, `Drafts`, `Archived`) are deterministic and always available. |
| **Pinned Item** | **Per-user** (keyed by `user_id` from `GET /rest/login`) | **Folder Store** | Falls back to `'default'` when `AUTH_MODE=none`. |
| **View Preferences** (expanded folders, hide toggle, sort, dismissed fallback versions) | **Per-browser** | `localStorage['n8n-fm:prefs:v1']` | Never mutates shared Folder Service state. |

---

## 2. Three-Tier Sidebar Tree UX

Mounted as a dedicated scrollable flex section inside `#side-menu` directly below native `ProjectNavigation`, preserving `min-height: 0` scrolling above n8n's bottom menu.

1. **Tier 1 — Pinned Items**:
   - Supports pinning both **Managed Folders** and individual **Workflows**.
   - Ordered manually per user (`sortOrder`).
   - Clicking a pinned Managed Folder opens its **Embedded Folder View**; clicking a pinned workflow navigates directly to `/workflow/:id`.
   - Includes a quick unpin action; if a pinned workflow is deleted or archived-filtered, it disappears cleanly without blocking the list.

2. **Tier 2 — Managed Folder Tree**:
   - Top virtual nodes: **All Workflows** and **Unassigned** (workflows with no folder assignment).
   - Arbitrary nesting up to a validation depth guard of **10 levels**.
   - Shows live workflow count per folder (respecting current archived visibility or showing non-archived count).
   - Inline actions: `+` create root/subfolder, rename, move/reparent, pin/unpin, delete.
   - **Folder Deletion Invariant:** Deleting a non-empty **Managed Folder** displays a confirmation dialog showing the count of child folders and assigned workflows, then **atomically promotes** direct child folders and workflows up to the deleted folder's `parent_id` (or **Unassigned** if deleted at root). Workflows in n8n are **never** deleted.
   - **Trash:** A deleted **Managed Folder** stays in the **Trash** for 30 days, with who deleted it (the email of the n8n account) and when. Everyone may delete, sees the Trash and can restore from it. There is no button to remove a folder from it earlier. It opens from the last row of the Folder Panel.
   - **Restore:** The folder comes back with its name, its position and the pins of every user, inside the parent that it had, or at the top level when that parent is gone. The workflows and child folders that were directly in it come back into it, except those that somebody has moved since; they stay where they are. A restore that would nest folders deeper than 10 levels is refused.
   - Acts as an HTML5 Drag-and-Drop target (`application/x-n8n-fm-workflow`) to move workflows into the target folder (or onto **Unassigned** to clear assignment).

3. **Tier 3 — Smart Groups**:
   - **Built-in Presets** (read-only): `Published` (`active && !isArchived`), `Drafts` (`!active && !isArchived`), `Archived` (`isArchived`).
   - **User-Defined Smart Groups**: Structured rules combining:
     - `status`: `'any' | 'published' | 'draft' | 'archived'`
     - `tagsAny` / `tagsAll` / `tagsNone`
     - `namePrefix` / `nameContains` / `nameRegex` (e.g., `lib__*`, `tmp__*`, `etl__*`)
   - Selecting a **Smart Group** renders the **Embedded Folder View** filtered by that rule.
   - Clicking **+ New Workflow** inside a **Smart Group** creates an **Unassigned** workflow pre-filled with deterministic attributes from the rule (e.g., `namePrefix` + `tagsAll`/`tagsAny[0]` when present).

---

## 3. Embedded Folder View vs Bulk Organizer

### Embedded Folder View (Main Content Slot)

Rendered via non-destructive sibling swap inside inner `main#content` (`data-n8n-fm-hidden="true"` on native children):

- **Toolbar Actions**:
  - Breadcrumb / active view title (folder path, virtual root, or Smart Group)
  - Search input (filters by workflow name or ID)
  - Sort selector (`Updated`, `Name`)
  - **Show Archived** toggle (default `false`, forced `true` when viewing the `Archived` Smart Group)
  - **+ New Workflow**: creates a workflow via n8n REST, assigns it to the active **Managed Folder** (or leaves Unassigned with Smart Group pre-fill), and navigates into `/workflow/:id`
  - **Bulk Organize**: opens the **Bulk Organizer** modal
  - **Clean up orphans** badge/button (shown only when assignments reference workflow IDs missing from n8n)
- **Row Actions**:
  - Drag handle to drag workflow onto any folder or **Unassigned** in the **Sidebar Tree**
  - Click workflow name to navigate cleanly to native `/workflow/:id`
  - Publish / Unpublish toggle (`activate` / `deactivate`)
  - Inline Rename & Tag editor (add/remove/create tags)
  - Move to Managed Folder dropdown
  - Pin / Unpin toggle
  - Duplicate (3-step n8n REST clone; if created from a Managed Folder, assigns the duplicate to the same folder)
  - Archive / Unarchive, and permanent Delete (prompts confirmation; automatically unpublishes if needed before `DELETE`)

### Bulk Organizer Modal

Rendered inside a top-level `document.body` Open Shadow Root portal so it is never clipped by `overflow: hidden` or `isolation: isolate`:

- Multi-select checkboxes + select-all filtered rows
- Batch **Move to Managed Folder / Unassigned** (`POST /api/v1/assignments/bulk`)
- Batch **Add / Remove Tags**
- Batch **Archive / Unarchive**

---

## 4. Layout Transitions & Collapsed `42px` Rail Behavior

| State / Action | Behavior |
| :--- | :--- |
| **Clicking a folder while on `/workflow/:id` (`WorkflowLayout`)** | Store pending target view, then navigate to `/home/workflows` (`DefaultLayout`) via Vue Router (`$router.push`, letting n8n's own unsaved-changes guard run if active; fallback `window.location.assign` + `sessionStorage`). Once `DefaultLayout` mounts, open the **Embedded Folder View**. |
| **Clicking native `Overview` while already on `/home/workflows`** | Capture-phase click listener on `#side-menu` (excluding `[data-n8n-folder-tree-host]`) closes **Embedded Folder View** and strips `data-n8n-fm-hidden`. |
| **Clicking any other native nav item (`Templates`, `Settings`, `/workflow/:id`) or browser Back/Forward** | `main.routeChange` and `popstate` listeners close **Embedded Folder View** and restore native DOM visibility. |
| **n8n Sidebar collapsed (`width <= 64px` / `42px` rail)** | Hide expanded **Sidebar Tree** content and show a compact folder icon button in `#side-menu`. Clicking it opens a floating **Sidebar Tree** flyout anchored beside the rail inside the `document.body` Portal Shadow Root. |

---

## 5. User Show/Hide Toggle vs Graceful Fallback UX

- **User Show/Hide Toggle**: Stored in **View Preferences** (`localStorage`). Hiding collapses the **Sidebar Tree** to a minimal restore pill/button in the sidebar (leaving native `#content` restored) without changing any **Folder Store** data.
- **Graceful Fallback**: Triggered automatically on sidebar-bearing routes if required DOM anchors (`#side-menu`, `#sidebar`, inner `:scope > #content`) fail to appear within the bounded preflight window (5 seconds) or if an unhandled runtime exception escapes any hook/render boundary.
  1. Strip `data-n8n-fm-hidden` from all elements so the native Host UI is 100% visible.
  2. Detach `[data-n8n-folder-tree-host]`, `[data-n8n-folder-view-host]`, and modal portals.
  3. Disconnect all `MutationObserver`, `ResizeObserver`, and event listeners.
  4. Emit one `console.warn('[n8n-manager-folder] Graceful Fallback activated:', reason)`.
  5. Mount a small, non-blocking dismissible corner badge/toast in a standalone `document.body` Shadow Root informing the user/admin why the extension disabled itself for the detected n8n version. Dismissing records that version string in `localStorage` so it appears at most **once per n8n version**.
