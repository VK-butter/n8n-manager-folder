# ADR-0003: Node.js + Fastify Sidecar Stack & `FolderStore` Storage Adapter

Status: accepted

## Context

The **Folder Service** must deploy effortlessly as a single self-contained Docker sidecar alongside containerized n8n while also running natively as a Node.js process for non-Docker n8n installations. Persistence must default to zero-config SQLite while preserving a clean boundary for an optional PostgreSQL adapter without ever touching n8n's own database tables.

## Decision

1. **Backend Runtime & Packaging**:
   - **Node.js 22+ + TypeScript + Fastify** in a `pnpm` monorepo (`packages/shared`, `packages/server`, `packages/frontend`, plus `packages/mascot` bundled into `plugin.js` per [ADR-0004](./0004-frontend-bundle-and-shadow-dom.md)).
   - Packaged both as a single multi-stage `node:22-alpine` Docker image and as a directly runnable Node CLI (`node packages/server/dist/index.js`) for native non-Docker hosts.
   - `packages/shared` holds the single-source wire contract (Zod request schemas and schema-derived types), while frontend-only **Smart Group** evaluation and **Relation Map** logic live in `packages/frontend`.
   - Serves both `/_folder-manager/api/*` and `/_folder-manager/plugin.js` (with ETag and `Cache-Control: no-cache`) from one process.

2. **Storage Adapter (`FolderStore`) & Schema**:
   - All persistence passes through an async `FolderStore` interface (`packages/server/src/store/folder-store.ts`). `FolderStore` emits HTTP-free domain error codes (`StoreError`) while HTTP status mapping lives in the HTTP route adapter.
   - **`SqliteFolderStore` (default):** Uses Node's built-in `node:sqlite` (`DatabaseSync`, zero native C++ addon compilation across Linux/macOS/Windows) in WAL mode (`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`) stored at `SQLITE_PATH` (default `/data/folder-manager.db`).
   - **`PostgresFolderStore` (optional post-PoC adapter):** Selected via `STORAGE_DRIVER=postgres` + `DATABASE_URL`, isolated inside its own PostgreSQL schema (`n8n_folder_manager`) so shared PostgreSQL instances remain strictly isolated from n8n's tables. Skeleton defined in PoC; full driver & integration deferred per Map #1.
   - Forward-only numbered SQL migrations (`001_init.sql`, tracked in `schema_migrations`) run automatically on startup.

3. **Relational Schema**:
   ```sql
   schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)
   folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT NULL REFERENCES folders(id), sort_order INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
   workflow_assignments (workflow_id TEXT PRIMARY KEY, folder_id TEXT NOT NULL REFERENCES folders(id), assigned_at TEXT NOT NULL)
   pins (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, target_type TEXT NOT NULL CHECK(target_type IN ('folder','workflow')), target_id TEXT NOT NULL, sort_order INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE(user_id, target_type, target_id))
   smart_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NULL, rule_json TEXT NOT NULL, sort_order INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
   deleted_folders (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, parent_id TEXT NULL, sort_order INTEGER NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT NOT NULL, deleted_by TEXT NOT NULL)
   deleted_folder_items (folder_id TEXT NOT NULL REFERENCES deleted_folders(id) ON DELETE CASCADE, item_type TEXT NOT NULL CHECK(item_type IN ('folder','workflow')), item_id TEXT NOT NULL, PRIMARY KEY(folder_id, item_type, item_id))
   ```
   A pin on a folder in the **Trash** stays in `pins` and is hidden, until the folder is restored or expires.

   Making `workflow_id` the `PRIMARY KEY` of `workflow_assignments` enforces strict 1-to-1 workflow-to-folder membership at the database level.

## Consequences

- Using Node 22+ `node:sqlite` avoids `better-sqlite3` native compilation failures in Alpine Docker builds and across developer platforms.
- Sharing `packages/shared` eliminates client/server schema drift for Smart Group rules and API payloads.
- An image from before the **Trash** does not record moves in `deleted_folder_items`. After a rollback to one, run `DELETE FROM deleted_folder_items` before going forward again. Otherwise a restore takes back items that somebody has moved in the meantime. Deleted folders can then still be restored, without their contents.
- Replacing or completing `PostgresFolderStore` requires zero changes to Fastify routes or the frontend bundle.
