# ADR-0008: Native Dependency Index Chunking, Credential Asset Enrichment, and Workflow Action Parity

Status: accepted

## Context

In production instances with more than 100 workflows, the Folder Modal's **Relation Map** showed zero relations because `POST /rest/workflow-dependencies/details` was called in chunks of 200 workflow IDs while n8n 3.5.x (`GetResourceDependenciesDto`) enforces `resourceIds: max(100)`, and the client swallowed HTTP `400` responses as empty objects. At the same time, operators need Databases and External Systems visualized on the 2.5D Relation Map using recognizable icons, and workflow rows need streamlined inline actions with native n8n Community Edition parity inside a `⋮` overflow menu.

## Decision

1. **Chunk dependency queries at `<= 100` IDs and surface validation errors**:
   - Chunk `POST /rest/workflow-dependencies/details` at at most `100` workflow IDs per request (matching n8n's own `useDependencies` composable).
   - Fall back to empty dependencies only on `404` (older n8n 2.x instances without the dependency index); never swallow HTTP `400` validation failures silently.
2. **Derive Database and External System nodes from credentials + native n8n assets**:
   - Join `credentialId` dependencies with `GET /rest/credentials` and authenticated native metadata (`/types/credentials.json`, plus `/types/nodes.json` for `node:*` icon references) to classify connected resources into Databases vs. External Systems and render n8n's own `/icons/...` SVGs directly on 2.5D blocks.
   - Keep `RelationGraphNode` extensible for future node-level parameter inspection or manual system links without changing the core graph rendering contract.
3. **Streamline inline workflow actions and match native Community Edition parity in `⋮`**:
   - Keep only `Pin`, `Rename`, `Archive/Unarchive`, and `⋮` inline on each workflow row.
   - Inside `⋮`, match n8n Community Edition workflow-card parity (`Open`, `Open in new tab`, `Publish/Unpublish`, `Duplicate`, `Edit Tags`, `Focus on 2.5D Map`, conditional `MCP Access`, and `Delete` gated strictly behind `isArchived === true` with confirmation), omitting `Share` because it requires `@Licensed('feat:sharing')`.

## Considered Options

- **N+1 full workflow JSON scanning**: Fetching `GET /rest/workflows/:id` for every workflow on modal open to inspect all nodes would solve unauthenticated HTTP Request nodes immediately, but causes severe N+1 latency on large instances. Deferred to a later opt-in/on-demand enrichment layer.
- **Custom third-party icon pack**: Bundling custom SVG icons inside `plugin.js` bloats the single-file bundle and drifts whenever n8n or community nodes update; referencing n8n's own authenticated `/icons/...` assets guarantees visual parity at zero bundle cost.
- **Allowing direct Delete on active/unarchived workflows**: Rejected in favor of matching native n8n's archive-first safety guard so live production workflows cannot be deleted in one misclick.

## Consequences

- Zero N+1 overhead on modal open and automatic icon parity with all installed n8n and community credential/node types.
- Unauthenticated HTTP Request URLs or raw SQL parameters that do not reference an n8n credential are not yet extracted automatically and remain out of scope for this phase.
- `Archive`-first deletion reduces accidental data loss while keeping permanent deletion available for archived workflows.
