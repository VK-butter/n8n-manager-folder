import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';

describe('embedded bundles', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-fm-bundles-'));
  let close: () => Promise<void> = async () => {};
  afterEach(async () => {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('serves plugin.js and mascot.js side by side, each revalidated by its own ETag', async () => {
    const pluginBundlePath = path.join(dir, 'plugin.js');
    const mascotBundlePath = path.join(dir, 'mascot.js');
    fs.writeFileSync(pluginBundlePath, 'plugin()');
    const { app, store } = await createServer({ sqlitePath: ':memory:', pluginBundlePath, mascotBundlePath });
    close = async () => {
      await app.close();
      await store.close();
    };

    const unbuilt = await app.inject('/_folder-manager/mascot.js');
    expect([unbuilt.statusCode, unbuilt.json().error.code]).toEqual([404, 'BUNDLE_NOT_FOUND']);

    fs.writeFileSync(mascotBundlePath, 'mascot()');
    const [plugin, mascot] = await Promise.all(
      ['plugin.js', 'mascot.js'].map((file) => app.inject(`/_folder-manager/${file}`)),
    );
    expect([plugin.body, mascot.body]).toEqual(['plugin()', 'mascot()']);
    expect(mascot.headers).toMatchObject({
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'no-cache',
    });
    expect(mascot.headers.etag).not.toBe(plugin.headers.etag);

    const again = await app.inject({
      url: '/_folder-manager/mascot.js',
      headers: { 'if-none-match': String(mascot.headers.etag) },
    });
    expect([again.statusCode, again.body]).toEqual([304, '']);
  });
});
