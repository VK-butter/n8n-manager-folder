# n8n Manager Folder

An embedded sidebar UI extension for self-hosted n8n Community Edition that surfaces and organizes workflows using native folders, pins, and smart filters.

## Language

**Host UI**:
The running n8n web application in the user's browser into which the extension mounts.
_Avoid_: parent app, target page, wrapper

**Native Folder**:
A workflow folder stored and managed by n8n itself, serving as the single source of truth for workflow folder hierarchy.
_Avoid_: directory, project, bucket

**Sidebar Tree**:
The persistent navigation panel mounted into the left sidebar of the Host UI displaying Pinned Items, Native Folders, and Smart Groups.
_Avoid_: left menu, drawer, explorer

**Pinned Item**:
A workflow or Native Folder bookmarked by the user to stay fixed at the top of the Sidebar Tree for quick access.
_Avoid_: favorite, star, shortcut

**Smart Group**:
A dynamic, read-only workflow filter defined by rules such as tags, published state, or workflow name prefixes (for example `lib__*` or `tmp__*`).
_Avoid_: virtual folder, tag tree, saved search

**UI Metadata**:
Presentation-only preferences layered on top of Native Folders and workflows—such as pins, colors, custom sort order, collapse state, and Smart Group rules—that do not alter n8n's own data.
_Avoid_: sidecar data, local cache, config

**Metadata Store**:
The swappable persistence boundary responsible for reading and writing UI Metadata independently of the Host UI.
_Avoid_: localStorage layer, database, state store

**Bulk Organizer**:
An on-demand drawer or modal opened from the Sidebar Tree for multi-workflow organization actions such as bulk moving across Native Folders.
_Avoid_: management page, dashboard, admin view

**Graceful Fallback**:
The automatic safety state in which the extension hides or disables itself without disrupting the Host UI when an unsupported n8n version or DOM structure change is detected.
_Avoid_: crash handler, safe mode, bypass
