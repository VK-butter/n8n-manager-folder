import type { N8nHostPort } from '../domain/command-hub-controller.js';
import type {
  CredentialAssetInfo,
  CredentialResourceCategory,
  WorkflowDependenciesMap,
} from '../domain/relation-graph.js';
import type { N8nTag, WorkflowSummary } from '../domain/workflows.js';
import { getN8nBrowserId, isTimeout, requestJson } from './http.js';

export type { N8nTag };
export { getN8nBrowserId };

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

export interface TriggerNode {
  id: string;
  name: string;
  type: string;
  typeVersion?: number;
  webhookId?: string; // part of its address; the editor gives it to every node that receives calls
  disabled?: boolean;
  parameters: Record<string, unknown>;
}
export interface WorkflowTriggers {
  workflowId: string;
  published: boolean;
  versionId?: string | null; // the version that the nodes are from
  nodes: TriggerNode[] | null; // null: could not be loaded
}

export interface PublishedState {
  active: boolean;
  activeVersionId: string | null;
  versionId?: string; // the newest draft
  checksum?: string; // an older n8n may not send one
  nodes: TriggerNode[] | null;
}

const TYPES_LIMIT = 180_000; // about 17 MB of JSON, and nothing waits for it

const TRIGGER_TYPES = new Set(['n8n-nodes-base.webhook', 'n8n-nodes-base.cron', 'n8n-nodes-base.interval']);
function triggersOf(nodes: unknown[]): TriggerNode[] {
  return (nodes as TriggerNode[]).filter((n) => {
    const type = String(n?.type ?? '').toLowerCase();
    return type.endsWith('trigger') || TRIGGER_TYPES.has(type);
  });
}

interface RawCredential {
  id: string;
  name?: string;
  type?: string;
}

interface RawCredentialTypeDef {
  name?: string;
  displayName?: string;
  icon?: unknown;
  iconUrl?: unknown;
}

interface RawNodeTypeDef {
  name?: string;
  displayName?: string;
  iconUrl?: unknown;
  group?: unknown;
  credentials?: Array<{ name?: string }>;
  codex?: {
    categories?: unknown;
    subcategories?: Record<string, unknown>;
  };
}

const GENERIC_AUTH_TYPES = new Set([
  'httpbasicauth',
  'httpheaderauth',
  'httpbearerauth',
  'httpqueryauth',
  'oauth2api',
  'oauth1api',
  'jwtauth',
  'httpcustomauth',
]);

const DATABASE_TYPE_KEYWORDS = [
  'postgres',
  'mysql',
  'mariadb',
  'mongodb',
  'redis',
  'mssql',
  'microsoftsql',
  'sqlite',
  'clickhouse',
  'oracle',
  'snowflake',
  'bigquery',
  'elasticsearch',
  'opensearch',
  'dynamodb',
  'firestore',
  'supabase',
  'neon',
  'pinecone',
  'qdrant',
  'weaviate',
  'milvus',
  'chroma',
  'timescaledb',
  'influxdb',
  'cassandra',
  'neo4j',
  'redshift',
  'athena',
  'duckdb',
];

const EXTERNAL_SYSTEM_CATEGORIES = new Set([
  'communication',
  'marketing',
  'sales',
  'productivity',
  'development',
  'finance & accounting',
  'analytics',
  'support',
  'cybersecurity',
  'ai',
  'cloud',
  'data & storage',
]);

function normalizeIconPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const schemeCheck = trimmed.replace(/[\u0000-\u0020]+/g, '');
  if (schemeCheck.startsWith('//')) return undefined;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(schemeCheck)) {
    return /^https?:/i.test(schemeCheck) ? trimmed : undefined;
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function normalizeIconUrl(raw: unknown): { iconUrl?: string; iconUrlLight?: string } {
  if (typeof raw === 'string') {
    const iconUrl = normalizeIconPath(raw);
    return iconUrl ? { iconUrl } : {};
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as { light?: unknown; dark?: unknown };
    const dark = normalizeIconPath(obj.dark);
    const light = normalizeIconPath(obj.light);
    const primary = dark ?? light;
    if (!primary) return {};
    return light ? { iconUrl: primary, iconUrlLight: light } : { iconUrl: primary };
  }
  return {};
}

function indexTypeDefs<T extends { name?: string }>(raw: unknown): Map<string, T> {
  const map = new Map<string, T>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object' && typeof (item as T).name === 'string') {
        const name = (item as T).name!;
        if (name) map.set(name, item as T);
      }
    }
    return map;
  }
  if (raw && typeof raw === 'object') {
    for (const [key, val] of Object.entries(raw)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const typed = val as T;
        const name = typeof typed.name === 'string' && typed.name ? typed.name : key;
        if (name) map.set(name, typed);
      }
    }
  }
  return map;
}

