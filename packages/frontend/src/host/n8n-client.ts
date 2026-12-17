import type { WorkflowDependenciesMap, WorkflowSummary } from '@n8n-fm/shared';

export interface N8nTag {
  id: string;
  name: string;
}

interface RawWorkflow {
  id: string;
  name: string;
  active?: boolean;
  activeVersionId?: string | null;
  versionId?: string;
  checksum?: string;
  isArchived?: boolean;
  updatedAt?: string;
  createdAt?: string;
  tags?: Array<{ id: string; name: string } | string>;
  nodes?: unknown[];
  connections?: Record<string, unknown>;
  settings?: Record<string, unknown>;
}

function unwrapData<T>(payload: unknown): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

function normalizeTags(raw: RawWorkflow['tags'], tagLookup: Map<string, string>): N8nTag[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string') {
        return { id: item, name: tagLookup.get(item) ?? item };
      }
      return { id: String(item.id), name: String(item.name) };
    })
    .filter((t) => Boolean(t.id));
}

export function getN8nBrowserId(): string | null {
  try {
    return window.localStorage.getItem('n8n-browserId');
  } catch {
    return null;
  }
}

export class N8nRestClient {
  private readonly base: string;

  constructor(restPrefix = 'rest') {
    this.base = `/${restPrefix.replace(/^\/+|\/+$/g, '')}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const browserId = getN8nBrowserId();
    const res = await fetch(`${this.base}${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        accept: 'application/json',
        ...(browserId ? { 'browser-id': browserId } : {}),
        ...(init.headers || {}),
      },
    });
    if (!res.ok) {
      let msg = `n8n API error (${res.status})`;
      try {
        const errBody = (await res.json()) as { message?: string };
        if (errBody?.message) msg = errBody.message;
      } catch {
        // Ignore parse failure
      }
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return undefined as T;
    const json = await res.json();
    return unwrapData<T>(json);
  }

  async listTags(): Promise<N8nTag[]> {
    const data = await this.request<N8nTag[]>('/tags');
    return Array.isArray(data) ? data : [];
  }

  async createTag(name: string): Promise<N8nTag> {
    return this.request<N8nTag>('/tags', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim() }),
    });
  }

  async listWorkflows(tagsHint?: N8nTag[]): Promise<WorkflowSummary[]> {
    const tagLookup = new Map<string, string>((tagsHint ?? []).map((t) => [t.id, t.name]));
    const all: WorkflowSummary[] = [];
    const take = 100;
    let skip = 0;

    for (let page = 0; page < 50; page += 1) {
      const qs = new URLSearchParams({
        take: String(take),
        skip: String(skip),
        filter: JSON.stringify({}),
      });
      const browserId = getN8nBrowserId();
      const res = await fetch(`${this.base}/workflows?${qs.toString()}`, {
        credentials: 'same-origin',
        headers: {
          accept: 'application/json',
          ...(browserId ? { 'browser-id': browserId } : {}),
        },
      });
      if (!res.ok) throw new Error(`Failed to list workflows (${res.status})`);
      const json = (await res.json()) as { data?: RawWorkflow[]; count?: number };
      const rows = Array.isArray(json.data) ? json.data : [];
      for (const w of rows) {
        all.push({
          id: String(w.id),
          name: String(w.name),
          active: Boolean(w.active || w.activeVersionId),
          isArchived: Boolean(w.isArchived),
          versionId: w.versionId,
          checksum: w.checksum,
          updatedAt: w.updatedAt ?? new Date().toISOString(),
          createdAt: w.createdAt,
          tags: normalizeTags(w.tags, tagLookup),
        });
      }
      if (rows.length < take || (typeof json.count === 'number' && all.length >= json.count)) {
        break;
      }
      skip += take;
    }
    return all;
  }

  async createWorkflow(options: { name?: string; tagIds?: string[] }): Promise<WorkflowSummary> {
    let resolvedName = options.name?.trim();
    if (!resolvedName) {
      const nameResp = await this.request<{ name: string }>('/workflows/new');
      resolvedName = nameResp.name || 'My workflow';
    }
    const created = await this.request<RawWorkflow>('/workflows', {
      method: 'POST',
      body: JSON.stringify({
        name: resolvedName,
        nodes: [],
        connections: {},
        settings: {},
        tags: options.tagIds ?? [],
      }),
    });
    return {
      id: String(created.id),
      name: String(created.name),
      active: Boolean(created.active || created.activeVersionId),
      isArchived: Boolean(created.isArchived),
      versionId: created.versionId,
      checksum: created.checksum,
      updatedAt: created.updatedAt ?? new Date().toISOString(),
      tags: normalizeTags(created.tags, new Map()),
    };
  }

  async renameWorkflow(workflowId: string, name: string, checksum?: string): Promise<void> {
    await this.request(`/workflows/${encodeURIComponent(workflowId)}?forceSave=true`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: name.trim(),
        ...(checksum ? { expectedChecksum: checksum } : {}),
      }),
    });
  }

  async setWorkflowTags(workflowId: string, tagIds: string[]): Promise<void> {
    await this.request(`/workflows/${encodeURIComponent(workflowId)}?forceSave=true`, {
      method: 'PATCH',
      body: JSON.stringify({ tags: tagIds }),
    });
  }

  async togglePublish(workflow: WorkflowSummary, nextActive: boolean): Promise<void> {
    const id = encodeURIComponent(workflow.id);
    if (nextActive) {
      try {
        await this.request(`/workflows/${id}/activate`, {
          method: 'POST',
          body: JSON.stringify({
            ...(workflow.versionId ? { versionId: workflow.versionId } : {}),
            ...(workflow.checksum ? { expectedChecksum: workflow.checksum } : {}),
          }),
        });
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 404) {
          await this.request(`/workflows/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ active: true }),
          });
          return;
        }
        throw err;
      }
      return;
    }

    try {
      await this.request(`/workflows/${id}/deactivate`, {
        method: 'POST',
        body: JSON.stringify({
          ...(workflow.checksum ? { expectedChecksum: workflow.checksum } : {}),
        }),
      });
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 404) {
        await this.request(`/workflows/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: false }),
        });
        return;
      }
      throw err;
    }
  }

  async duplicateWorkflow(workflowId: string): Promise<WorkflowSummary> {
    const src = await this.request<RawWorkflow>(`/workflows/${encodeURIComponent(workflowId)}`);
    const unique = await this.request<{ name: string }>(
      `/workflows/new?name=${encodeURIComponent(`${src.name} Copy`)}`
    );
    const tagIds = Array.isArray(src.tags)
      ? src.tags.map((t) => (typeof t === 'string' ? t : String(t.id)))
      : [];

    const created = await this.request<RawWorkflow>('/workflows', {
      method: 'POST',
      body: JSON.stringify({
        name: unique.name,
        nodes: src.nodes ?? [],
        connections: src.connections ?? {},
        settings: src.settings ?? {},
        tags: tagIds,
      }),
    });

    return {
      id: String(created.id),
      name: String(created.name),
      active: false,
      isArchived: false,
      versionId: created.versionId,
      checksum: created.checksum,
      updatedAt: created.updatedAt ?? new Date().toISOString(),
      tags: normalizeTags(created.tags, new Map()),
    };
  }

  async archiveWorkflow(workflow: WorkflowSummary): Promise<void> {
    if (workflow.active) {
      await this.togglePublish(workflow, false);
    }
    await this.request(`/workflows/${encodeURIComponent(workflow.id)}/archive`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async unarchiveWorkflow(workflowId: string): Promise<void> {
    await this.request(`/workflows/${encodeURIComponent(workflowId)}/unarchive`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async deleteWorkflow(workflow: WorkflowSummary): Promise<void> {
    if (workflow.active) {
      await this.togglePublish(workflow, false);
    }
    await this.request(`/workflows/${encodeURIComponent(workflow.id)}`, {
      method: 'DELETE',
    });
  }

  async getWorkflowDependencies(workflowIds: string[]): Promise<WorkflowDependenciesMap> {
    if (workflowIds.length === 0) return {};
    const merged: WorkflowDependenciesMap = {};
    const batchSize = 200;
    try {
      for (let i = 0; i < workflowIds.length; i += batchSize) {
        const chunk = workflowIds.slice(i, i + batchSize);
        const payload = await this.request<unknown>('/workflow-dependencies/details', {
          method: 'POST',
          body: JSON.stringify({
            resourceIds: chunk,
            resourceType: 'workflow',
          }),
        });
        const unwrapped = unwrapData<WorkflowDependenciesMap>(payload);
        if (unwrapped && typeof unwrapped === 'object') {
          Object.assign(merged, unwrapped);
        }
      }
      return merged;
    } catch (err) {
      const status = (err as { status?: number }).status;
      // n8n 2.x or instances without the dependency index return 404/400/403
      if (status === 404 || status === 400 || status === 403) {
        return merged;
      }
      throw err;
    }
  }
}
