import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerPluginBundleRoute } from './bundle/plugin-bundle.js';
import { N8nGateway, type AuthMode } from './n8n/n8n-gateway.js';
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
  now?: () => number;
  store?: FolderStore;
}

const VALID_AUTH_MODES = new Set<AuthMode>(['n8n-cookie', 'trusted-proxy', 'none']);

function resolveAuthMode(explicit?: AuthMode): AuthMode {
  const raw = explicit ?? process.env.AUTH_MODE ?? 'n8n-cookie';
  if (!VALID_AUTH_MODES.has(raw as AuthMode)) {
    throw new Error(`Invalid AUTH_MODE "${raw}"; expected one of: n8n-cookie, trusted-proxy, none`);
  }
  return raw as AuthMode;
}

function resolveDefaultPluginPath(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, '../../frontend/dist/plugin.js');
}

export async function createServer(options: ServerOptions = {}): Promise<{
  app: FastifyInstance;
  store: FolderStore;
}> {
  const storageDriver =
    options.storageDriver ?? (process.env.STORAGE_DRIVER === 'postgres' ? 'postgres' : 'sqlite');
  const n8nInternalUrl = options.n8nInternalUrl ?? process.env.N8N_INTERNAL_URL ?? 'http://n8n:5678';
  const authMode = resolveAuthMode(options.authMode);

  const store =
    options.store ??
    (storageDriver === 'postgres'
      ? new PostgresFolderStore(options.databaseUrl ?? process.env.DATABASE_URL ?? '')
      : new SqliteFolderStore(
          options.sqlitePath ?? process.env.SQLITE_PATH ?? '/data/folder-manager.db',
          options.now
        ));

  await store.init();

  const gateway = new N8nGateway({
    mode: authMode,
    n8nInternalUrl,
    trustedProxyUserHeader:
      options.trustedProxyUserHeader ?? process.env.TRUSTED_PROXY_USER_HEADER,
    fetchImpl: options.fetchImpl,
    now: options.now,
  });

  const app = Fastify({ logger: false });

  registerApiRoutes(app, {
    store,
    gateway,
    storageDriver,
    version: '0.1.0',
  });

  const bundlePath =
    options.pluginBundlePath ?? process.env.PLUGIN_BUNDLE_PATH ?? resolveDefaultPluginPath();
  registerPluginBundleRoute(app, bundlePath);

  return { app, store };
}
