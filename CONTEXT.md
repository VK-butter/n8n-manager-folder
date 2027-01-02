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
A shared hierarchical workflow folder owned by the Folder Service, where each workflow belongs to at most one folder, sibling ordering and nesting are shared across users, selecting a parent folder rolls up all workflows across its descendant subtree, and deleting a folder promotes its child folders and workflows upward without deleting workflows in n8n and puts the folder in the Trash.
_Avoid_: native folder, directory, project, bucket

**Trash**:
The shared list of deleted Managed Folders, each with who deleted it and when, from which everyone can restore a folder for 30 days.
_Avoid_: recycle bin, archive (that is a state of a workflow in n8n), history

**Unassigned**:
The virtual root view containing workflows that are not currently assigned to any Managed Folder.
_Avoid_: root folder, uncategorized, orphan list

**Folder Store**:
The swappable persistence boundary inside the Folder Service (defaulting to SQLite with an optional PostgreSQL adapter) that stores Managed Folders and shared organization state.
_Avoid_: metadata store, n8n DB, localStorage layer

**Command Hub**:
The window over the Host UI that holds all pages of the extension, one Hub Tab at a time beside the Folder Panel, opened from the Mascot or with a shortcut.
_Avoid_: Folder Modal, Actopus window, dashboard, calendar

**Hub Tab**:
One page of the Command Hub: Workflow, Schedule, Form & Webhook or Dashboard.
_Avoid_: view, section, module

**Folder Panel**:
The navigation on the left of the Command Hub with Pinned Items, Managed Folders and Smart Groups, which stays in place on every Hub Tab.
_Avoid_: sidebar (that is n8n's), folder tree, left menu

**Folder Scope**:
The one choice in the Folder Panel (all workflows, Unassigned, a Managed Folder with its subfolders, or a Smart Group) that limits what every Hub Tab shows.
_Avoid_: folder filter, active view, selected folder

**Entry Point**:
A trigger through which something outside n8n can start a workflow over the web: a form, a webhook, a chat, an MCP server or the trigger of an app such as Telegram.
_Avoid_: endpoint, URL, webhook (that is only one kind)

**Dashboard**:
A card on the Dashboard tab, shared by everyone, with a name, an artwork and the address of a page worth opening, which opens in a new browser tab. It belongs to at most one Managed Folder.
_Avoid_: chart, report, bookmark, widget, the Command Hub itself

**Linked Dashboard**:
A Dashboard that belongs to one form or webhook of a workflow and takes its name, address and folder from there, instead of from a person. It stays linked when the workflow is switched off, archived or deleted.
_Avoid_: automatic card, synced card, webhook card

**Team Pin**:
A pin on a Dashboard that is the same for everyone and keeps it before all Dashboards without one.
_Avoid_: Pinned Item (that is one user's bookmark in the Folder Panel), favorite, global pin

**Pinned Item**:
A per-user bookmark of a workflow or Managed Folder persisted in the Folder Service to stay fixed at the top of that user's Folder Panel.
_Avoid_: favorite, star, shortcut

**Smart Group**:
A shared, read-only dynamic workflow filter combining built-in presets (Published, Drafts, Archived) and structured rules over tags, published state, and workflow name patterns.
_Avoid_: virtual folder, tag tree, saved search

**View Preferences**:
Per-browser UI state such as expanded/collapsed folder nodes, sidebar and workflow-table column widths, Relation Map layer toggles, temporary plugin visibility toggle, or the corner the Mascot sits in, kept locally without affecting shared Folder Service data.
_Avoid_: UI metadata, metadata store, server config

**Bulk Organizer**:
An on-demand modal opened from the Command Hub for multi-workflow organization actions such as bulk moving across Managed Folders.
_Avoid_: management page, dashboard, admin view

**Mascot**:
The animated character, an octopus named Actopus, that floats over the Host UI, reflects live workflow run states, and acts as the primary launcher for the Command Hub.
_Avoid_: assistant, chatbot, avatar, pet

**Graceful Fallback**:
The automatic safety state in which the extension restores native Host UI visibility, detaches all plugin mounts and observers, and shows a small once-per-version dismissible notice when DOM anchors fail or an unhandled runtime error occurs.
_Avoid_: crash handler, safe mode, bypass

**Relation Map**:
An interactive 2.5D isometric diagram on the Workflow tab showing workflow calls, error-workflow links, data tables, and connected databases or external systems (derived from n8n credentials and native n8n icons) for the active view.
_Avoid_: dependency chart, flow canvas, node graph
