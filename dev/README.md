# Local Development Harness (n8n CE + Caddy + Folder Service)

This harness runs an unregistered, offline-safe `n8n` Community Edition instance behind Caddy on `http://localhost:8088`, routing `/_folder-manager/*` to the **Folder Service** on the same origin and loading the embedded UI and the optional **Mascot** via `EXTERNAL_FRONTEND_HOOKS_URLS=/_folder-manager/plugin.js;/_folder-manager/mascot.js`.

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

# 2. CSP nonce & external frontend hook injection (one script tag per bundle)
$res = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8088/
$res.Headers["Content-Security-Policy"]
$res.Content | Select-String -Pattern "plugin\.js", "mascot\.js"
```

## Reset Local State

```powershell
docker compose -f dev/docker-compose.yml down -v
```
