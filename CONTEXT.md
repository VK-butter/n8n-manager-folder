# n8n Manager Folder

An offline-first floating folder manager extension and sidecar service for self-hosted n8n Community Edition that organizes workflows into managed folders, pins, and smart groups without requiring an n8n license.

## Language

**Host UI**:
The running n8n web application in the user's browser into which the extension mounts.
_Avoid_: parent app, target page, wrapper

**Folder Service**:
The self-hosted sidecar service that serves the embedded UI bundle and persists Managed Folders, workflow assignments, Pinned Items, and Smart Group rules independently of n8n.
_Avoid_: backend proxy, plugin server, sidecar API

**Managed Folder**:
A shared hierarchical workflow folder owned by the Folder Service, where each workflow belongs to at most one folder, sibling ordering and nesting are shared across users, selecting a parent folder rolls up all workflows across its descendant subtree, and deleting a folder promotes its child folders and workflows upward without deleting workflows in n8n.
_Avoid_: native folder, directory, project, bucket

**Unassigned**:
The virtual root view containing workflows that are not currently assigned to any Managed Folder.
_Avoid_: root folder, uncategorized, orphan list

**Folder Store**:
The swappable persistence boundary inside the Folder Service (defaulting to SQLite with an optional PostgreSQL adapter) that stores Managed Folders and shared organization state.
_Avoid_: metadata store, n8n DB, localStorage layer

**Folder Modal**:
The centered two-pane overlay mounted above the Host UI when the user clicks the Mascot or presses the shortcut, containing the navigation tree and workflow list without modifying n8n's sidebar or main content slot.
_Avoid_: sidebar tree, custom page, overlay dashboard

**Command Hub**:
The page laid over the Host UI to the right of n8n's sidebar that shows what runs when, opened from its own sidebar entry or with a shortcut.
_Avoid_: dashboard, schedule page, calendar

**Pinned Item**:
A per-user bookmark of a workflow or Managed Folder persisted in the Folder Service to stay fixed at the top of that user's Folder Modal tree.
_Avoid_: favorite, star, shortcut

**Smart Group**:
A shared, read-only dynamic workflow filter combining built-in presets (Published, Drafts, Archived) and structured rules over tags, published state, and workflow name patterns.
_Avoid_: virtual folder, tag tree, saved search

**View Preferences**:
Per-browser UI state such as expanded/collapsed folder nodes, sidebar and workflow-table column widths, Relation Map layer toggles, temporary plugin visibility toggle, or the corner the Mascot sits in, kept locally without affecting shared Folder Service data.
_Avoid_: UI metadata, metadata store, server config

**Bulk Organizer**:
An on-demand modal opened from the Folder Modal for multi-workflow organization actions such as bulk moving across Managed Folders.
_Avoid_: management page, dashboard, admin view

**Mascot**:
The animated character, an octopus named Actopus, that floats over the Host UI, reflects live workflow run states, and acts as the primary launcher for the Folder Modal.
_Avoid_: assistant, chatbot, avatar, pet

**Graceful Fallback**:
The automatic safety state in which the extension restores native Host UI visibility, detaches all plugin mounts and observers, and shows a small once-per-version dismissible notice when DOM anchors fail or an unhandled runtime error occurs.
_Avoid_: crash handler, safe mode, bypass

**Relation Map**:
An interactive 2.5D isometric diagram inside the Folder Modal showing workflow calls, error-workflow links, data tables, and connected databases or external systems (derived from n8n credentials and native n8n icons) for the active view.
_Avoid_: dependency chart, flow canvas, node graph
