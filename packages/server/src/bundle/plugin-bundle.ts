import crypto from 'node:crypto';
import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';

interface CachedBundle {
  mtimeMs: number;
  size: number;
  content: Buffer;
  etag: string;
}

export function registerPluginBundleRoute(app: FastifyInstance, bundlePath: string): void {
  let cachedBundle: CachedBundle | null = null;
  let inFlightRead: Promise<CachedBundle | null> | null = null;

  const readFreshBundle = async (): Promise<CachedBundle | null> => {
    try {
      const stat = await fs.promises.stat(bundlePath);
      if (cachedBundle && cachedBundle.mtimeMs === stat.mtimeMs && cachedBundle.size === stat.size) {
        return cachedBundle;
      }
      const content = await fs.promises.readFile(bundlePath);
      const etag = `"${crypto.createHash('sha256').update(content).digest('hex').slice(0, 16)}"`;
      cachedBundle = { mtimeMs: stat.mtimeMs, size: stat.size, content, etag };
      return cachedBundle;
    } catch {
      cachedBundle = null;
      return null;
    }
  };

  const getCachedBundle = async (): Promise<CachedBundle | null> => {
    if (cachedBundle) {
      try {
        const stat = await fs.promises.stat(bundlePath);
        if (cachedBundle.mtimeMs === stat.mtimeMs && cachedBundle.size === stat.size) {
          return cachedBundle;
        }
      } catch {
        cachedBundle = null;
        return null;
      }
    }

    if (!inFlightRead) {
      inFlightRead = readFreshBundle().finally(() => {
        inFlightRead = null;
      });
    }

    return inFlightRead;
  };

  app.get('/_folder-manager/plugin.js', async (req, reply) => {
    const bundle = await getCachedBundle();
    if (!bundle) {
      return reply.code(404).send({
        error: { code: 'BUNDLE_NOT_FOUND', message: 'plugin.js bundle has not been built' },
      });
    }
    if (req.headers['if-none-match'] === bundle.etag) {
      return reply.code(304).send();
    }
    return reply
      .header('Content-Type', 'application/javascript; charset=utf-8')
      .header('Cache-Control', 'no-cache')
      .header('ETag', bundle.etag)
      .send(bundle.content);
  });
}