function toStringArray(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [];
}

function classifyCredentialAsset(params: {
  credType: string;
  displayType?: string;
  iconUrl?: string;
  resolvedNode?: RawNodeTypeDef;
}): CredentialResourceCategory {
  const { credType, displayType, iconUrl, resolvedNode } = params;
  const typeLower = credType.toLowerCase();
  if (GENERIC_AUTH_TYPES.has(typeLower)) {
    return 'credential';
  }

  const categories = toStringArray(resolvedNode?.codex?.categories);
  const groups = toStringArray(resolvedNode?.group);
  const hasDataStorage =
    categories.some((c) => c.toLowerCase() === 'data & storage') ||
    groups.some((g) => g.toLowerCase() === 'data & storage');

  if (hasDataStorage) {
    const subcats = toStringArray(resolvedNode?.codex?.subcategories?.['Data & Storage']).map((s) =>
      s.toLowerCase(),
    );
    if (subcats.length > 0) {
      if (subcats.includes('databases') || subcats.includes('vector stores')) {
        return 'database';
      }
    } else {
      const hint = `${credType} ${displayType ?? ''} ${resolvedNode?.displayName ?? ''}`;
      if (!/spreadsheet|sheet|excel|csv|drive|dropbox|onedrive|s3|ftp|file/i.test(hint)) {
        return 'database';
      }
    }
  }

  const searchText = `${typeLower} ${(displayType ?? '').toLowerCase()}`;
  if (
    !/spreadsheet|sheet|excel/i.test(searchText) &&
    DATABASE_TYPE_KEYWORDS.some((kw) => searchText.includes(kw))
  ) {
    return 'database';
  }

  const hasExternalCategory = [...categories, ...groups].some((c) =>
    EXTERNAL_SYSTEM_CATEGORIES.has(c.toLowerCase()),
  );
  if (hasExternalCategory || iconUrl) {
    return 'external-system';
  }

  return 'credential';
}

export class N8nRestClient implements N8nHostPort {
  private readonly base: string;
  private published = new Map<string, TriggerNode[]>(); // trigger nodes of the versions that ran at the last listTriggers
  private mcpEnabledCache: boolean | null = null;
  private credentialTypesCache: Map<string, RawCredentialTypeDef> | null = null;
  private nodeTypesCache: Map<string, RawNodeTypeDef> | null = null;

