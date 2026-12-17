import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';

describe('embedded bundle', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-fm-bundles-'));
  let close: () => Promise<void> = async () => {};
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
});
