// Playwright snippet (Playwright MCP browser_run_code with `filename`), in a page signed in to the perf stack on 8090.
// Opens the Command Hub on a light n8n page and reports, per bundle, median [min-max] of:
//   dataMs  the last workflow or dependency read answered     mapMs  the Relation Map drawn
//   credsMs n8n's node type list read (credentials in the map)  long  main-thread long tasks: sum / longest
// rttMs and cpu mimic an office PC reaching the server. The browser cache stays on, as n8n has read the type lists.
// bundles: plugin.js files built on this machine, run in turn so that drift hits all alike ('' is the stack's own).
async (page) => {
  const PERF = { rttMs: 60, cpu: 4, runs: 8, bundles: [''] };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  const raw = Object.fromEntries(PERF.bundles.map((b) => [b, []]));
  for (let run = 0; run < PERF.runs; run++) {
    for (const bundle of PERF.bundles) {
      await page.unroute('**/_folder-manager/plugin.js');
      if (bundle) await page.route('**/_folder-manager/plugin.js', (r) => r.fulfill({ path: bundle, contentType: 'text/javascript' }));
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await page.goto('http://localhost:8090/home/credentials');
      await page.waitForFunction(() => Boolean(window.__n8nFolderManagerDebug), null, { timeout: 30000 });
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(500);
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: PERF.rttMs, downloadThroughput: -1, uploadThroughput: -1 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: PERF.cpu });
      raw[bundle].push(await page.evaluate(async () => {
        const roots = [...document.querySelectorAll('*')].map((e) => e.shadowRoot).filter(Boolean);
        const find = (sel) => roots.map((s) => s.querySelector(sel)).find(Boolean) ?? null;
        const long = [];
        const obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
        obs.observe({ type: 'longtask' });
        performance.clearResourceTimings();
        const t0 = performance.now();
        window.__n8nFolderManagerDebug.openModal();
        let map = 0;
        let creds = 0;
        const end = (p) => Math.max(0, ...performance.getEntriesByType('resource').filter((r) => r.name.includes(p)).map((r) => r.responseEnd - t0));
        while (performance.now() - t0 < 30000 && !(map && creds)) {
          await new Promise((r) => setTimeout(r, 20));
          const svg = find('[data-testid="fm-iso-svg"]');
          if (!map && svg && svg.querySelectorAll('g').length > 20) map = performance.now() - t0;
          if (!creds && end('/types/nodes.json')) creds = end('/types/nodes.json');
          if (map && !creds && performance.now() - t0 > map + 8000) break; // this build never reads them
        }
        await new Promise((r) => setTimeout(r, 300));
        obs.disconnect();
        return { dataMs: Math.max(end('/rest/workflows'), end('/rest/workflow-dependencies')), mapMs: map, credsMs: creds,
          longSum: long.reduce((a, b) => a + b, 0), longMax: Math.max(0, ...long) };
      }));
    }
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.unroute('**/_folder-manager/plugin.js');
  const stat = (xs) => { const s = [...xs].sort((a, b) => a - b); return `${Math.round(s[s.length >> 1])} [${Math.round(s[0])}-${Math.round(s.at(-1))}]`; };
  return Object.fromEntries(Object.entries(raw).map(([b, rs]) => [b.split('/').slice(-2, -1)[0] || 'stack', Object.fromEntries(
    ['dataMs', 'mapMs', 'credsMs', 'longSum', 'longMax'].map((k) => [k, stat(rs.map((r) => r[k]))]))]));
}