  constructor(restPrefix = 'rest') {
    this.base = `/${restPrefix.replace(/^\/+|\/+$/g, '')}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const json = await requestJson<unknown>(
      `${this.base}${path}`,
      init,
      'n8n REST error',
    );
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

  /**
   * Every row of GET /workflows, each id once. A save between two pages can move a row to a page that was already read.
   * So can a deletion. When one is missing, the list is read a second time. If that is complete it counts alone, so that
   * a deleted workflow is gone; otherwise both together hide the fewest.
   */
  private async listPages(select?: string[]): Promise<RawWorkflow[]> {
    const first = new Map<string, RawWorkflow>();
    const count = await this.readPages(first, select);
    if (first.size >= count) return [...first.values()];
    const second = new Map<string, RawWorkflow>();
    const countNow = await this.readPages(second, select);
    return [...(second.size >= countNow ? second : new Map([...first, ...second])).values()];
  }

  /**
   * Adds the rows to `all`, 100 per request, and returns how many n8n says there are.
   * The first page gives the count; the other pages are asked for together, so many workflows cost two round trips, not one per page.
   */
  private async readPages(all: Map<string, RawWorkflow>, select?: string[]): Promise<number> {
    const take = 100;
    const pages = 50;
    const page = async (skip: number) => {
      const qs = new URLSearchParams({
        take: String(take),
        skip: String(skip),
        filter: JSON.stringify({}),
        ...(select ? { select: JSON.stringify(select) } : {}),
      });
      const json = await requestJson<{ data?: RawWorkflow[]; count?: number }>(
        `${this.base}/workflows?${qs.toString()}`,
        {},
        'Failed to list workflows',
      );
      return { rows: Array.isArray(json.data) ? json.data : [], count: json.count };
    };

    const first = await page(0);
    const read = [first];
    if (typeof first.count === 'number') {
      const n = Math.min(Math.ceil(first.count / take), pages);
      if (first.rows.length === take) read.push(...(await Promise.all(Array.from({ length: n - 1 }, (_, i) => page((i + 1) * take)))));
    } else {
      // Without a count, the only sign of the end is a short page
      for (let p = 1, last = first; p < pages && last.rows.length === take; p += 1) read.push((last = await page(p * take)));
    }
    for (const { rows } of read) for (const row of rows) all.set(String(row.id), row);
    return typeof first.count === 'number' ? Math.min(first.count, pages * take) : all.size;
  }

  async listWorkflows(tagsHint?: N8nTag[]): Promise<WorkflowSummary[]> {
    const tagLookup = new Map<string, string>((tagsHint ?? []).map((t) => [t.id, t.name]));
    return (await this.listPages()).map((w) => {
      const tz = w.settings?.timezone;
      return {
        id: String(w.id),
        name: String(w.name),
        active: Boolean(w.active || w.activeVersionId),
        isArchived: Boolean(w.isArchived),
        versionId: w.versionId,
        activeVersionId: w.activeVersionId,
        timezone: typeof tz === 'string' && tz && tz !== 'DEFAULT' ? tz : undefined,
        availableInMCP:
          typeof w.settings?.availableInMCP === 'boolean' ? w.settings.availableInMCP : undefined,
        checksum: w.checksum,
        updatedAt: w.updatedAt ?? new Date().toISOString(),
        createdAt: w.createdAt,
        tags: normalizeTags(w.tags, tagLookup),
      };
    });
  }

  /** Trigger nodes per workflow: the published ones when they differ from the draft. */
  async listTriggers(workflows: WorkflowSummary[]): Promise<WorkflowTriggers[]> {
    const targets = workflows.filter((w) => !w.isArchived);
    if (targets.length === 0) return [];
    const rows = await this.listPages(['id', 'versionId', 'activeVersionId', 'nodes']);
    if (rows.length > 0 && !rows.some((r) => Array.isArray(r.nodes))) {
      throw new Error('This n8n does not return nodes in the workflow list');
    }
    const rowOf = new Map(rows.map((r) => [String(r.id), r]));
    const used = new Map<string, TriggerNode[]>();
    const stale: { slot: WorkflowTriggers; key: string }[] = [];
    const result = targets.map((w) => {
      const row = rowOf.get(w.id);
      // The nodes are from this row, so its versions say whether they run. The earlier list can be from before an edit.
      const { versionId, activeVersionId } = row?.activeVersionId === undefined ? w : row;
      const slot: WorkflowTriggers = {
        workflowId: w.id,
        published: row?.activeVersionId === undefined ? w.active : row.activeVersionId !== null,
        versionId: row?.versionId ?? w.versionId,
        nodes: Array.isArray(row?.nodes) ? triggersOf(row.nodes) : null,
      };
      if (!activeVersionId || activeVersionId === versionId) return slot;
      slot.versionId = activeVersionId;
      const key = `${w.id} ${activeVersionId}`;
      const known = this.published.get(key);
      if (known) used.set(key, (slot.nodes = known));
      else stale.push({ slot, key });
      return slot;
    });

    const load = async () => {
      for (let next = stale.shift(); next; next = stale.shift()) {
        const { slot, key } = next;
        try {
          const now = await this.getPublished(slot.workflowId);
          slot.nodes = now.nodes;
          slot.published = now.active;
          slot.versionId = now.activeVersionId;
          if (now.nodes && key === `${slot.workflowId} ${now.activeVersionId}`) used.set(key, now.nodes);
        } catch (err) {
          if (isTimeout(err)) throw err; // n8n hangs: waiting as long for each of the others helps nobody
          slot.nodes = null;
        }
      }
    };
    await Promise.all(Array.from({ length: 5 }, load));
    this.published = used;
    return result;
  }

  /** What runs right now, and the newest draft. With its checksum, n8n refuses (409) to switch anything newer. */
  async getPublished(workflowId: string): Promise<PublishedState> {
    const one = await this.request<RawWorkflow & { activeVersion?: { nodes?: unknown } | null }>(
      `/workflows/${encodeURIComponent(workflowId)}`
    );
    const nodes = one?.activeVersion?.nodes;
    return {
      active: Boolean(one?.active || one?.activeVersionId),
      activeVersionId: one?.activeVersionId ?? null,
      versionId: one?.versionId,
      checksum: one?.checksum,
      nodes: Array.isArray(nodes) ? triggersOf(nodes) : null,
    };
  }

  async activateVersion(workflowId: string, versionId: string, checksum?: string): Promise<void> {
    await this.request(`/workflows/${encodeURIComponent(workflowId)}/activate`, {
      method: 'POST',
      body: JSON.stringify({ versionId, ...(checksum ? { expectedChecksum: checksum } : {}) }),
    });
  }

  /** As n8n names it. The browser may not know this name. */
  async getInstanceTimezone(): Promise<string> {
    const s = await this.request<{ timezone?: unknown }>('/settings');
    if (typeof s?.timezone !== 'string' || !s.timezone) throw new Error('n8n did not say which time zone it uses.');
    return s.timezone;
  }

  async getMcpEnabled(): Promise<boolean> {
    if (this.mcpEnabledCache !== null) return this.mcpEnabledCache;
    try {
      // Not in /settings. The same in n8n 2.0.0, 2.44.7 and 3.5.6
      const s = await this.request<{ mcp?: { mcpAccessEnabled?: unknown } }>('/module-settings');
      return (this.mcpEnabledCache = Boolean(s?.mcp?.mcpAccessEnabled));
    } catch {
      return false;
    }
  }

  async setWorkflowMcpAccess(
    workflowId: string,
    availableInMCP: boolean,
    checksum?: string,
  ): Promise<void> {
    const current = await this.request<RawWorkflow>(`/workflows/${encodeURIComponent(workflowId)}`);
    const settings = { ...(current.settings ?? {}), availableInMCP };
    const expectedChecksum = checksum ?? current.checksum;
    await this.request(`/workflows/${encodeURIComponent(workflowId)}?forceSave=true`, {
      method: 'PATCH',
      body: JSON.stringify({
        settings,
        ...(expectedChecksum ? { expectedChecksum } : {}),
      }),
    });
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

  /** Both requests exist since n8n 2.0.0, so a 404 is a refusal. PATCH { active } answers 200 there and changes nothing. */
  async togglePublish(workflow: WorkflowSummary, nextActive: boolean): Promise<void> {
    await this.request(`/workflows/${encodeURIComponent(workflow.id)}/${nextActive ? 'activate' : 'deactivate'}`, {
      method: 'POST',
      body: JSON.stringify({
        ...(nextActive && workflow.versionId ? { versionId: workflow.versionId } : {}),
        ...(workflow.checksum ? { expectedChecksum: workflow.checksum } : {}),
      }),
    });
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
    const DEPENDENCY_BATCH_SIZE = 100;
    const DEPENDENCY_CONCURRENCY = 4;
    const chunks: string[][] = [];
    for (let i = 0; i < workflowIds.length; i += DEPENDENCY_BATCH_SIZE) {
      chunks.push(workflowIds.slice(i, i + DEPENDENCY_BATCH_SIZE));
    }

    const merged: WorkflowDependenciesMap = {};
    let nextIndex = 0;
    const workerCount = Math.min(DEPENDENCY_CONCURRENCY, chunks.length);

    const runWorker = async () => {
      while (nextIndex < chunks.length) {
        const chunk = chunks[nextIndex];
        nextIndex += 1;
        try {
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
        } catch (err) {
          const status = (err as { status?: number }).status;
          // Older n8n 2.x instances without the dependency index return 404
          if (status !== 404) {
            throw err;
          }
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    return merged;
  }

  private async loadCredentialTypes(): Promise<Map<string, RawCredentialTypeDef>> {
    if (this.credentialTypesCache) return this.credentialTypesCache;
    try {
      const raw = await requestJson<unknown>(
        '/types/credentials.json',
        {},
        'Failed to load credential types',
        TYPES_LIMIT,
      );
      const map = indexTypeDefs<RawCredentialTypeDef>(raw);
      if (map.size > 0 || Array.isArray(raw) || (raw && typeof raw === 'object')) {
        this.credentialTypesCache = map;
      }
      return map;
    } catch {
      return new Map();
    }
  }

  private async loadNodeTypes(): Promise<Map<string, RawNodeTypeDef>> {
    if (this.nodeTypesCache) return this.nodeTypesCache;
    try {
      const raw = await requestJson<unknown>(
        '/types/nodes.json',
        {},
        'Failed to load node types',
        TYPES_LIMIT,
      );
      const map = indexTypeDefs<RawNodeTypeDef>(raw);
      if (map.size > 0 || Array.isArray(raw) || (raw && typeof raw === 'object')) {
        this.nodeTypesCache = map;
      }
      return map;
    } catch {
      return new Map();
    }
  }

  async getCredentialAssets(): Promise<Record<string, CredentialAssetInfo>> {
    let credentials: RawCredential[];
    try {
      const data = await this.request<RawCredential[]>('/credentials');
      if (!Array.isArray(data)) return {};
      credentials = data;
    } catch {
      return {};
    }

    const [credTypes, nodeTypes] = await Promise.all([
      this.loadCredentialTypes(),
      this.loadNodeTypes(),
    ]);

    const nodeByCredType = new Map<string, RawNodeTypeDef>();
    for (const node of nodeTypes.values()) {
      if (!Array.isArray(node.credentials)) continue;
      for (const ref of node.credentials) {
        if (typeof ref?.name === 'string' && ref.name && !nodeByCredType.has(ref.name)) {
          nodeByCredType.set(ref.name, node);
        }
      }
    }

    const assets: Record<string, CredentialAssetInfo> = {};
    for (const cred of credentials) {
      if (!cred || typeof cred !== 'object' || !cred.id) continue;
      const id = String(cred.id);
      const credType = typeof cred.type === 'string' ? cred.type : '';
      const name = typeof cred.name === 'string' && cred.name ? cred.name : id;
      const credDef = credType ? credTypes.get(credType) : undefined;

      let resolvedNode: RawNodeTypeDef | undefined;
      if (typeof credDef?.icon === 'string' && credDef.icon.startsWith('node:')) {
        const nodeKey = credDef.icon.slice('node:'.length).trim();
        resolvedNode =
          nodeTypes.get(nodeKey) ??
          nodeTypes.get(`n8n-nodes-base.${nodeKey}`);
      }
      if (!resolvedNode && credType) {
        resolvedNode = nodeByCredType.get(credType);
      }

      const credIcon = normalizeIconUrl(credDef?.iconUrl);
      const nodeIcon = normalizeIconUrl(resolvedNode?.iconUrl);
      const iconUrl = credIcon.iconUrl ?? nodeIcon.iconUrl;
      const iconUrlLight = credIcon.iconUrlLight ?? nodeIcon.iconUrlLight;
      const displayType =
        typeof credDef?.displayName === 'string' && credDef.displayName
          ? credDef.displayName
          : undefined;

      const category = classifyCredentialAsset({
        credType,
        displayType,
        iconUrl,
        resolvedNode,
      });

      const info: CredentialAssetInfo = {
        id,
        name,
        type: credType,
        category,
        ...(displayType ? { displayType } : {}),
        ...(iconUrl ? { iconUrl } : {}),
        ...(iconUrlLight ? { iconUrlLight } : {}),
      };
      assets[id] = info;
    }

    return assets;
  }
}
