// @vitest-environment happy-dom
import { h, render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  BootstrapResponse,
  CreateFolderInput,
  CreatePinInput,
  CreateSmartGroupInput,
  ManagedFolder,
  PinnedItem,
  SmartGroup,
  UpdateFolderInput,
  UpdateSmartGroupInput,
  WorkflowAssignment,
} from '@n8n-fm/shared';
import {
  CommandHubController,
  type FolderServicePort,
  type N8nHostPort,
} from '../src/domain/command-hub-controller.js';
import type { WorkflowSummary } from '../src/domain/workflows.js';
import { N8nRestClient } from '../src/host/n8n-client.js';
import { loadPrefs, type ViewPreferences } from '../src/host/prefs.js';
import { PortalRoot } from '../src/ui/PortalRoot.js';

describe('N8nRestClient workflow actions & MCP settings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('maps settings.availableInMCP in listWorkflows', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          count: 3,
          data: [
            { id: 'w1', name: 'etl__orders', settings: { availableInMCP: true } },
            { id: 'w2', name: 'ops__notifier', settings: { availableInMCP: false } },
            { id: 'w3', name: 'core__sync', settings: { timezone: 'UTC' } },
          ],
        }),
      }) as Response),
    );

    const list = await new N8nRestClient().listWorkflows();
    expect(list.map((w) => w.availableInMCP)).toEqual([true, false, undefined]);
  });

  it('reads the MCP setting where n8n 2.0.0 to 3.5.6 keep it, and caches only on success', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ message: 'Service Unavailable' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: { mcp: { mcpAccessEnabled: true } } }),
      } as Response);

    vi.stubGlobal('fetch', fetchMock);

    const client = new N8nRestClient();
    // Transient network error -> returns false without caching
    expect(await client.getMcpEnabled()).toBe(false);
    // Transient 503 -> retries and returns false without caching
    expect(await client.getMcpEnabled()).toBe(false);
    // Success -> returns true and caches
    expect(await client.getMcpEnabled()).toBe(true);
    // Subsequent call uses cache without calling fetch
    expect(await client.getMcpEnabled()).toBe(true);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(Array(3).fill('/rest/module-settings'));
  });

  it('caches that MCP is off, also when n8n has no MCP module', async () => {
    for (const data of [{ mcp: { mcpAccessEnabled: false } }, {}]) {
      const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data }) }) as Response);
      vi.stubGlobal('fetch', fetchMock);
      const client = new N8nRestClient();
      expect(await client.getMcpEnabled()).toBe(false);
      expect(await client.getMcpEnabled()).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it.each([true, false])('reports a refused switch (on: %s) and does not hide it behind a request that n8n ignores', async (on) => {
    // As n8n 2.0.0, 2.44.7 and 3.5.6 answer: PATCH { active } is a 200 that changes nothing
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method} ${url}`);
        return (init?.method === 'PATCH'
          ? { ok: true, status: 200, json: async () => ({ data: { id: 'w1', active: !on } }) }
          : { ok: false, status: 404, json: async () => ({ message: 'Version not found' }) }) as Response;
      }),
    );
    const wf = { id: 'w1', name: 'w1', active: !on, isArchived: false, versionId: 'v1', updatedAt: '', tags: [] };
    await expect(new N8nRestClient().togglePublish(wf, on)).rejects.toThrow('Version not found');
    expect(calls).toEqual([`POST /rest/workflows/w1/${on ? 'activate' : 'deactivate'}`]);
  });

  it('setWorkflowMcpAccess preserves existing settings and includes expectedChecksum when provided', async () => {
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
        calls.push({ url, method, body });
        if (method === 'GET') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                id: 'w1',
                name: 'etl__orders',
                settings: { timezone: 'UTC', executionOrder: 'v1' },
              },
            }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { id: 'w1' } }),
        } as Response;
      }),
    );

    const client = new N8nRestClient();
    await client.setWorkflowMcpAccess('w1', true, 'chk-123');

    expect(calls).toEqual([
      { url: '/rest/workflows/w1', method: 'GET', body: undefined },
      {
        url: '/rest/workflows/w1?forceSave=true',
        method: 'PATCH',
        body: {
          settings: { timezone: 'UTC', executionOrder: 'v1', availableInMCP: true },
          expectedChecksum: 'chk-123',
        },
      },
    ]);

    calls.length = 0;
    await client.setWorkflowMcpAccess('w1', false);
    expect(calls[1]).toEqual({
      url: '/rest/workflows/w1?forceSave=true',
      method: 'PATCH',
      body: {
        settings: { timezone: 'UTC', executionOrder: 'v1', availableInMCP: false },
      },
    });
  });
});

function createPortalTestRig(opts?: {
  workflows?: WorkflowSummary[];
  mcpEnabled?: boolean;
  initialPrefs?: Partial<ViewPreferences>;
}) {
  let workflows: WorkflowSummary[] = [...(opts?.workflows ?? [])];
  const folders: ManagedFolder[] = [];
  let assignments: WorkflowAssignment[] = [];
  let pins: PinnedItem[] = [];
  let smartGroups: SmartGroup[] = [];
  let prefs: ViewPreferences = { ...loadPrefs(), ...opts?.initialPrefs };

  const folderService: FolderServicePort = {
    bootstrap: vi.fn(async (): Promise<BootstrapResponse> => ({
      user: { id: 'u1' },
      folders: [...folders],
      assignments: [...assignments],
      pins: [...pins],
      smartGroups: [...smartGroups],
      deletedFolders: [],
    })),
    createFolder: vi.fn(async (_input: CreateFolderInput) => {
      throw new Error('unused');
    }),
    updateFolder: vi.fn(async (_id: string, _input: UpdateFolderInput) => {
      throw new Error('unused');
    }),
    reorderFolders: vi.fn(async () => []),
    restoreFolder: vi.fn(),
    deleteFolder: vi.fn(async (id: string) => ({
      deletedId: id,
      promotedFolderCount: 0,
      promotedAssignmentCount: 0,
    })),
    assignWorkflow: vi.fn(async () => ({ assignment: null })),
    deleteAssignment: vi.fn(async (workflowId: string) => {
      assignments = assignments.filter((a) => a.workflowId !== workflowId);
      return { removedWorkflowIds: [workflowId] };
    }),
    bulkAssign: vi.fn(async () => ({ assignments: [] })),
    reconcile: vi.fn(async () => ({ checkedCount: 0, removedWorkflowIds: [] })),
    createPin: vi.fn(async (input: CreatePinInput) => {
      const p: PinnedItem = {
        id: `pin-${pins.length + 1}`,
        userId: 'u1',
        targetType: input.targetType,
        targetId: input.targetId,
        sortOrder: pins.length,
        createdAt: '',
      };
      pins.push(p);
      return p;
    }),
    deletePin: vi.fn(async (id: string) => {
      pins = pins.filter((p) => p.id !== id);
      return { deletedId: id };
    }),
    createSmartGroup: vi.fn(async (_input: CreateSmartGroupInput) => {
      throw new Error('unused');
    }),
    updateSmartGroup: vi.fn(async (_id: string, _input: UpdateSmartGroupInput) => {
      throw new Error('unused');
    }),
    deleteSmartGroup: vi.fn(async (id: string) => ({ deletedId: id })),
  };

  const n8nHost: N8nHostPort = {
    listTags: vi.fn(async () => []),
    createTag: vi.fn(async (name: string) => ({ id: name, name })),
    listWorkflows: vi.fn(async () => [...workflows]),
    createWorkflow: vi.fn(async () => {
      throw new Error('unused');
    }),
    renameWorkflow: vi.fn(async () => {}),
    setWorkflowTags: vi.fn(async () => {}),
    togglePublish: vi.fn(async (wf, nextActive) => {
      workflows = workflows.map((w) => (w.id === wf.id ? { ...w, active: nextActive } : w));
    }),
    duplicateWorkflow: vi.fn(async (id) => {
      const src = workflows.find((w) => w.id === id)!;
      const copy = { ...src, id: `${src.id}-copy`, name: `${src.name} Copy`, active: false };
      workflows.push(copy);
      return copy;
    }),
    archiveWorkflow: vi.fn(async () => {}),
    unarchiveWorkflow: vi.fn(async () => {}),
    deleteWorkflow: vi.fn(async (wf) => {
      workflows = workflows.filter((w) => w.id !== wf.id);
    }),
    getWorkflowDependencies: vi.fn(async () => ({})),
    getMcpEnabled: vi.fn(async () => opts?.mcpEnabled ?? false),
    setWorkflowMcpAccess: vi.fn(async (id, availableInMCP) => {
      workflows = workflows.map((w) => (w.id === id ? { ...w, availableInMCP } : w));
    }),
  };

  const navigateTo = vi.fn();
  const openInNewTab = vi.fn();

  const controller = new CommandHubController({
    folderService,
    n8nHost,
    prefsStorage: {
      load: () => ({ ...prefs }),
      save: (next) => {
        prefs = { ...next };
      },
    },
    navigateTo,
    openInNewTab,
  });

  const host = document.createElement('div');
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  const renderCurrent = () => {
    render(h(PortalRoot, { snapshot: controller.getSnapshot(), controller }), shadow);
  };
  const unsub = controller.subscribe(renderCurrent);

  const cleanup = () => {
    unsub();
    render(null, shadow);
    host.remove();
  };

  return { controller, n8nHost, folderService, navigateTo, openInNewTab, shadow, renderCurrent, cleanup };
}

describe('WorkflowActionMenu & streamlined inline actions in Shadow DOM', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders only 4 inline action buttons per row and renders overflow menu outside .fm-hub-modal', async () => {
    const rig = createPortalTestRig({
      mcpEnabled: true,
      initialPrefs: { showArchived: true },
      workflows: [
        {
          id: 'w1',
          name: 'etl__orders',
          active: true,
          isArchived: false,
          availableInMCP: true,
          updatedAt: '2026-12-17T02:00:00Z',
          tags: [],
        },
        {
          id: 'w2',
          name: 'etl__archived',
          active: false,
          isArchived: true,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
    });
    cleanups.push(rig.cleanup);

    rig.controller.openHub();
    await rig.controller.refreshData();
    rig.renderCurrent();

    const activeRow = rig.shadow.querySelector('[data-testid="fm-wf-row-etl__orders"]')!;
    const inlineButtons = activeRow.querySelectorAll('.fm-wf-actions button');
    expect(inlineButtons).toHaveLength(4);
    expect(activeRow.querySelector('[data-testid="fm-pin-wf-btn-etl__orders"]')).not.toBeNull();
    expect(activeRow.querySelector('[data-testid="fm-rename-wf-btn-etl__orders"]')).not.toBeNull();
    expect(activeRow.querySelector('[data-testid="fm-archive-wf-btn-etl__orders"]')).not.toBeNull();
    const menuBtn = activeRow.querySelector<HTMLButtonElement>('[data-testid="fm-wf-menu-btn-etl__orders"]')!;
    expect(menuBtn).not.toBeNull();

    // Open menu for active workflow
    menuBtn.click();
    await Promise.resolve();

    const hubModal = rig.shadow.querySelector('[data-testid="fm-hub-modal"]')!;
    const menu = rig.shadow.querySelector('[data-testid="fm-wf-action-menu"]')!;
    expect(menu).not.toBeNull();
    // Rendered outside .fm-hub-modal inside Shadow Root
    expect(hubModal.contains(menu)).toBe(false);

    expect(menu.querySelector('[data-testid="fm-wf-menu-open"]')).not.toBeNull();
    expect(menu.querySelector('[data-testid="fm-wf-menu-open-tab"]')).not.toBeNull();
    expect(menu.querySelector('[data-testid="fm-wf-menu-publish"]')?.textContent).toContain('Unpublish');
    expect(menu.querySelector('[data-testid="fm-wf-menu-duplicate"]')).not.toBeNull();
    expect(menu.querySelector('[data-testid="fm-wf-menu-tags"]')).not.toBeNull();
    expect(menu.querySelector('[data-testid="fm-wf-menu-focus-map"]')).not.toBeNull();
    expect(menu.querySelector('[data-testid="fm-wf-menu-mcp"]')?.textContent).toContain('Disable MCP Access');
    expect(menu.querySelector('[data-testid="fm-wf-menu-delete"]')).toBeNull();
    expect(menu.textContent).not.toContain('Share');

    // Open menu for archived workflow -> Publish/Duplicate hidden, Delete shown
    const archivedMenuBtn = rig.shadow.querySelector<HTMLButtonElement>(
      '[data-testid="fm-wf-menu-btn-etl__archived"]',
    )!;
    archivedMenuBtn.click();
    await Promise.resolve();

    const archivedMenu = rig.shadow.querySelector('[data-testid="fm-wf-action-menu"]')!;
    expect(archivedMenu.querySelector('[data-testid="fm-wf-menu-publish"]')).toBeNull();
    expect(archivedMenu.querySelector('[data-testid="fm-wf-menu-duplicate"]')).toBeNull();
    expect(archivedMenu.querySelector('[data-testid="fm-wf-menu-delete"]')).not.toBeNull();
  });

  it('supports keyboard navigation, upward viewport flip, outside-click via composedPath(), scroll dismissal, and delete confirmation modal', async () => {
    const rig = createPortalTestRig({
      mcpEnabled: false,
      initialPrefs: { showArchived: true },
      workflows: [
        {
          id: 'w1',
          name: 'etl__archived',
          active: false,
          isArchived: true,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
    });
    cleanups.push(rig.cleanup);

    rig.controller.openHub();
    await rig.controller.refreshData();
    rig.renderCurrent();

    const menuBtn = rig.shadow.querySelector<HTMLButtonElement>('[data-testid="fm-wf-menu-btn-etl__archived"]')!;
    // Simulate trigger near bottom edge of viewport
    vi.spyOn(menuBtn, 'getBoundingClientRect').mockReturnValue({
      top: window.innerHeight - 36,
      bottom: window.innerHeight - 12,
      left: 700,
      right: 724,
      width: 24,
      height: 24,
      x: 700,
      y: window.innerHeight - 36,
      toJSON: () => ({}),
    });

    menuBtn.click();
    await Promise.resolve();

    const menu = rig.shadow.querySelector<HTMLElement>('[data-testid="fm-wf-action-menu"]')!;
    expect(menu).not.toBeNull();
    // Flips upward above trigger top
    expect(parseFloat(menu.style.top)).toBeLessThan(window.innerHeight - 36);

    // Keyboard navigation: ArrowDown / End / Home / ArrowUp
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(items.length).toBeGreaterThanOrEqual(4);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(rig.shadow.activeElement).toBe(items[1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(rig.shadow.activeElement).toBe(items[items.length - 1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(rig.shadow.activeElement).toBe(items[0]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(rig.shadow.activeElement).toBe(items[items.length - 1]);

    // Escape is decided by the plugin (folder-window-keys.test.ts). Scroll on .fm-table-card closes menu
    expect(rig.shadow.querySelector('[data-testid="fm-wf-action-menu"]')).not.toBeNull();
    const tableCard = rig.shadow.querySelector('.fm-table-card')!;
    tableCard.dispatchEvent(new Event('scroll'));
    await Promise.resolve();
    expect(rig.shadow.querySelector('[data-testid="fm-wf-action-menu"]')).toBeNull();

    // Outside click on document closes menu
    menuBtn.click();
    await Promise.resolve();
    expect(rig.shadow.querySelector('[data-testid="fm-wf-action-menu"]')).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
    await Promise.resolve();
    expect(rig.shadow.querySelector('[data-testid="fm-wf-action-menu"]')).toBeNull();

    // Delete menu item opens confirmation modal, error keeps it open with ErrorBanner, retry closes it
    menuBtn.click();
    await Promise.resolve();
    rig.shadow.querySelector<HTMLButtonElement>('[data-testid="fm-wf-menu-delete"]')!.click();
    await Promise.resolve();

    const delModal = rig.shadow.querySelector('[data-testid="fm-delete-workflow-modal"]')!;
    expect(delModal).not.toBeNull();
    expect(rig.shadow.querySelector('[data-testid="fm-wf-action-menu"]')).toBeNull();

    vi.mocked(rig.n8nHost.deleteWorkflow).mockRejectedValueOnce(new Error('Cannot delete workflow'));
    delModal.querySelector<HTMLButtonElement>('[data-testid="fm-confirm-delete-workflow"]')!.click();
    await new Promise((r) => setTimeout(r, 10));

    const stillOpen = rig.shadow.querySelector('[data-testid="fm-delete-workflow-modal"]')!;
    expect(stillOpen).not.toBeNull();
    expect(stillOpen.querySelector('[data-testid="fm-error-banner"]')?.textContent).toContain(
      'Cannot delete workflow',
    );

    stillOpen.querySelector<HTMLButtonElement>('[data-testid="fm-confirm-delete-workflow"]')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(rig.shadow.querySelector('[data-testid="fm-delete-workflow-modal"]')).toBeNull();
  });
});
