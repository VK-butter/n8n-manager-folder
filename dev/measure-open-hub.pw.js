// Playwright snippet (run with the Playwright MCP browser_run_code, `filename`), signed in to the perf stack on 8090.
// Reloads n8n, opens the Command Hub, and reports the time until the Relation Map is drawn, the requests,
// main-thread long tasks and the functions that took the most CPU. RTT and CPU slow-down mimic an office PC
// reaching the production server: set them in PERF below.
async (page) => {
  // bundle: a plugin.js built on this machine, served in place of the stack's own (empty: the stack's).
  const PERF = { rttMs: 60, cpu: 4, runs: 3, bundle: '' };
  await page.unroute('**/_folder-manager/plugin.js');
  if (PERF.bundle) await page.route('**/_folder-manager/plugin.js', (r) => r.fulfill({ path: PERF.bundle, contentType: 'text/javascript' }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const results = [];
  for (let run = 0; run < PERF.runs; run++) {
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.goto('http://localhost:8090/home/credentials'); // a light n8n page, so only the plugin is measured
    await page.waitForFunction(() => Boolean(window.__n8nFolderManagerDebug), null, { timeout: 30000 });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: PERF.rttMs, downloadThroughput: -1, uploadThroughput: -1 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: PERF.cpu });
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');
    const m = await page.evaluate(async () => {
      const roots = [...document.querySelectorAll('*')].map((e) => e.shadowRoot).filter(Boolean); // the plugin mounts its roots at boot
      const find = (sel) => roots.map((s) => s.querySelector(sel)).find(Boolean) ?? null;
      const long = [];
      const obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration))));
      obs.observe({ type: 'longtask' });
      performance.clearResourceTimings();
      const t0 = performance.now();
      window.__n8nFolderManagerDebug.openModal();
      let frame = 0;
      let map = 0;
      while (performance.now() - t0 < 60000) {
        await new Promise((r) => setTimeout(r, 20));
        if (!frame && find('[data-testid="fm-hub-frame"]')) frame = performance.now() - t0;
        const svg = find('[data-testid="fm-iso-svg"]');
        if (svg && svg.querySelectorAll('g').length > 20) { map = performance.now() - t0; break; }
      }
      await new Promise((r) => setTimeout(r, 500));
      obs.disconnect();
      const byPath = {};
      for (const r of performance.getEntriesByType('resource')) {
        if (r.startTime < t0 - 1) continue;
        const k = new URL(r.name).pathname.replace(/\/workflows\/[^/]+$/, '/workflows/:id');
        const b = (byPath[k] ??= { n: 0, firstStart: Infinity, lastEnd: 0, kb: 0 });
        b.n += 1;
        b.firstStart = Math.min(b.firstStart, Math.round(r.startTime - t0));
        b.lastEnd = Math.max(b.lastEnd, Math.round(r.responseEnd - t0));
        b.kb += Math.round(r.encodedBodySize / 1024);
      }
      const svg = find('[data-testid="fm-iso-svg"]');
      return { frameMs: Math.round(frame), mapMs: Math.round(map), svgElements: svg ? svg.querySelectorAll('*').length : 0, byPath,
        longTasks: { n: long.length, sum: long.reduce((a, b) => a + b, 0), max: Math.max(0, ...long) } };
    });
    const { profile } = await cdp.send('Profiler.stop');
    const self = new Map();
    const dt = profile.timeDeltas;
    const idIndex = new Map(profile.nodes.map((n) => [n.id, n]));
    profile.samples.forEach((id, i) => {
      const n = idIndex.get(id);
      const f = n.callFrame;
      const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`;
      self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
    });
    m.topSelfMs = [...self.entries()].filter(([k]) => !k.startsWith('(idle)') && !k.startsWith('(program)'))
      .sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${Math.round(v)} ${k}`);
    results.push(m);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  return results;
}
