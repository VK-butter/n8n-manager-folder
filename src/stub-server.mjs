import http from 'node:http';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const STUB_PLUGIN_JS = `(function () {
  try {
    var sentryMeta = document.querySelector('meta[name="n8n:config:sentry"]');
    var release = 'unknown';
    if (sentryMeta && sentryMeta.content) {
      try {
        release = JSON.parse(atob(sentryMeta.content)).release || 'unknown';
      } catch (_) {}
    }
    window.n8nExternalHooks = window.n8nExternalHooks || {};
    window.n8nExternalHooks.main = window.n8nExternalHooks.main || {};
    window.n8nExternalHooks.main.routeChange = window.n8nExternalHooks.main.routeChange || [];
    window.n8nExternalHooks.main.routeChange.push(function () {
      try {
        window.__N8N_FOLDER_MANAGER_STUB__ = { loaded: true, release: release };
      } catch (_) {}
    });
    fetch('/_folder-manager/api/health', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        console.info('[n8n-manager-folder] stub hook active', { release: release, health: data });
      })
      .catch(function (err) {
        console.warn('[n8n-manager-folder] stub health check failed', err);
      });
  } catch (err) {
    console.warn('[n8n-manager-folder] stub init failed gracefully', err);
  }
})();
`;

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/_folder-manager/api/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({ status: 'ok', service: 'n8n-manager-folder-stub', mode: 'stub' }));
    return;
  }

  if (urlPath === '/_folder-manager/plugin.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache'
    });
    res.end(STUB_PLUGIN_JS);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
});

server.listen(PORT, HOST, () => {
  console.log(`[folder-service-stub] listening on http://${HOST}:${PORT}`);
});
