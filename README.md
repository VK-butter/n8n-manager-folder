# n8n-manager-folder

An open-source, offline-first embedded sidebar folder and workflow grouping extension for self-hosted **n8n Community Edition**.

It runs as a lightweight self-contained **Folder Service** sidecar behind your existing reverse proxy (Caddy/Nginx) and mounts directly into n8n's native UI via `EXTERNAL_FRONTEND_HOOKS_URLS` — requiring **no n8n code fork**, **no n8n license (`feat:folders`)**, **no outbound internet**, and **no direct writes to n8n's database**.

## Wayfinder Map

Planning and investigation for this repository are tracked on GitHub Issues using the Wayfinder map:

- [Wayfinder: Embedded Sidebar Folder & Grouping Plugin for n8n Community Edition](https://github.com/VK-butter/n8n-manager-folder/issues/1)

## Documentation

- [Domain Glossary (`CONTEXT.md`)](./CONTEXT.md) — Canonical project terminology and boundaries.
- [Issue Tracker Operations (`docs/agents/issue-tracker.md`)](./docs/agents/issue-tracker.md) — Wayfinder operations on GitHub Issues (sub-issues, native blocking edges, and frontier queries).
