import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import { N8nSessionAuthenticator, type AuthMode } from './auth/n8n-session-auth.js';
import { registerApiRoutes } from './routes/api.js';
import type { FolderStore } from './store/folder-store.js';
import { PostgresFolderStore } from './store/postgres-store.js';
import { SqliteFolderStore } from './store/sqlite-store.js';

export interface ServerOptions {
  storageDriver?: 'sqlite' | 'postgres';
  sqlitePath?: string;
  databaseUrl?: string;
  authMode?: AuthMode;
  n8nInternalUrl?: string;
  trustedProxyUserHeader?: string;
  pluginBundlePath?: string;
  fetchImpl?: typeof fetch;
  store?: FolderStore;
}

function resolveDefaultPluginPath(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, '../../frontend/dist/plugin.js');
}

export async function createServer(options: ServerOptions = {}): Promise<{
  app: FastifyInstance;
  store: FolderStore;
  authenticator: N8nSessionAuthenticator;
}> {
  const storageDriver = options.storageDriver ?? (process.env.STORAGE_DRIVER === 'postgres' ? 'postgres' : 'sqlite');
  const n8nInternalUrl = options.n8nInternalUrl ?? process.env.N8N_INTERNAL_URL ?? 'http://n8n:5678';
  const authMode: AuthMode =
    options.authMode ??
    ((process.env.AUTH_MODE as AuthMode | undefined) || 'n8n-cookie');

  const store =
    options.store ??
    (storageDriver === 'postgres'
      ? new PostgresFolderStore(options.databaseUrl ?? process.env.DATABASE_URL ?? '')
      : new SqliteFolderStore(options.sqlitePath ?? process.env.SQLITE_PATH ?? '/data/folder-manager.db'));

  await store.init();

  const authenticator = new N8nSessionAuthenticator({
    mode: authMode,
    n8nInternalUrl,
    trustedProxyUserHeader:
      options.trustedProxyUserHeader ?? process.env.TRUSTED_PROXY_USER_HEADER,
    fetchImpl: options.fetchImpl,
  });

  const app = Fastify({ logger: false });

  registerApiRoutes(app, {
    store,
    authenticator,
    n8nInternalUrl,
    storageDriver,
    version: '0.1.0',
    fetchImpl: options.fetchImpl,
  });

  const bundlePath =
    options.pluginBundlePath ?? process.env.PLUGIN_BUNDLE_PATH ?? resolveDefaultPluginPath();

  app.get('/_folder-manager/plugin.js', async (req, reply) => {
    if (!fs.existsSync(bundlePath)) {
      return reply.code(404).send({
        error: { code: 'BUNDLE_NOT_FOUND', message: 'plugin.js bundle has not been built' },
      });
    }
    const content = fs.readFileSync(bundlePath);
    const etag = `"${crypto.createHash('sha256').update(content).digest('hex').slice(0, 16)}"`;
    if (req.headers['if-none-match'] === etag) {
      return reply.code(304).send();
    }
    return reply
      .header('Content-Type', 'application/javascript; charset=utf-8')
      .header('Cache-Control', 'no-cache')
      .header('ETag', etag)
      .send(content);
  });

  return { app, store, authenticator };
}
