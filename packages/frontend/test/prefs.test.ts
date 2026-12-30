// @vitest-environment happy-dom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CommandHubController,
  type FolderServicePort,
  type N8nHostPort,
} from '../src/domain/command-hub-controller.js';
import {
  COLUMN_WIDTH_BOUNDS,
  DEFAULT_COLUMN_WIDTHS,
  DEFAULT_PREFS,
  SIDEBAR_WIDTH_BOUNDS,
  clampColumnWidth,
  clampSidebarWidth,
  loadPrefs,
  savePrefs,
  type ResizableColumnKey,
} from '../src/host/prefs.js';
import { EmbeddedFolderView } from '../src/ui/EmbeddedFolderView.js';
import { PortalRoot } from '../src/ui/PortalRoot.js';

const PREFS_KEY = 'n8n-fm:prefs:v1';

describe('ViewPreferences storage (#21)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (k: string) => store.get(k) ?? null,
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      removeItem: (k: string) => {
        store.delete(k);
      },
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
    };
    Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true });
  });

  it('returns default sidebarWidth and empty columnWidths when storage is empty or corrupt', () => {
    expect(DEFAULT_PREFS.sidebarWidth).toBe(262);
    expect(DEFAULT_PREFS.columnWidths).toEqual({});
    expect(SIDEBAR_WIDTH_BOUNDS).toEqual({ min: 200, max: 480 });
    expect(DEFAULT_COLUMN_WIDTHS).toEqual({
      workflow: 260,
      relations: 128,
      tags: 160,
      folder: 148,
      status: 96,
      actions: 128,
    });

    expect(loadPrefs()).toEqual(DEFAULT_PREFS);

    window.localStorage.setItem(PREFS_KEY, '{not-valid-json');
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it('clamps sidebarWidth to [200, 480] and rejects non-finite values', () => {
    expect(clampSidebarWidth(120)).toBe(200);
    expect(clampSidebarWidth(640)).toBe(480);
    expect(clampSidebarWidth(312.6)).toBe(313);
    expect(clampSidebarWidth(Number.NaN)).toBe(262);
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(262);
  });

  it('clamps columnWidths to per-column bounds and rejects non-finite values', () => {
    const cases: Array<[ResizableColumnKey, number, number]> = [
      ['workflow', 150, 720],
      ['relations', 80, 320],
      ['tags', 90, 420],
      ['folder', 100, 360],
      ['status', 76, 180],
      ['actions', 108, 240],
    ];

    for (const [col, min, max] of cases) {
      expect(COLUMN_WIDTH_BOUNDS[col]).toEqual({ min, max });
      expect(clampColumnWidth(col, min - 50)).toBe(min);
      expect(clampColumnWidth(col, max + 100)).toBe(max);
      expect(clampColumnWidth(col, min + 10.4)).toBe(min + 10);
      expect(clampColumnWidth(col, Number.NaN)).toBe(DEFAULT_COLUMN_WIDTHS[col]);
      expect(clampColumnWidth(col, Number.NEGATIVE_INFINITY)).toBe(DEFAULT_COLUMN_WIDTHS[col]);
    }
  });

  it('normalizes out-of-range and invalid widths on loadPrefs()', () => {
    window.localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        sidebarWidth: 100,
        columnWidths: {
          workflow: 999,
          relations: 25,
          tags: 'not-a-number',
          folder: null,
          status: 120.7,
          unknownCol: 200,
        },
      }),
    );

    const loaded = loadPrefs();
    expect(loaded.sidebarWidth).toBe(200);
    expect(loaded.columnWidths).toEqual({
      workflow: 720,
      relations: 80,
      status: 121,
    });
    expect('unknownCol' in loaded.columnWidths).toBe(false);

    window.localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        sidebarWidth: 'invalid',
        columnWidths: ['bad'],
      }),
    );
    const fallbackLoaded = loadPrefs();
    expect(fallbackLoaded.sidebarWidth).toBe(262);
    expect(fallbackLoaded.columnWidths).toEqual({});
  });

  it('roundtrips sidebarWidth, columnWidths, showDataTables, and showCredentials via savePrefs() and loadPrefs()', () => {
    expect(DEFAULT_PREFS.showDataTables).toBe(false);
    expect(DEFAULT_PREFS.showCredentials).toBe(false);
    const next = {
      ...DEFAULT_PREFS,
      sidebarWidth: 340,
      showDataTables: true,
      showCredentials: true,
      columnWidths: {
        workflow: 410,
        tags: 220,
      },
    };
    savePrefs(next);
    expect(loadPrefs()).toEqual(next);
  });
});

