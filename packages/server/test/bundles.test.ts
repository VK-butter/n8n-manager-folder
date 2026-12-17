import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/server.js';

describe('embedded bundle', () => {
  let dir = '';
  let close: () => Promise<void> = async () => {};
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-fm-bundles-'));
  });
  afterEach(async () => {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('serves plugin.js with 404 when unbuilt, then 200 and 304 ETag revalidation', async () => {
    const pluginBundlePath = path.join(dir, 'plugin.js');
    const { app, store } = await createServer({ sqlitePath: ':memory:', pluginBundlePath });
    close = async () => {
      await app.close();
      await store.close();
    };

    const unbuilt = await app.inject('/_folder-manager/plugin.js');
    expect([unbuilt.statusCode, unbuilt.json().error.code]).toEqual([404, 'BUNDLE_NOT_FOUND']);

    fs.writeFileSync(pluginBundlePath, 'plugin()');
    const plugin = await app.inject('/_folder-manager/plugin.js');
    expect(plugin.body).toBe('plugin()');
    expect(plugin.headers).toMatchObject({
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'no-cache',
    });
    expect(plugin.headers.etag).toBeTruthy();

    const again = await app.inject({
      url: '/_folder-manager/plugin.js',
      headers: { 'if-none-match': String(plugin.headers.etag) },
    });
    expect([again.statusCode, again.body]).toEqual([304, '']);
  });

  it('caches unchanged plugin.js via async fs.promises, invalidates on update/delete, and handles concurrent hits', async () => {
    const pluginBundlePath = path.join(dir, 'plugin.js');
    fs.writeFileSync(pluginBundlePath, 'plugin("v1")');

    const readSpy = vi.spyOn(fs.promises, 'readFile');
    const { app, store } = await createServer({ sqlitePath: ':memory:', pluginBundlePath });
    close = async () => {
      readSpy.mockRestore();
      await app.close();
      await store.close();
    };

    const hits = await Promise.all([
      app.inject('/_folder-manager/plugin.js'),
      app.inject('/_folder-manager/plugin.js'),
      app.inject('/_folder-manager/plugin.js'),
    ]);
    expect(hits.every((r) => r.statusCode === 200 && r.body === 'plugin("v1")')).toBe(true);
    const etags = new Set(hits.map((r) => r.headers.etag));
    expect(etags.size).toBe(1);
    const initialReads = readSpy.mock.calls.filter(([p]) => p === pluginBundlePath).length;
    expect(initialReads).toBeGreaterThanOrEqual(1);

    // Unchanged file hit reuses memory cache without reading disk again
    const cachedHit = await app.inject('/_folder-manager/plugin.js');
    expect(cachedHit.statusCode).toBe(200);
    expect(readSpy.mock.calls.filter(([p]) => p === pluginBundlePath).length).toBe(initialReads);

    // Updating the bundle invalidates the cached ETag
    fs.writeFileSync(pluginBundlePath, 'plugin("v2-updated")');
    const oldEtag = String(hits[0].headers.etag);
    const updated = await app.inject({
      url: '/_folder-manager/plugin.js',
      headers: { 'if-none-match': oldEtag },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.body).toBe('plugin("v2-updated")');
    expect(updated.headers.etag).not.toBe(oldEtag);

    // Removing the bundle returns 404 again
    fs.rmSync(pluginBundlePath);
    const missing = await app.inject('/_folder-manager/plugin.js');
    expect([missing.statusCode, missing.json().error.code]).toEqual([404, 'BUNDLE_NOT_FOUND']);
  });
});
