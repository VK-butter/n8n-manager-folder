# Local Development Harness (n8n CE + Caddy + Folder Service)

This harness runs an unregistered, offline-safe `n8n` Community Edition instance behind Caddy on `http://localhost:8088`, routing `/_folder-manager/*` to the **Folder Service** on the same origin and loading the single embedded bundle (Folder Manager Float Modal + Actopus launcher) via `EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js`.

## Quick Start

```powershell
docker compose -f dev/docker-compose.yml up -d --build
```

Open `http://localhost:8088` in your browser.

## Testing Against n8n 2.x

Override `N8N_IMAGE` to verify behavior against `2.50.12` (or `2.0.0`):

```powershell
$env:N8N_IMAGE = "n8nio/n8n:2.50.12"
docker compose -f dev/docker-compose.yml up -d --build
```

## Verification Checks

```powershell
# 1. Folder Service health
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8088/_folder-manager/api/health

# 2. CSP nonce & external frontend hook injection
$res = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8088/
$res.Headers["Content-Security-Policy"]
$res.Content | Select-String -Pattern "plugin\.js"
```

## Reset Local State

```powershell
docker compose -f dev/docker-compose.yml down -v
```

## Many Workflows (performance)

A second stack on `http://localhost:8090` (compose project `perf`), with fake workflows shaped like production
(9 of 10 archived, some on a Schedule, some calling each other):

```powershell
docker compose -p perf -f dev/docker-compose.yml -f dev/docker-compose.perf.yml up -d --build
node dev/seed-workflows.mjs 800 9 > dev/.seed.json
docker cp dev/.seed.json perf-n8n-1:/tmp/seed.json
docker exec perf-n8n-1 n8n import:workflow --input=/tmp/seed.json
```

Create the owner on `http://localhost:8090`, then run `dev/measure-open-hub.pw.js` in a signed-in Playwright page
(it opens the Command Hub and reports the time to the Relation Map, the requests, long tasks and a CPU profile).
