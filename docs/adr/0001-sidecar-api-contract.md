# ADR-0001: Folder Service REST API Contract & Reconciliation

Status: accepted

## Context

The **Folder Service** stores **Managed Folders**, strict 1-to-1 workflow assignments, per-user **Pinned Items**, and shared **Smart Groups** independently of n8n's database and without touching licensed `@Licensed('feat:folders')` endpoints. Because workflows can also be deleted outside the **Embedded Folder View** (via native n8n UI or external API/CI), we need a minimal, explicit contract that preserves 1-to-1 consistency and avoids accidental data loss from partial or filtered lists.

## Decision

1. **Base Path & Health Probe**:
   - Unauthenticated `GET /_folder-manager/api/health` -> `200 { status: "ok", version, storage }` for container/proxy health checks.
   - Versioned authenticated API under `/_folder-manager/api/v1/*` with uniform error envelope `{ error: { code, message, details? } }`.

2. **Bootstrap Read**:
   - `GET /v1/bootstrap` -> `{ user: { id, email? }, folders: ManagedFolder[], deletedFolders: DeletedFolder[], assignments: WorkflowAssignment[], pins: PinnedItem[], smartGroups: SmartGroup[] }`.
   - Returns all shared folders, assignments, smart groups, and only the authenticated caller's `pins` (`user_id = req.user.id`).

3. **Managed Folder CRUD & Promote-on-Delete**:
   - `POST /v1/folders` (`{ name, parentId?, sortOrder? }`) -> `201 ManagedFolder` (validates max nesting depth `<= 10`).
   - `PATCH /v1/folders/:id` (`{ name?, parentId?, sortOrder? }`) -> `200 ManagedFolder` (rejects ancestor cycles with `400 CYCLE_DETECTED` and depth overflow with `400 MAX_DEPTH_EXCEEDED`).
   - `DELETE /v1/folders/:id` -> `200 { deletedId, promotedFolderCount, promotedAssignmentCount }`: atomically promotes direct child folders (`parent_id = deleted.parent_id`) and workflow assignments (`folder_id = deleted.parent_id`, or removes assignment rows to **Unassigned** when `deleted.parent_id === null`), hides folder pins (`target_type = 'folder'`), keeps the folder in the **Trash** for 30 days, and **never** touches workflows in n8n.
   - `POST /v1/folders/:id/restore` -> `200 ManagedFolder`, `404 FOLDER_NOT_FOUND` when it is not in the **Trash**, or `400 MAX_DEPTH_EXCEEDED` when it would nest folders too deep. `GET /v1/bootstrap` lists the **Trash** as `deletedFolders`.

4. **Strict 1-to-1 Workflow Assignments & Safe Orphan Reconciliation**:
   - `PUT /v1/assignments/:workflowId` (`{ folderId: string | null }`) -> upserts `(workflow_id PK, folder_id)` atomically when `folderId` is non-null, or deletes the assignment when `null` (**Unassigned**).
   - `DELETE /v1/assignments/:workflowId` -> deletes assignment and any workflow pin (`target_type = 'workflow'`). Called immediately when deleting a workflow from **Embedded Folder View**.
   - `POST /v1/assignments/bulk` (`{ workflowIds: string[], folderId: string | null }`) -> atomic batch move/unassign.
   - `POST /v1/assignments/reconcile` (`{ candidateWorkflowIds?: string[], dryRun?: boolean }`): verifies each candidate ID over the internal network using the caller's forwarded cookie (`GET /rest/workflows/:id/exists`, falling back to `GET /rest/workflows/:id` on n8n `2.0.x`). An assignment/pin is deleted **only** when n8n positively confirms non-existence (`exists === false` or `404`), never on transient `401`/`5xx`/network errors or partial UI pagination.

5. **Per-User Pinned Items & Shared Smart Groups**:
   - `POST /v1/pins` (`{ targetType: 'folder' | 'workflow', targetId }`), `DELETE /v1/pins/:id`, `PATCH /v1/pins/reorder` (`{ orderedIds: string[] }`) — strictly scoped to `req.user.id`.
   - `POST /v1/smart-groups`, `PATCH /v1/smart-groups/:id`, `DELETE /v1/smart-groups/:id` — shared team rules (`status`, `tagsAny`, `tagsAll`, `tagsNone`, `namePrefix`, `nameContains`, `nameRegex`).

## Consequences

- Client UIs remain simple because `GET /v1/bootstrap` hydrates the entire 3-tier **Sidebar Tree** in one round trip and atomic SQLite transactions prevent orphaned or cyclic folder trees.
- Confirming missing workflow IDs against n8n before deleting assignments eliminates the main failure mode of naive full-list sync (wiping assignments whenever a user has search/archive filters active or only fetches page 1).
