# n8n Manager Folder

An offline-first embedded sidebar UI extension and sidecar service for self-hosted n8n Community Edition that organizes workflows into managed folders, pins, and smart groups without requiring an n8n license.

## Language

**Host UI**:
The running n8n web application in the user's browser into which the extension mounts.
_Avoid_: parent app, target page, wrapper

**Folder Service**:
The self-hosted sidecar service that serves the embedded UI bundle and persists Managed Folders, workflow assignments, Pinned Items, and Smart Group rules independently of n8n.
_Avoid_: backend proxy, plugin server, sidecar API

**Managed Folder**:
A hierarchical workflow folder owned and stored by the Folder Service, where each workflow belongs to at most one folder independently of n8n's licensed folder feature or database.
_Avoid_: native folder, directory, project, bucket

**Folder Store**:
The swappable persistence boundary inside the Folder Service (defaulting to SQLite with an optional PostgreSQL adapter) that stores Managed Folders and shared organization state.
_Avoid_: metadata store, n8n DB, localStorage layer

**Sidebar Tree**:
The persistent navigation panel mounted into the left sidebar of the Host UI displaying Pinned Items, Managed Folders, and Smart Groups.
_Avoid_: left menu, drawer, explorer

**Embedded Folder View**:
The workflow list panel rendered inside the Host UI's main content slot when the user selects a Managed Folder or Smart Group, providing core workflow management actions alongside one-click navigation into the Host UI workflow editor.
_Avoid_: custom page, overlay dashboard, replacement overview

**Pinned Item**:
A workflow or Managed Folder bookmarked to stay fixed at the top of the Sidebar Tree for quick access.
_Avoid_: favorite, star, shortcut

**Smart Group**:
A dynamic, read-only workflow filter defined by rules such as tags, published state, or workflow name prefixes (for example `lib__*` or `tmp__*`).
_Avoid_: virtual folder, tag tree, saved search

**View Preferences**:
Per-browser UI state such as expanded/collapsed folder nodes or temporary plugin visibility toggle, kept locally without affecting shared Folder Service data.
_Avoid_: UI metadata, metadata store, server config

**Bulk Organizer**:
An on-demand drawer or modal opened from the Sidebar Tree for multi-workflow organization actions such as bulk moving across Managed Folders.
_Avoid_: management page, dashboard, admin view

**Graceful Fallback**:
The automatic safety state in which the extension hides or disables itself without disrupting the Host UI when an unsupported n8n version or DOM structure change is detected.
_Avoid_: crash handler, safe mode, bypass
