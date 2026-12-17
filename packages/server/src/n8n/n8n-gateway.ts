import crypto from 'node:crypto';
import type { AuthenticatedUser, ReconcileResult } from '@n8n-fm/shared';
import type { FolderStore } from '../store/folder-store.js';

export type AuthMode = 'n8n-cookie' | 'trusted-proxy' | 'none';

export interface N8nGatewayConfig {
  mode: AuthMode;
  n8nInternalUrl: string;
  trustedProxyUserHeader?: string;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

export type AuthResult =
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; code: 'UNAUTHORIZED' | 'N8N_UNAVAILABLE'; message: string };

interface CacheEntry {
  user: AuthenticatedUser;
  expiresAt: number;
}

function hashKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function extractN8nAuthCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith('n8n-auth=')) {
      const value = trimmed.slice('n8n-auth='.length);
      return value.length > 0 ? trimmed : null;
    }
  }
  return null;
}

export class N8nGateway {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly baseUrl: string;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private readonly trustedHeader: string;
  private readonly now: () => number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: N8nGatewayConfig) {
    this.baseUrl = config.n8nInternalUrl.replace(/\/+$/, '');
    this.cacheTtlMs = config.cacheTtlMs ?? 30_000;
    this.maxCacheEntries = config.maxCacheEntries ?? 500;
    this.trustedHeader = (config.trustedProxyUserHeader || 'remote-user').toLowerCase();
    this.now = config.now ?? Date.now;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  get trustedProxyHeaderName(): string {
    return this.trustedHeader;
  }

  private async fetchN8n(
    path: string,
    opts: { cookieHeader?: string; browserId?: string }
  ): Promise<Response> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (opts.cookieHeader) headers.cookie = opts.cookieHeader;
    if (opts.browserId) headers['browser-id'] = opts.browserId;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private storeCacheEntry(key: string, user: AuthenticatedUser, nowMs: number): void {
    if (this.cache.size >= this.maxCacheEntries) {
      for (const [k, entry] of this.cache.entries()) {
        if (entry.expiresAt <= nowMs) {
          this.cache.delete(k);
        }
      }
      if (this.cache.size >= this.maxCacheEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) {
          this.cache.delete(oldestKey);
        }
      }
    }
    this.cache.set(key, { user, expiresAt: nowMs + this.cacheTtlMs });
  }

  async authenticateSession(input: {
    cookieHeader?: string;
    browserId?: string;
    trustedProxyUser?: string;
  }): Promise<AuthResult> {
    if (this.config.mode === 'none') {
      return { ok: true, user: { id: 'default', role: 'local-dev' } };
    }

    if (this.config.mode === 'trusted-proxy') {
      const userId = input.trustedProxyUser?.trim();
      if (!userId) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          message: `Missing trusted proxy header: ${this.trustedHeader}`,
        };
      }
      return { ok: true, user: { id: userId } };
    }

    const authCookie = extractN8nAuthCookie(input.cookieHeader);
    if (!authCookie) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Missing n8n-auth session cookie' };
    }

    const browserId = input.browserId?.trim() || undefined;
    const cacheKey = hashKey(`${authCookie}|${browserId ?? ''}`);
    const nowMs = this.now();
    const cached = this.cache.get(cacheKey);
    if (cached) {
      if (cached.expiresAt > nowMs) {
        return { ok: true, user: cached.user };
      }
      this.cache.delete(cacheKey);
    }

    try {
      const response = await this.fetchN8n('/rest/login', {
        cookieHeader: input.cookieHeader || authCookie,
        browserId,
      });

      if (response.status === 401 || response.status === 403) {
        this.cache.delete(cacheKey);
        return { ok: false, code: 'UNAUTHORIZED', message: 'Invalid or expired n8n session' };
      }

      if (!response.ok) {
        return {
          ok: false,
          code: 'N8N_UNAVAILABLE',
          message: `n8n auth verification returned status ${response.status}`,
        };
      }

      const json = (await response.json()) as {
        data?: { id?: string; email?: string; role?: string };
        id?: string;
        email?: string;
        role?: string;
      };
      const payload = json.data ?? json;
      if (!payload?.id) {
        return { ok: false, code: 'UNAUTHORIZED', message: 'Unexpected n8n session payload' };
      }

      const user: AuthenticatedUser = {
        id: String(payload.id),
        email: payload.email,
        role: payload.role,
      };
      this.storeCacheEntry(cacheKey, user, nowMs);
      return { ok: true, user };
    } catch {
      return {
        ok: false,
        code: 'N8N_UNAVAILABLE',
        message: 'Unable to reach n8n session endpoint',
      };
    }
  }

  private async verifyWorkflowMissing(
    workflowId: string,
    opts: { cookieHeader?: string; browserId?: string }
  ): Promise<boolean> {
    const encodedId = encodeURIComponent(workflowId);
    try {
      const existsRes = await this.fetchN8n(`/rest/workflows/${encodedId}/exists`, opts);

      if (existsRes.status === 200) {
        const payload = (await existsRes.json()) as { data?: { exists?: boolean }; exists?: boolean };
        const exists = payload?.data?.exists ?? payload?.exists;
        return exists === false;
      }

      // Fallback for n8n 2.0.x where /exists does not exist (returns 404 Cannot GET)
      if (existsRes.status === 404) {
        const bodyText = await existsRes.text();
        if (bodyText.includes('Cannot GET')) {
          const wfRes = await this.fetchN8n(`/rest/workflows/${encodedId}`, opts);
          return wfRes.status === 404;
        }
        return true;
      }

      return false;
    } catch {
      // Fail-safe: never delete an assignment on network or transient errors
      return false;
    }
  }

  async reconcileWorkflows(
    store: FolderStore,
    opts: {
      candidateWorkflowIds?: string[];
      dryRun?: boolean;
      cookieHeader?: string;
      browserId?: string;
    }
  ): Promise<ReconcileResult> {
    const candidates = opts.candidateWorkflowIds
      ? Array.from(new Set(opts.candidateWorkflowIds))
      : Array.from(new Set((await store.listAssignments()).map((a) => a.workflowId)));

    const confirmedMissing: string[] = [];
    const concurrency = 8;
    let cursor = 0;

    const worker = async () => {
      while (cursor < candidates.length) {
        const idx = cursor;
        cursor += 1;
        const wfId = candidates[idx];
        const isMissing = await this.verifyWorkflowMissing(wfId, {
          cookieHeader: opts.cookieHeader,
          browserId: opts.browserId,
        });
        if (isMissing) {
          confirmedMissing.push(wfId);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, candidates.length) }, () => worker())
    );

    const removedWorkflowIds = opts.dryRun
      ? confirmedMissing
      : await store.removeMissingWorkflows(confirmedMissing);

    return {
      checkedCount: candidates.length,
      removedWorkflowIds,
    };
  }
}