function makeUiController() {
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
        name: 'etl__very_long_workflow_name_for_tooltip_check',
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
    getWorkflowDependencies: vi.fn(async () => ({})),
  };
  let prefs = { ...DEFAULT_PREFS, columnWidths: {} };
  const controller = new CommandHubController({
    folderService,
    n8nHost,
    prefsStorage: {
      load: () => ({ ...prefs, columnWidths: { ...prefs.columnWidths } }),
      save: (next) => {
        prefs = { ...next, columnWidths: { ...next.columnWidths } };
      },
    },
  });
  return controller;
}

describe('Command Hub resize handles & shared horizontal scroll (#21)', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    render(null, host);
    host.remove();
  });

  it('renders --fm-sidebar-width and supports pointer drag + double-click reset on fm-sidebar-resizer', async () => {
    const controller = makeUiController();
    controller.openHub();
    await controller.refreshData();

    const renderView = () => {
      act(() => {
        render(h(PortalRoot, { snapshot: controller.getSnapshot(), controller }), host);
      });
    };
    const unsub = controller.subscribe(renderView);
    renderView();

    const modal = host.querySelector('[data-testid="fm-hub-modal"]') as HTMLElement;
    expect(modal).not.toBeNull();
    expect(modal.style.getPropertyValue('--fm-sidebar-width')).toBe('262px');

    const resizer = host.querySelector('[data-testid="fm-sidebar-resizer"]') as HTMLElement;
    expect(resizer).not.toBeNull();

    act(() => {
      resizer.dispatchEvent(
        new window.PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 262, pointerId: 1 }),
      );
      window.dispatchEvent(
        new window.PointerEvent('pointermove', { bubbles: true, clientX: 342, pointerId: 1 }),
      );
      window.dispatchEvent(
        new window.PointerEvent('pointerup', { bubbles: true, clientX: 342, pointerId: 1 }),
      );
    });

    expect(controller.getSnapshot().prefs.sidebarWidth).toBe(342);
    expect(modal.style.getPropertyValue('--fm-sidebar-width')).toBe('342px');

    act(() => {
      resizer.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
    });

    expect(controller.getSnapshot().prefs.sidebarWidth).toBe(262);
    expect(modal.style.getPropertyValue('--fm-sidebar-width')).toBe('262px');
    unsub();
  });

  it('wraps header and rows in .fm-list-scroll, renders 6 column resizers, updates --fm-table-cols, and sets wf title', async () => {
    const controller = makeUiController();
    controller.openHub();
    await controller.refreshData();

    const renderView = () => {
      act(() => {
        render(h(EmbeddedFolderView, { snapshot: controller.getSnapshot(), controller }), host);
      });
    };
    const unsub = controller.subscribe(renderView);
    renderView();

    const listSection = host.querySelector('.fm-list-section') as HTMLElement;
    expect(listSection.style.getPropertyValue('--fm-table-cols')).toBe(
      '20px minmax(260px, 1fr) 128px 160px 148px 96px 128px',
    );

    const listScroll = host.querySelector('.fm-list-scroll') as HTMLElement;
    expect(listScroll).not.toBeNull();
    expect(listScroll.querySelector('.fm-list-header')).not.toBeNull();
    expect(listScroll.querySelector('.fm-table-card')).not.toBeNull();

    const wfLink = host.querySelector('.fm-wf-link') as HTMLElement;
    expect(wfLink.getAttribute('title')).toBe('etl__very_long_workflow_name_for_tooltip_check');

    const cols: ResizableColumnKey[] = [
      'workflow',
      'relations',
      'tags',
      'folder',
      'status',
      'actions',
    ];
    for (const col of cols) {
      expect(host.querySelector(`[data-testid="fm-col-resizer-${col}"]`)).not.toBeNull();
    }

    const tagsResizer = host.querySelector('[data-testid="fm-col-resizer-tags"]') as HTMLElement;
    act(() => {
      tagsResizer.dispatchEvent(
        new window.PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 200, pointerId: 1 }),
      );
      window.dispatchEvent(
        new window.PointerEvent('pointermove', { bubbles: true, clientX: 245, pointerId: 1 }),
      );
      window.dispatchEvent(
        new window.PointerEvent('pointerup', { bubbles: true, clientX: 245, pointerId: 1 }),
      );
    });

    expect(controller.getSnapshot().prefs.columnWidths.tags).toBe(205);
    expect(listSection.style.getPropertyValue('--fm-table-cols')).toBe(
      '20px minmax(260px, 1fr) 128px 205px 148px 96px 128px',
    );

    act(() => {
      tagsResizer.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
    });
    expect(controller.getSnapshot().prefs.columnWidths.tags).toBeUndefined();
    expect(listSection.style.getPropertyValue('--fm-table-cols')).toBe(
      '20px minmax(260px, 1fr) 128px 160px 148px 96px 128px',
    );

    unsub();
  });
});
