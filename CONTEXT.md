# n8n Manager Folder

An offline-first embedded sidebar UI extension and sidecar service for self-hosted n8n Community Edition that organizes workflows into managed folders, pins, and smart groups without requiring an n8n license.

## Language

**Host UI**:
The running n8n web application in the user's browser into which the extension mounts.
_Avoid_: parent app, target page, wrapper

**Folder Service**:
The self-hosted sidecar service that serves the embedded UI bundles and persists Managed Folders, workflow assignments, Pinned Items, and Smart Group rules independently of n8n.
_Avoid_: backend proxy, plugin server, sidecar API

**Managed Folder**:
A shared hierarchical workflow folder owned by the Folder Service, where each workflow belongs to at most one folder and deleting a folder promotes its child folders and workflows upward without deleting workflows in n8n.
_Avoid_: native folder, directory, project, bucket

**Unassigned**:
The virtual root view containing workflows that are not currently assigned to any Managed Folder.
_Avoid_: root folder, uncategorized, orphan list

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
A per-user bookmark of a workflow or Managed Folder persisted in the Folder Service to stay fixed at the top of that user's Sidebar Tree.
_Avoid_: favorite, star, shortcut

**Smart Group**:
A shared, read-only dynamic workflow filter combining built-in presets (Published, Drafts, Archived) and structured rules over tags, published state, and workflow name patterns.
_Avoid_: virtual folder, tag tree, saved search

**View Preferences**:
Per-browser UI state such as expanded/collapsed folder nodes, temporary plugin visibility toggle, or the corner the Mascot sits in, kept locally without affecting shared Folder Service data.
_Avoid_: UI metadata, metadata store, server config

**Bulk Organizer**:
An on-demand drawer or modal opened from the Sidebar Tree for multi-workflow organization actions such as bulk moving across Managed Folders.
_Avoid_: management page, dashboard, admin view

**Mascot**:
The optional animated character, an octopus named Actopus, that floats over the Host UI and shows what the current workflow run is doing. It is decoration: everything else works the same without it.
_Avoid_: assistant, chatbot, avatar, pet

**Graceful Fallback**:
The automatic safety state in which the extension restores native Host UI visibility, detaches all plugin mounts and observers, and shows a small once-per-version dismissible notice when DOM anchors fail or an unhandled runtime error occurs.
_Avoid_: crash handler, safe mode, bypass
