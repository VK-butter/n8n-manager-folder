# Research: Unlicensed n8n Frontend REST Endpoints & Session-Cookie Auth

**Ticket:** [Research n8n unlicensed frontend REST endpoints and session-cookie auth forwarding for sidecar API](https://github.com/VK-butter/n8n-manager-folder/issues/3)  
**Map:** [Wayfinder: Embedded Sidebar Folder & Grouping Plugin for n8n Community Edition](https://github.com/VK-butter/n8n-manager-folder/issues/1)  
**Primary Sources Verified:** `n8n-io/n8n` at `n8n@3.6.4`, `n8n@2.50.12`, and `n8n@2.0.0`, plus runtime inspection of an unregistered `n8nio/n8n:3.5.6` Community Edition instance.

---

## 1. Executive Summary

- **Native folders are license-gated:** All endpoints under `/rest/projects/:projectId/folders/*` carry `@Licensed('feat:folders')` (`folder.controller.ts`) and cannot be used on unlicensed Community Edition instances.
- **Full workflow & tag parity is unlicensed:** All core workflow endpoints (`/rest/workflows/*`), tag endpoints (`/rest/tags/*`), and active-workflow reads (`/rest/active-workflows`) are **unlicensed** across `2.0.0`, `2.50.12`, `3.5.6`, and `3.6.4`. Only workflow sharing (`PUT /rest/workflows/:id/share`) is gated by `@Licensed('feat:sharing')`.
- **Session-cookie verification uses `GET /rest/login` — NOT `/rest/me`:** On n8n 2.x and 3.x, `MeController` (`/rest/me`) only exposes `PATCH /`, `PATCH /password`, `POST /survey`, and `PATCH /settings` (`GET /rest/me` returns `404`). **`GET /rest/login`** (`AuthController.currentUser`, with `{ allowSkipMFA: true }`) is unlicensed, accepts the browser's `n8n-auth` cookie, returns `401` when unauthenticated, and returns the current user object (`id`, `email`, `role`, `scopes`) when valid.
- **Key 2.x vs 3.x Drift:**
  - `POST /rest/workflows/:id/activate` and `POST /rest/workflows/:id/deactivate` handle publish/unpublish across `2.0.0`–`3.6.4` (passing `{ versionId, expectedChecksum }` when present).
  - `GET /rest/workflows/:id/exists` exists in `2.50.12` and `3.5.6+` (`{ exists: boolean }`), but **does not exist in `2.0.0`** (where `GET /rest/workflows/:id` returning `404` serves as the fallback check).
  - Deleting a published workflow throws `ConflictError` unless unpublished (`deactivate`) first.

---

## 2. Unlicensed Endpoint Inventory (`/rest/*`)

All routes below are mounted under `/${restPrefix}` (decoded synchronously from `<meta name="n8n:config:rest-endpoint">`, default `rest`) and authenticate via the browser's same-origin `n8n-auth` HTTP-only cookie (`credentials: 'same-origin'`).

### A. Workflow & Tag Reads

| Purpose | Method & Path | License Gate | Response / Notes |
| :--- | :--- | :--- | :--- |
| List workflows | `GET /rest/workflows` | None | Uses `listQueryMiddleware` (`take`, `skip`, `filter` JSON such as `{ isArchived, active, tags, name }`, `sortBy`, `includeScopes=true`). Returns `{ count: number, data: WorkflowSummary[] }`. Passing `includeFolders=true` is automatically suppressed when user lacks `folder:list` scope. |
| Get single workflow | `GET /rest/workflows/:workflowId` | None | Returns full workflow `{ id, name, active, activeVersionId, versionId, isArchived, nodes, connections, settings, tags, checksum, updatedAt, scopes }` (wrapped in `{ data }` or direct JSON depending on REST middleware). |
| Check existence (2.50+/3.x) | `GET /rest/workflows/:workflowId/exists` | None | Returns `{ exists: boolean }` (unwrapped or `{ data: { exists } }`). **Absent in `2.0.0`** (`404 Cannot GET`). |
| Generate unique name | `GET /rest/workflows/new?name=...` | None | Returns `{ name: string }` deduplicated by `NamingService.getUniqueWorkflowName()`. |
| List active IDs | `GET /rest/active-workflows` | None | Returns active workflow IDs. |
| List tags | `GET /rest/tags` | None | Returns all instance tags `Tag[]` (`{ id, name, createdAt, updatedAt }`). |

### B. Minimum Workflow-Management Parity Actions

| Action | Method & Path | License Gate | Request Payload & Notes |
| :--- | :--- | :--- | :--- |
| Create workflow | `POST /rest/workflows` | None | `{ name, nodes: [], connections: {}, settings: {}, tags?: string[] }`. Returns created workflow with `id`, `versionId`, `checksum`. Note: `tags` expects an array of **tag IDs**. |
| Rename / Update tags / Edit | `PATCH /rest/workflows/:workflowId` | None | `{ name?, tags?: string[], expectedChecksum?, forceSave?: true }`. `tags` replaces tag associations using tag IDs. |
| Publish (Activate) | `POST /rest/workflows/:workflowId/activate` | None | `{ versionId?, name?, description?, expectedChecksum? }`. On `3.5+` / `3.6.4`, pass `versionId` (and `expectedChecksum` if available). Returns updated workflow + `checksum`. |
| Unpublish (Deactivate) | `POST /rest/workflows/:workflowId/deactivate` | None | `{ expectedChecksum? }`. Returns updated workflow + `checksum`. |
| Duplicate | `GET /rest/workflows/:id` + `GET /rest/workflows/new` + `POST /rest/workflows` | None | No dedicated `/duplicate` endpoint exists. Client fetches source workflow, obtains a deduplicated name via `/new`, strips `id`, `active`, `activeVersionId`, `versionId`, `createdAt`, `updatedAt`, `checksum`, maps `tags` to IDs, and calls `POST /rest/workflows`. |
| Archive | `POST /rest/workflows/:workflowId/archive` | None | `{ expectedChecksum? }`. Automatically handles archival state in n8n. |
| Unarchive | `POST /rest/workflows/:workflowId/unarchive` | None | Empty body `{}`. |
| Delete permanently | `DELETE /rest/workflows/:workflowId` | None | Fails with `409 Conflict` if workflow is still published (`activeVersionId !== null`). Call `POST /:id/deactivate` first if active before deleting. |
| Create / Update / Delete Tag | `POST /rest/tags`, `PATCH /rest/tags/:id`, `DELETE /rest/tags/:id` | None | `{ name }`. Requires global `tag:*` scope (present for instance owners/members in Community Edition). |

### C. Intentionally Excluded Licensed Routes

- `/rest/projects/:projectId/folders/*` — Gated by `@Licensed('feat:folders')` across `2.x` and `3.x`.
- `PUT /rest/workflows/:workflowId/share` — Gated by `@Licensed('feat:sharing')`.

---

## 3. Sidecar Session Authentication (`n8n-auth` Cookie Forwarding)

Because the **Folder Service** and **Host UI** share the same origin via the reverse proxy (`/_folder-manager/*` and `/*`), browser `fetch('/_folder-manager/api/v1/...', { credentials: 'same-origin' })` requests automatically include n8n's `n8n-auth` HTTP-only cookie — even on plain HTTP LAN setups where `N8N_SECURE_COOKIE=false` is configured.

### Verification Endpoint Choice

| Endpoint | HTTP Behavior on `n8n@2.0.0` / `2.50.12` / `3.5.6` / `3.6.4` | Suitable for Sidecar Auth? |
| :--- | :--- | :--- |
| `GET /rest/me` | **`404 Cannot GET /rest/me`** (`MeController` only has `PATCH /`, `PATCH /password`, `POST /survey`, `PATCH /settings`). | **No** |
| `GET /rest/login` | `AuthController.currentUser`: returns **`401 Unauthorized`** without valid `n8n-auth` cookie; returns **`200 OK`** with `{ data: { id, email, firstName, lastName, role, globalScopes, ... } }` (or unwrapped user object) when valid. | **Yes (Primary)** |

### Forwarding Flow

```text
Browser  ──(Cookie: n8n-auth=..., browser-id: <uuid>)──▶  Reverse Proxy  ──▶  Folder Service (/_folder-manager/api/v1/*)
                                                                                     │
                                            GET /rest/login (Cookie + browser-id forwarded over internal network)
                                                                                     ▼
                                                                               n8n Container (:5678)
```

- **Important (`browser-id` binding in n8n 3.x):** n8n's `editor-ui` generates a UUID in `localStorage['n8n-browserId']` and sends `browser-id: <uuid>` on every `/rest/*` request (`POST /rest/login` embeds `browserId` into the `n8n-auth` JWT). Both the embedded frontend client and the **Folder Service** auth/reconcile forwarders must forward `browser-id` alongside `Cookie`, or n8n rejects the forwarded call with `401 Unauthorized` (`browserId check failed`).
- **Caching & Revocation:** Cache verified `{ userId, role }` in memory keyed by `SHA-256(cookie + "|" + browserId)` for a short TTL (e.g., 30 seconds). Evict immediately if n8n returns `401`/`403`.
- **Failure Mode:** Fail **closed** (`503 Service Unavailable`) if n8n is unreachable or times out over the internal network.
- **Note on `allowSkipMFA`:** `GET /rest/login` carries `{ allowSkipMFA: true }` so authenticated users without MFA prompt blockage resolve cleanly; never rely on `/rest/settings` (which is public/unauthenticated) for auth checks.

---

## 4. Version Drift Matrix (`2.0.0` vs `2.50.12` vs `3.5.6` / `3.6.4`)

| Capability | `n8n@2.0.0` | `n8n@2.50.12` | `n8n@3.5.6` / `3.6.4` | Handling in `n8n-manager-folder` |
| :--- | :--- | :--- | :--- | :--- |
| `GET /rest/login` session check | Yes | Yes | Yes | Universal primary auth check |
| `GET /rest/workflows/:id/exists` | **No (`404`)** | Yes | Yes | Try `/exists`; if `404 Cannot GET`, fallback to `GET /rest/workflows/:id` (`404` = missing) |
| Publish / Unpublish | `POST /:id/activate` & `/deactivate` | `POST /:id/activate` & `/deactivate` | `POST /:id/activate` (with `versionId`, `expectedChecksum`) & `/deactivate` | Send `{ versionId, expectedChecksum }` when present; gracefully fallback to `PATCH /:id` `{ active }` only if `/activate` returns 404 |
| Response envelope (`{ data }` vs direct) | Wrapped `{ data }` on REST helpers | Wrapped `{ data }` | `{ count, data }` on list; `{ data }` on standard REST | Normalize `payload?.data ?? payload` across all client calls |
| Collaborative write-lock (`push-ref`) | Minimal | Checked on `PATCH`/`DELETE`/`activate` | Checked via `collaborationService.validateWriteLock` | Send no conflicting `push-ref` from folder operations when not editing canvas; surface 409 lock error cleanly |

---

## 5. Implications for Downstream Tickets

- **Ticket #5 (Sidecar API & Auth):** Lock `AUTH_MODE=n8n-cookie` against `GET ${N8N_INTERNAL_URL}/rest/login` (explicitly rejecting `/rest/me`), and require `POST /api/v1/assignments/reconcile` to verify missing IDs via `GET /rest/workflows/:id/exists` (with `GET /rest/workflows/:id` fallback for `2.0.x`) before removing orphan assignments.
- **Ticket #8 (PoC Prototype):** Implement `N8nRestClient` with envelope normalization, 3-step workflow duplication, `deactivate`-before-`delete` handling, and per-action error degradation without destabilizing the Sidebar Tree.
