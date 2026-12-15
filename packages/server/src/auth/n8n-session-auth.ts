import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthenticatedUser } from '@n8n-fm/shared';

export type AuthMode = 'n8n-cookie' | 'trusted-proxy' | 'none';

export interface AuthConfig {
  mode: AuthMode;
  n8nInternalUrl: string;
  trustedProxyUserHeader?: string;
  cacheTtlMs?: number;
  fetchImpl?: typeof fetch;
}

interface CacheEntry {
  user: AuthenticatedUser;
  expiresAt: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    fmUser?: AuthenticatedUser;
  }
}

function hashCookie(cookieHeader: string): string {
  return crypto.createHash('sha256').update(cookieHeader).digest('hex');
}

function extractN8nAuthCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith('n8n-auth=')) {
      const value = trimmed.slice('n8n-auth='.length);
      return value.length > 0 ? trimmed : null;
    }
  }
  return null;
}

export class N8nSessionAuthenticator {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly cacheTtlMs: number;
  private readonly trustedHeader: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: AuthConfig) {
    this.cacheTtlMs = config.cacheTtlMs ?? 30_000;
    this.trustedHeader = (config.trustedProxyUserHeader || 'remote-user').toLowerCase();
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async authenticate(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    if (this.config.mode === 'none') {
      req.fmUser = { id: 'default', role: 'local-dev' };
      return true;
    }

    if (this.config.mode === 'trusted-proxy') {
      const rawHeader = req.headers[this.trustedHeader];
      const userId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
      if (!userId || userId.trim().length === 0) {
        reply.code(401).send({
          error: { code: 'UNAUTHORIZED', message: `Missing trusted proxy header: ${this.trustedHeader}` },
        });
        return false;
      }
      req.fmUser = { id: userId.trim() };
      return true;
    }

    const cookieHeader = req.headers.cookie;
    const authCookie = extractN8nAuthCookie(cookieHeader);
    if (!authCookie) {
      reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Missing n8n-auth session cookie' },
      });
      return false;
    }

    const rawBrowserId = req.headers['browser-id'];
    const browserId =
      typeof rawBrowserId === 'string' && rawBrowserId.trim().length > 0
        ? rawBrowserId.trim()
        : undefined;

    const cacheKey = hashCookie(`${authCookie}|${browserId ?? ''}`);
    const now = Date.now();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      req.fmUser = cached.user;
      return true;
    }

    const baseUrl = this.config.n8nInternalUrl.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await this.fetchImpl(`${baseUrl}/rest/login`, {
        method: 'GET',
        headers: {
          cookie: cookieHeader || authCookie,
          accept: 'application/json',
          ...(browserId ? { 'browser-id': browserId } : {}),
        },
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        this.cache.delete(cacheKey);
        reply.code(401).send({
          error: { code: 'UNAUTHORIZED', message: 'Invalid or expired n8n session' },
        });
        return false;
      }

      if (!response.ok) {
        reply.code(503).send({
          error: {
            code: 'N8N_UNAVAILABLE',
            message: `n8n auth verification returned status ${response.status}`,
          },
        });
        return false;
      }

      const json = (await response.json()) as {
        data?: { id?: string; email?: string; role?: string };
        id?: string;
        email?: string;
        role?: string;
      };
      const payload = json.data ?? json;
      if (!payload?.id) {
        reply.code(401).send({
          error: { code: 'UNAUTHORIZED', message: 'Unexpected n8n session payload' },
        });
        return false;
      }

      const user: AuthenticatedUser = {
        id: String(payload.id),
        email: payload.email,
        role: payload.role,
      };
      this.cache.set(cacheKey, { user, expiresAt: now + this.cacheTtlMs });
      req.fmUser = user;
      return true;
    } catch {
      reply.code(503).send({
        error: { code: 'N8N_UNAVAILABLE', message: 'Unable to reach n8n session endpoint' },
      });
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
