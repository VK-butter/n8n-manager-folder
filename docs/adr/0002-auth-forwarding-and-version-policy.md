# ADR-0002: Session-Cookie Auth Forwarding & DOM-Anchor-First Version Policy

Status: accepted

## Context

The **Folder Service** runs as a same-origin sidecar alongside self-hosted n8n Community Edition and must authenticate browser requests without separate user credentials or API keys. At the same time, n8n releases frequent minor and major updates (`2.x` -> `3.x` -> future `4.x`), so brittle semver allowlists would unnecessarily break working deployments while DOM changes must never crash the Host UI.

## Decision

1. **Configurable Authentication (`AUTH_MODE`)**:
   - **`n8n-cookie` (default):** Extracts the incoming `Cookie` header (`n8n-auth`) and `browser-id` header (`localStorage['n8n-browserId']`, embedded by n8n inside the session JWT) and validates them internally via `GET ${N8N_INTERNAL_URL}/rest/login` (not `/rest/me`, which returns `404`). Valid responses are cached in memory for **30 seconds** keyed by `SHA-256(cookie + "|" + browserId)` (`{ userId, email, role }`). `401`/`403` responses evict the cache entry and return `401`; unreachable or `5xx` n8n responses **fail closed with `503 Service Unavailable`**. Works identically over HTTPS and plain HTTP LAN (`N8N_SECURE_COOKIE=false`).
   - **`trusted-proxy`:** Trusts an operator-configured header (`TRUSTED_PROXY_USER_HEADER`, default `Remote-User`) when n8n and the sidecar sit behind an authenticating reverse proxy (e.g. Authentik, Authelia, Tailscale). Rejects missing headers with `401`.
   - **`none`:** Explicit opt-in for isolated local development (`userId = 'default'`).

2. **DOM-Anchor-First Version Compatibility Policy**:
   - **No hard major-version block:** The embedded bundle does **not** reject `n8n@4.x` or unverified minor versions solely by semver number.
   - **Dialect adaptation via `<meta name="n8n:config:sentry">`:** Read `release` (`n8n@X.Y.Z`) synchronously to choose optimal REST dialects (e.g., `GET /rest/workflows/:id/exists` vs `GET /rest/workflows/:id` on `2.0.x`, `POST /:id/activate` payload fields), degrading individual optional parity actions if an endpoint returns `404`/`422`.
   - **Deterministic Graceful Fallback:** `#side-menu` / `#sidebar` / `#content` DOM anchor checks were retired when [ADR-0004](./0004-frontend-bundle-and-shadow-dom.md) replaced native DOM injection with the floating **Folder Modal**. **Graceful Fallback** now triggers on unhandled runtime/render errors (or explicit simulation), immediately detaching all plugin Shadow Hosts and observers, emitting one `console.warn`, and rendering a small once-per-version dismissible corner toast (persisted in `localStorage`).

## Consequences

- `AUTH_MODE=n8n-cookie` provides zero-config SSO with n8n's own login session across both HTTP and HTTPS without sharing n8n's JWT signing secret (`N8N_ENCRYPTION_KEY`) with the sidecar.
- Fail-closed `503` prevents unauthorized writes while n8n is restarting or misconfigured.
- DOM-anchor-first keeps the extension resilient across minor and compatible major upgrades while preserving complete Host UI safety when layout selectors eventually break.
