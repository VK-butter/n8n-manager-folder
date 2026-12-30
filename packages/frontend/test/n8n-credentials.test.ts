// @vitest-environment happy-dom
import { h, render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { N8nRestClient } from '../src/host/n8n-client.js';
import type { CredentialAssetInfo, RelationGraphResult } from '../src/domain/relation-graph.js';
import {
  CommandHubController,
  type FolderServicePort,
  type N8nHostPort,
} from '../src/domain/command-hub-controller.js';
import { DEFAULT_PREFS } from '../src/host/prefs.js';
import { EmbeddedFolderView } from '../src/ui/EmbeddedFolderView.js';
import { IsometricRelationMap } from '../src/ui/IsometricRelationMap.js';

describe('N8nRestClient.getCredentialAssets (#23)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('joins /rest/credentials with root-relative /types/credentials.json and /types/nodes.json (array shape), resolves node:* icons, normalizes iconUrl, and classifies deterministically', async () => {
    const requested: Array<{ url: string; credentials?: RequestCredentials }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requested.push({ url, credentials: init?.credentials });

        if (url === '/rest/credentials') {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'cred-pg-1', name: 'Orders Postgres', type: 'postgres' },
                { id: 'cred-slack-1', name: 'Ops Slack', type: 'slackApi' },
                { id: 'cred-sheets-1', name: 'Reporting Sheets', type: 'googleSheetsOAuth2Api' },
                { id: 'cred-hdr-1', name: 'Internal Header', type: 'httpHeaderAuth' },
                { id: 'cred-unsafe-1', name: 'Evil Script Icon', type: 'customServiceApi' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url === '/types/credentials.json') {
          return new Response(
            JSON.stringify([
              {
                name: 'postgres',
                displayName: 'Postgres',
                icon: 'node:n8n-nodes-base.postgres',
              },
              {
                name: 'slackApi',
                displayName: 'Slack API',
                iconUrl: {
                  light: 'icons/n8n-nodes-base/dist/nodes/Slack/slack.svg',
                  dark: '/icons/n8n-nodes-base/dist/nodes/Slack/slack.dark.svg',
                },
              },
              {
                name: 'googleSheetsOAuth2Api',
                displayName: 'Google Sheets OAuth2 API',
                icon: 'node:n8n-nodes-base.googleSheets',
              },
              {
                name: 'httpHeaderAuth',
                displayName: 'Header Auth',
                iconUrl: '/icons/n8n-nodes-base/generic/header.svg',
              },
              {
                name: 'customServiceApi',
                displayName: 'Custom Service',
                iconUrl: 'javascript:alert(1)',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url === '/types/nodes.json') {
          return new Response(
            JSON.stringify([
              {
                name: 'n8n-nodes-base.postgres',
                displayName: 'Postgres',
                iconUrl: 'icons/n8n-nodes-base/dist/nodes/Postgres/postgres.svg',
                codex: {
                  categories: ['Data & Storage'],
                  subcategories: { 'Data & Storage': ['Databases'] },
                },
              },
              {
                name: 'n8n-nodes-base.slack',
                displayName: 'Slack',
                credentials: [{ name: 'slackApi' }],
                codex: {
                  categories: ['Communication'],
                },
              },
              {
                name: 'n8n-nodes-base.googleSheets',
                displayName: 'Google Sheets',
                iconUrl: 'icons/n8n-nodes-base/dist/nodes/Google/Sheet/googleSheets.svg',
                codex: {
                  categories: ['Data & Storage'],
                  subcategories: { 'Data & Storage': ['Spreadsheets'] },
                },
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response('{}', { status: 404 });
      }),
    );

    const client = new N8nRestClient('rest');
    const assets = await client.getCredentialAssets();

    // Must use root-relative /types/*.json, NOT /rest/types/*.json
    expect(requested.map((r) => r.url)).toEqual([
      '/rest/credentials',
      '/types/credentials.json',
      '/types/nodes.json',
    ]);
    expect(requested.every((r) => r.credentials === 'same-origin')).toBe(true);

    expect(assets['cred-pg-1']).toEqual({
      id: 'cred-pg-1',
      name: 'Orders Postgres',
      type: 'postgres',
      category: 'database',
      displayType: 'Postgres',
      iconUrl: '/icons/n8n-nodes-base/dist/nodes/Postgres/postgres.svg',
    });

    expect(assets['cred-slack-1']).toEqual({
      id: 'cred-slack-1',
      name: 'Ops Slack',
      type: 'slackApi',
      category: 'external-system',
      displayType: 'Slack API',
      iconUrl: '/icons/n8n-nodes-base/dist/nodes/Slack/slack.dark.svg',
      iconUrlLight: '/icons/n8n-nodes-base/dist/nodes/Slack/slack.svg',
    });

    // Spreadsheets are excluded from 'database' and classified as 'external-system'
    expect(assets['cred-sheets-1']).toMatchObject({
      id: 'cred-sheets-1',
      category: 'external-system',
      displayType: 'Google Sheets OAuth2 API',
      iconUrl: '/icons/n8n-nodes-base/dist/nodes/Google/Sheet/googleSheets.svg',
    });

    // Generic auth primitive stays 'credential' even if it has an iconUrl
    expect(assets['cred-hdr-1']).toMatchObject({
      id: 'cred-hdr-1',
      category: 'credential',
      displayType: 'Header Auth',
    });

    // Unsafe scheme is rejected
    expect(assets['cred-unsafe-1']?.iconUrl).toBeUndefined();
    expect(assets['cred-unsafe-1']?.category).toBe('credential');
  });

  it('supports dictionary Record<string, ...> responses for /types/*.json and caches type metadata per client instance', async () => {
    let credTypeFetches = 0;
    let nodeTypeFetches = 0;
    let credListFetches = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/rest/credentials') {
          credListFetches += 1;
          return new Response(
            JSON.stringify({
              data: [
                { id: 'c-qdrant', name: 'Vectors', type: 'qdrantApi' },
                { id: 'c-gh', name: 'GitHub Bot', type: 'githubApi' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/types/credentials.json') {
          credTypeFetches += 1;
          return new Response(
            JSON.stringify({
              qdrantApi: {
                displayName: 'Qdrant API',
                iconUrl: { light: 'icons/qdrant-light.svg' },
              },
              githubApi: {
                displayName: 'GitHub API',
                icon: 'node:n8n-nodes-base.github',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/types/nodes.json') {
          nodeTypeFetches += 1;
          return new Response(
            JSON.stringify({
              'n8n-nodes-base.github': {
                displayName: 'GitHub',
                iconUrl: { dark: 'icons/github-dark.svg', light: 'icons/github-light.svg' },
                codex: { categories: ['Development'] },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const client = new N8nRestClient();
    const first = await client.getCredentialAssets();
    const second = await client.getCredentialAssets();

    expect(credListFetches).toBe(2);
    expect(credTypeFetches).toBe(1);
    expect(nodeTypeFetches).toBe(1);

    expect(first['c-qdrant']).toEqual({
      id: 'c-qdrant',
      name: 'Vectors',
      type: 'qdrantApi',
      category: 'database',
      displayType: 'Qdrant API',
      iconUrl: '/icons/qdrant-light.svg',
      iconUrlLight: '/icons/qdrant-light.svg',
    });
    expect(first['c-gh']).toEqual({
      id: 'c-gh',
      name: 'GitHub Bot',
      type: 'githubApi',
      category: 'external-system',
      displayType: 'GitHub API',
      iconUrl: '/icons/github-dark.svg',
      iconUrlLight: '/icons/github-light.svg',
    });
    expect(second).toEqual(first);
  });

  it('degrades gracefully on 403/404/malformed JSON without poisoning cache or throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/rest/credentials') {
          return new Response(JSON.stringify({ message: 'Forbidden' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('not-json', { status: 404 });
      }),
    );

    const client = new N8nRestClient();
    await expect(client.getCredentialAssets()).resolves.toEqual({});

    // Now /rest/credentials succeeds while /types/*.json return 404 / malformed JSON
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/rest/credentials') {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'c1', name: 'Main Redis', type: 'redis' },
                { id: 'c2', name: 'Custom Secret', type: 'customInternalAuth' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/types/credentials.json') {
          return new Response('{bad json', { status: 200 });
        }
        return new Response('Forbidden', { status: 403 });
      }),
    );

    const degraded = await client.getCredentialAssets();
    expect(degraded['c1']).toMatchObject({
      id: 'c1',
      name: 'Main Redis',
      type: 'redis',
      category: 'database',
    });
    expect(degraded['c2']).toMatchObject({
      id: 'c2',
      name: 'Custom Secret',
      type: 'customInternalAuth',
      category: 'credential',
    });
  });
});

describe('IsometricRelationMap native icon rendering & error fallback (#23)', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    render(null, host);
    host.remove();
  });

  it('renders Systems & Creds toggle label, SVG <image> for database/external-system nodes, fallback shapes on error, and inspector metadata', () => {
    const graph: RelationGraphResult = {
      nodes: [
        {
          id: 'w1',
          resourceId: 'w1',
          name: 'etl__orders',
          kind: 'workflow',
          active: true,
          inScope: true,
          inDegree: 0,
          outDegree: 2,
          layer: 0,
          row: 0,
        },
        {
          id: 'cred:c-db',
          resourceId: 'c-db',
          name: 'Orders DB',
          kind: 'database',
          category: 'database',
          credentialType: 'postgres',
          displayType: 'Postgres',
          iconUrl: '/icons/postgres.svg',
          source: 'dependency-index',
          inScope: false,
          inDegree: 1,
          outDegree: 0,
          layer: 1,
          row: 0,
        },
        {
          id: 'cred:c-sys',
          resourceId: 'c-sys',
          name: 'Ops Slack',
          kind: 'external-system',
          category: 'external-system',
          credentialType: 'slackApi',
          displayType: 'Slack API',
          iconUrl: '/icons/slack.svg',
          source: 'dependency-index',
          inScope: false,
          inDegree: 1,
          outDegree: 0,
          layer: 1,
          row: 1,
        },
      ],
      edges: [
        { id: 'e1', source: 'w1', target: 'cred:c-db', kind: 'credentialId' },
        { id: 'e2', source: 'w1', target: 'cred:c-sys', kind: 'credentialId' },
      ],
      workflowRelationCounts: {
        w1: { callers: 0, callees: 0, dataTables: 0, credentials: 2, total: 2 },
      },
      workflowResourceBreakdown: {
        w1: { databases: 1, systems: 1, credentials: 0 },
      },
      hasWorkflowRelations: false,
    };

    const onSelectNode = vi.fn();
    render(
      h(IsometricRelationMap, {
        graph,
        selectedNodeId: 'cred:c-db',
        onSelectNode,
        onOpenWorkflow: vi.fn(),
        showDataTables: false,
        showCredentials: true,
        onToggleDataTables: vi.fn(),
        onToggleCredentials: vi.fn(),
        dataTableCount: 0,
        credentialCount: 2,
        mode: 'map',
      }),
      host,
    );

    const credToggle = host.querySelector('[data-testid="fm-toggle-credentials"]');
    expect(credToggle?.textContent).toContain('Systems & Creds');

    const dbNode = host.querySelector('[data-testid="fm-iso-node-c-db"]')!;
    expect(dbNode).not.toBeNull();
    expect(dbNode.querySelector('.fm-iso-face-db-top')).not.toBeNull();
    const dbImg = dbNode.querySelector('image');
    expect(dbImg?.getAttribute('href')).toBe('/icons/postgres.svg');

    const sysNode = host.querySelector('[data-testid="fm-iso-node-c-sys"]')!;
    expect(sysNode).not.toBeNull();
    expect(sysNode.querySelector('.fm-iso-face-sys-top')).not.toBeNull();
    const sysImg = sysNode.querySelector('image');
    expect(sysImg?.getAttribute('href')).toBe('/icons/slack.svg');

    const inspector = host.querySelector('[data-testid="fm-iso-inspector"]')!;
    expect(inspector.textContent).toContain('Orders DB');
    expect(inspector.textContent).toContain('Database');
    expect(inspector.textContent).toContain('Postgres');

    // Triggering image load error falls back to crisp vector shape
    dbImg!.dispatchEvent(new Event('error'));
    // Re-render happens asynchronously in Preact; let's check after microtask
    return Promise.resolve().then(() => {
      const updatedDbNode = host.querySelector('[data-testid="fm-iso-node-c-db"]')!;
      expect(updatedDbNode.querySelector('image')).toBeNull();
      expect(updatedDbNode.querySelector('[data-testid="fm-iso-fallback-icon"]')).not.toBeNull();
    });
  });

  it('renders sys and cred badges in EmbeddedFolderView Relations column (#23)', async () => {
    const folderService: FolderServicePort = {
      bootstrap: vi.fn(async () => ({
        user: { id: 'u1' },
        folders: [],
        assignments: [],
        pins: [],
        smartGroups: [],
        deletedFolders: [],
      })),
      createFolder: vi.fn(),
      updateFolder: vi.fn(),
      reorderFolders: vi.fn(async () => []),
      deleteFolder: vi.fn(),
      restoreFolder: vi.fn(),
      assignWorkflow: vi.fn(),
      deleteAssignment: vi.fn(),
      bulkAssign: vi.fn(),
      reconcile: vi.fn(),
      createPin: vi.fn(),
      deletePin: vi.fn(),
      createSmartGroup: vi.fn(),
      updateSmartGroup: vi.fn(),
      deleteSmartGroup: vi.fn(),
    };

    const n8nHost: N8nHostPort = {
      listTags: vi.fn(async () => []),
      createTag: vi.fn(),
      listWorkflows: vi.fn(async () => [
        {
          id: 'w1',
          name: 'etl__orders',
          active: true,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ]),
      createWorkflow: vi.fn(),
      renameWorkflow: vi.fn(),
      setWorkflowTags: vi.fn(),
      togglePublish: vi.fn(),
      duplicateWorkflow: vi.fn(),
      archiveWorkflow: vi.fn(),
      unarchiveWorkflow: vi.fn(),
      deleteWorkflow: vi.fn(),
      getWorkflowDependencies: vi.fn(async () => ({
        w1: {
          dependencies: [
            { id: 'c1', name: 'Orders DB', type: 'credentialId' },
            { id: 'c2', name: 'Ops Slack', type: 'credentialId' },
            { id: 'c3', name: 'Bearer Token', type: 'credentialId' },
          ],
        },
      })),
      getCredentialAssets: vi.fn(async () => ({
        c1: { id: 'c1', name: 'Orders DB', type: 'postgres', category: 'database' as const },
        c2: { id: 'c2', name: 'Ops Slack', type: 'slackApi', category: 'external-system' as const },
        c3: { id: 'c3', name: 'Bearer Token', type: 'httpBearerAuth', category: 'credential' as const },
      })),
    };

    let prefs = { ...DEFAULT_PREFS };
    const controller = new CommandHubController({
      folderService,
      n8nHost,
      prefsStorage: {
        load: () => ({ ...prefs }),
        save: (next) => {
          prefs = { ...next };
        },
      },
    });
    controller.openHub();
    await controller.refreshData();

    render(h(EmbeddedFolderView, { snapshot: controller.getSnapshot(), controller }), host);

    const row = host.querySelector('[data-testid="fm-wf-row-etl__orders"]')!;
    const sysBadge = row.querySelector('.fm-rel-badge.is-sys');
    const credBadge = row.querySelector('.fm-rel-badge.is-cred');
    expect(sysBadge?.textContent).toBe('2 sys');
    expect(credBadge?.textContent).toBe('1 cred');
  });
});
