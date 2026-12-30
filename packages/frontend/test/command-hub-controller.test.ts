import { describe, expect, it, vi } from 'vitest';
import type {
  BootstrapResponse,
  CreateFolderInput,
  CreatePinInput,
  CreateSmartGroupInput,
  ManagedFolder,
  PinnedItem,
  ReorderFoldersInput,
  SmartGroup,
  UpdateFolderInput,
  UpdateSmartGroupInput,
  WorkflowAssignment,
} from '@n8n-fm/shared';
import {
  CommandHubController,
  type FolderServicePort,
  type N8nHostPort,
  type PrefsPort,
} from '../src/domain/command-hub-controller.js';
import { collectFolderSubtreeIds, computeReorderedSiblingIds } from '../src/domain/folder-paths.js';
import type { CredentialAssetInfo, WorkflowDependenciesMap } from '../src/domain/relation-graph.js';
import type { N8nTag, WorkflowSummary } from '../src/domain/workflows.js';
import { DEFAULT_PREFS, loadPrefs, type ActiveFolderView, type ViewPreferences } from '../src/host/prefs.js';

function createHarness(opts?: {
  folders?: ManagedFolder[];
  assignments?: WorkflowAssignment[];
  pins?: PinnedItem[];
  smartGroups?: SmartGroup[];
  workflows?: WorkflowSummary[];
  tags?: N8nTag[];
  deps?: WorkflowDependenciesMap;
  initialPrefs?: Partial<ViewPreferences>;
  authenticated?: boolean;
}) {
  let idSeq = 1;
  const folders: ManagedFolder[] = [...(opts?.folders ?? [])];
  let assignments: WorkflowAssignment[] = [...(opts?.assignments ?? [])];
  let pins: PinnedItem[] = [...(opts?.pins ?? [])];
  let smartGroups: SmartGroup[] = [...(opts?.smartGroups ?? [])];
  let workflows: WorkflowSummary[] = [...(opts?.workflows ?? [])];
  const tags: N8nTag[] = [...(opts?.tags ?? [])];
  const deps: WorkflowDependenciesMap = { ...(opts?.deps ?? {}) };

  let storedPrefs: ViewPreferences = {
    ...DEFAULT_PREFS,
    columnWidths: { ...DEFAULT_PREFS.columnWidths },
    ...opts?.initialPrefs,
  };

  const prefsStorage: PrefsPort = {
    load: () => ({ ...storedPrefs, columnWidths: { ...storedPrefs.columnWidths } }),
    save: (next) => {
      storedPrefs = { ...next, columnWidths: { ...next.columnWidths } };
    },
  };

  const folderService: FolderServicePort = {
    bootstrap: vi.fn(async (): Promise<BootstrapResponse> => ({
      user: { id: 'u1' },
      folders: [...folders],
      assignments: [...assignments],
      pins: [...pins],
      smartGroups: [...smartGroups],
      deletedFolders: [],
    })),
    restoreFolder: vi.fn(),
    createFolder: vi.fn(async (input: CreateFolderInput) => {
      const created: ManagedFolder = {
        id: `f-${idSeq++}`,
        name: input.name,
        parentId: input.parentId ?? null,
        sortOrder: input.sortOrder ?? 0,
        createdAt: '',
        updatedAt: '',
      };
      folders.push(created);
      return created;
    }),
    updateFolder: vi.fn(async (id: string, input: UpdateFolderInput) => {
      const idx = folders.findIndex((f) => f.id === id);
      if (idx < 0) throw new Error('Folder not found');
      folders[idx] = { ...folders[idx], ...input };
      return folders[idx];
    }),
    reorderFolders: vi.fn(async (input: ReorderFoldersInput) => {
      const idx = folders.findIndex((f) => f.id === input.folderId);
      if (idx < 0) throw new Error('Folder not found');
      folders[idx] = { ...folders[idx], parentId: input.targetParentId };
      input.orderedSiblingIds.forEach((id, sortOrder) => {
        const i = folders.findIndex((f) => f.id === id);
        if (i >= 0) folders[i] = { ...folders[i], sortOrder };
      });
      return [...folders].sort((a, b) =>
        a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.name.localeCompare(b.name),
      );
    }),
    deleteFolder: vi.fn(async (id: string) => {
      const idx = folders.findIndex((f) => f.id === id);
      if (idx < 0) throw new Error('Folder not found');
      folders.splice(idx, 1);
      assignments = assignments.filter((a) => a.folderId !== id);
      return { deletedId: id, promotedFolderCount: 0, promotedAssignmentCount: 0 };
    }),
    assignWorkflow: vi.fn(async (workflowId: string, folderId: string | null) => {
      assignments = assignments.filter((a) => a.workflowId !== workflowId);
      if (!folderId) return { assignment: null };
      const assignment: WorkflowAssignment = { workflowId, folderId, assignedAt: '' };
      assignments.push(assignment);
      return { assignment };
    }),
    deleteAssignment: vi.fn(async (workflowId: string) => {
      assignments = assignments.filter((a) => a.workflowId !== workflowId);
      return { removedWorkflowIds: [workflowId] };
    }),
    bulkAssign: vi.fn(async (workflowIds: string[], folderId: string | null) => {
      assignments = assignments.filter((a) => !workflowIds.includes(a.workflowId));
      if (!folderId) return { assignments: [] };
      const added = workflowIds.map((workflowId) => ({ workflowId, folderId, assignedAt: '' }));
      assignments.push(...added);
      return { assignments: added };
    }),
    reconcile: vi.fn(async (candidateWorkflowIds: string[]) => {
      const missing = candidateWorkflowIds.filter((id) => !workflows.some((w) => w.id === id));
      assignments = assignments.filter((a) => !missing.includes(a.workflowId));
      pins = pins.filter((p) => !(p.targetType === 'workflow' && missing.includes(p.targetId)));
      return { checkedCount: candidateWorkflowIds.length, removedWorkflowIds: missing };
    }),
    createPin: vi.fn(async (input: CreatePinInput) => {
      const created: PinnedItem = {
        id: `pin-${idSeq++}`,
        userId: 'u1',
        targetType: input.targetType,
        targetId: input.targetId,
        sortOrder: pins.length,
        createdAt: '',
      };
      pins.push(created);
      return created;
    }),
    deletePin: vi.fn(async (pinId: string) => {
      pins = pins.filter((p) => p.id !== pinId);
      return { deletedId: pinId };
    }),
    createSmartGroup: vi.fn(async (input: CreateSmartGroupInput) => {
      const created: SmartGroup = {
        id: `sg-${idSeq++}`,
        name: input.name,
        icon: input.icon ?? null,
        rule: { ...input.rule, status: input.rule.status ?? 'any' },
        sortOrder: input.sortOrder ?? 0,
        createdAt: '',
        updatedAt: '',
      };
      smartGroups.push(created);
      return created;
    }),
    updateSmartGroup: vi.fn(async (id: string, input: UpdateSmartGroupInput) => {
      const idx = smartGroups.findIndex((g) => g.id === id);
      if (idx < 0) throw new Error('Smart group not found');
      const existing = smartGroups[idx];
      smartGroups[idx] = {
        ...existing,
        ...input,
        rule: input.rule
          ? { ...input.rule, status: input.rule.status ?? existing.rule.status }
          : existing.rule,
      };
      return smartGroups[idx];
    }),
    deleteSmartGroup: vi.fn(async (id: string) => {
      smartGroups = smartGroups.filter((g) => g.id !== id);
      return { deletedId: id };
    }),
  };

  const n8nHost: N8nHostPort = {
    listTags: vi.fn(async () => [...tags]),
    createTag: vi.fn(async (name: string) => {
      const t: N8nTag = { id: `tag-${idSeq++}`, name };
      tags.push(t);
      return t;
    }),
    listWorkflows: vi.fn(async () => [...workflows]),
    createWorkflow: vi.fn(async ({ name, tagIds }: { name?: string; tagIds?: string[] }) => {
      const created: WorkflowSummary = {
        id: `wf-${idSeq++}`,
        name: name ?? 'My workflow',
        active: false,
        isArchived: false,
        updatedAt: '2026-12-17T12:00:00Z',
        tags: (tagIds ?? []).map((id: string) => tags.find((t) => t.id === id) ?? { id, name: id }),
      };
      workflows.push(created);
      return created;
    }),
    renameWorkflow: vi.fn(async (workflowId: string, name: string) => {
      workflows = workflows.map((w) => (w.id === workflowId ? { ...w, name: name.trim() } : w));
    }),
    setWorkflowTags: vi.fn(async (workflowId: string, tagIds: string[]) => {
      const resolved = tagIds.map((id) => tags.find((t) => t.id === id) ?? { id, name: id });
      workflows = workflows.map((w) => (w.id === workflowId ? { ...w, tags: resolved } : w));
    }),
    togglePublish: vi.fn(async (wf: WorkflowSummary, nextActive: boolean) => {
      workflows = workflows.map((w) => (w.id === wf.id ? { ...w, active: nextActive } : w));
    }),
    duplicateWorkflow: vi.fn(async (workflowId: string) => {
      const src = workflows.find((w) => w.id === workflowId)!;
      const copy: WorkflowSummary = {
        ...src,
        id: `wf-${idSeq++}`,
        name: `${src.name} Copy`,
        active: false,
      };
      workflows.push(copy);
      return copy;
    }),
    archiveWorkflow: vi.fn(async (wf: WorkflowSummary) => {
      workflows = workflows.map((w) =>
        w.id === wf.id ? { ...w, active: false, isArchived: true } : w,
      );
    }),
    unarchiveWorkflow: vi.fn(async (workflowId: string) => {
      workflows = workflows.map((w) => (w.id === workflowId ? { ...w, isArchived: false } : w));
    }),
    deleteWorkflow: vi.fn(async (wf: WorkflowSummary) => {
      workflows = workflows.filter((w) => w.id !== wf.id);
    }),
    getWorkflowDependencies: vi.fn(async () => ({ ...deps })),
  };

  const navigateTo = vi.fn();
  const onModalOpenChange = vi.fn();

  const controller = new CommandHubController({
    folderService,
    n8nHost,
    prefsStorage,
    navigateTo,
    isAuthenticatedPath: () => opts?.authenticated ?? true,
    onModalOpenChange,
  });

  return { controller, folderService, n8nHost, prefsStorage, navigateTo, onModalOpenChange };
}

describe('CommandHubController', () => {
  it('has a new list of workflows after every refresh, and the same one in between', async () => {
    // The tabs share one read of the triggers per list
    const { controller } = createHarness();
    controller.openHub('schedule');
    await controller.refreshData();
    const { workflows } = controller.getSnapshot();
    controller.pickHubTab('workflow');
    controller.setActiveView({ kind: 'folder', folderId: 'f-root' });
    expect(controller.getSnapshot().workflows).toBe(workflows);
    await controller.refreshData();
    expect(controller.getSnapshot().workflows).not.toBe(workflows);
  });

  it('hydrates data lazily on openHub, deduplicates concurrent refreshes, and handles 401 vs 500', async () => {
    const { controller, folderService, onModalOpenChange } = createHarness({
      workflows: [
        {
          id: 'w1',
          name: 'etl__orders',
          active: true,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
    });

    expect(controller.getSnapshot().modalOpen).toBe(false);
    expect(folderService.bootstrap).not.toHaveBeenCalled();

    controller.openHub();
    expect(onModalOpenChange).toHaveBeenCalledWith(true);
    await controller.refreshData();
    expect(controller.getSnapshot().visibleWorkflows.map((w) => w.id)).toEqual(['w1']);

    // Concurrent refreshes share the one in flight, which then runs once more: it may have read the older state
    const beforeCalls = vi.mocked(folderService.bootstrap).mock.calls.length;
    await Promise.all([controller.refreshData(), controller.refreshData(), controller.refreshData()]);
    expect(vi.mocked(folderService.bootstrap).mock.calls.length).toBe(beforeCalls + 2);

    // 401 stays silent
    vi.mocked(folderService.bootstrap).mockRejectedValueOnce(
      Object.assign(new Error('Unauthorized'), { status: 401 }),
    );
    await controller.refreshData();
    expect(controller.getSnapshot().error).toBeNull();

    // 500 surfaces an error banner
    vi.mocked(folderService.bootstrap).mockRejectedValueOnce(
      Object.assign(new Error('Folder Service down'), { status: 500 }),
    );
    await controller.refreshData();
    expect(controller.getSnapshot().error).toBe('Folder Service down');
    controller.dismissError();
    expect(controller.getSnapshot().error).toBeNull();
  });

  it('shows the workflows without waiting for the credential types, then adds the credentials', async () => {
    // n8n's node type list is about 17 MB of JSON: reading it took 3 to 5 seconds before any workflow showed
    const { controller, n8nHost } = createHarness({
      workflows: [{ id: 'w1', name: 'etl__orders', active: true, isArchived: false, updatedAt: '2026-12-17T01:00:00Z', tags: [] }],
    });
    let give: (v: Record<string, CredentialAssetInfo>) => void = () => {};
    n8nHost.getCredentialAssets = vi.fn(() => new Promise<Record<string, CredentialAssetInfo>>((r) => (give = r)));

    controller.openHub();
    await vi.waitFor(() => expect(controller.getSnapshot().visibleWorkflows.map((w) => w.id)).toEqual(['w1']), { timeout: 500 });
    expect(controller.getSnapshot().loading).toBe(false);
    expect(n8nHost.getCredentialAssets).toHaveBeenCalledTimes(1);

    give({ c1: { id: 'c1', name: 'Orders DB', type: 'postgres', category: 'database' } });
    await vi.waitFor(() => expect(controller.getSnapshot().credentialsById.c1?.category).toBe('database'), { timeout: 500 });
  });

  it('recovers on the next refresh after data that it cannot use', async () => {
    const { controller, n8nHost } = createHarness({
      workflows: [
        { id: 'w1', name: 'etl__orders', active: true, isArchived: false, updatedAt: '2026-12-17T01:00:00Z', tags: [] },
      ],
    });
    vi.mocked(n8nHost.getWorkflowDependencies).mockResolvedValueOnce({
      w1: { dependencies: [null] },
    } as unknown as WorkflowDependenciesMap);
    await controller.refreshData();
    expect(controller.getSnapshot().loadError).not.toBeNull();

    await controller.refreshData();
    expect(controller.getSnapshot().loadError).toBeNull();
    expect(controller.getSnapshot().workflows.map((w) => w.id)).toEqual(['w1']);
  });

  it('keeps delete-folder and edit-tags sub-modals open on error and closes on success', async () => {
    const root: ManagedFolder = {
      id: 'f-root',
      name: 'Engineering',
      parentId: null,
      sortOrder: 0,
      createdAt: '',
      updatedAt: '',
    };
    const wf: WorkflowSummary = {
      id: 'w1',
      name: 'etl__sync',
      active: false,
      isArchived: false,
      updatedAt: '2026-12-17T01:00:00Z',
      tags: [],
    };
    const { controller, folderService, n8nHost } = createHarness({
      folders: [root],
      assignments: [{ workflowId: 'w1', folderId: 'f-root', assignedAt: '' }],
      workflows: [wf],
    });
    await controller.refreshData();

    // Delete folder failure keeps modal open and surfaces error
    controller.requestDeleteFolder(root);
    expect(controller.getSnapshot().modal.kind).toBe('delete-folder');
    vi.mocked(folderService.deleteFolder).mockRejectedValueOnce(new Error('Database locked'));
    expect(await controller.confirmDeleteFolder(root.id)).toBe(false);
    expect(controller.getSnapshot().modal.kind).toBe('delete-folder');
    expect(controller.getSnapshot().error).toBe('Database locked');

    // Retry succeeds and closes modal
    expect(await controller.confirmDeleteFolder(root.id)).toBe(true);
    expect(controller.getSnapshot().modal.kind).toBe('none');
    expect(controller.getSnapshot().error).toBeNull();
    expect(controller.getSnapshot().folders).toHaveLength(0);

    // Save workflow tags failure keeps edit-tags modal open
    controller.openTagsModal(wf);
    expect(controller.getSnapshot().modal.kind).toBe('edit-tags');
    vi.mocked(n8nHost.setWorkflowTags).mockRejectedValueOnce(new Error('Tag save failed'));
    expect(await controller.saveWorkflowTags(wf, ['env:prod'])).toBe(false);
    expect(controller.getSnapshot().modal.kind).toBe('edit-tags');
    expect(controller.getSnapshot().error).toBe('Tag save failed');

    expect(await controller.saveWorkflowTags(wf, ['env:prod'])).toBe(true);
    expect(controller.getSnapshot().modal.kind).toBe('none');
    expect(controller.getSnapshot().workflows[0]?.tags.map((t) => t.name)).toEqual(['env:prod']);
  });

  it('supports folder create/auto-expand, Smart Group workflow prefill, bulk actions, and orphan reconcile', async () => {
    const parent: ManagedFolder = {
      id: 'f-core',
      name: 'Core',
      parentId: null,
      sortOrder: 0,
      createdAt: '',
      updatedAt: '',
    };
    const sg: SmartGroup = {
      id: 'sg-etl',
      name: 'ETL',
      icon: null,
      rule: { status: 'any', namePrefix: 'etl__', tagsAll: ['area:etl'] },
      sortOrder: 0,
      createdAt: '',
      updatedAt: '',
    };
    const { controller, folderService, navigateTo } = createHarness({
      folders: [parent],
      smartGroups: [sg],
      assignments: [{ workflowId: 'w-orphan', folderId: 'f-core', assignedAt: '' }],
      workflows: [
        {
          id: 'w1',
          name: 'beta',
          active: false,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
        {
          id: 'w2',
          name: 'alpha',
          active: true,
          isArchived: false,
          updatedAt: '2026-12-17T02:00:00Z',
          tags: [],
        },
      ],
      deps: {
        w1: { dependencies: [{ id: 'w2', type: 'workflowCall' }] },
      },
    });
    await controller.refreshData();

    // Derived orphans and auto stage mode ('split' when workflow relations exist)
    expect(controller.getSnapshot().orphanWorkflowIds).toEqual(['w-orphan']);
    expect(controller.getSnapshot().resolvedStageMode).toBe('split');

    // Reconcile removes orphan
    await controller.reconcileOrphans(['w-orphan']);
    expect(controller.getSnapshot().orphanWorkflowIds).toEqual([]);

    // Creating a subfolder auto-expands parent
    await controller.createFolder('Payments', 'f-core');
    expect(controller.getSnapshot().prefs.expandedFolderIds).toContain('f-core');

    // Search + Sort derived query
    controller.changeSort('name');
    expect(controller.getSnapshot().visibleWorkflows.map((w) => w.name)).toEqual(['alpha', 'beta']);
    controller.setSearchQuery('bet');
    expect(controller.getSnapshot().visibleWorkflows.map((w) => w.name)).toEqual(['beta']);
    controller.setSearchQuery('');

    // Smart group workflow prefill creates workflow with prefix & tag and opens it
    controller.setActiveView({ kind: 'smart-group', groupId: 'sg-etl' });
    await controller.createWorkflow();
    expect(navigateTo).toHaveBeenCalledWith(expect.stringMatching(/^\/workflow\/wf-/));
    expect(
      controller.getSnapshot().workflows.some(
        (w) => w.name.startsWith('etl__') && w.tags.some((t) => t.name === 'area:etl'),
      ),
    ).toBe(true);

    // Bulk organizer error keeps modal open; retry succeeds and closes
    controller.openBulkOrganizer();
    vi.mocked(folderService.bulkAssign).mockRejectedValueOnce(new Error('Bulk failed'));
    expect(await controller.bulkMove(['w1', 'w2'], 'f-core')).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({ error: 'Bulk failed', loadError: null });
    expect(controller.getSnapshot().modal.kind).toBe('bulk-organizer');
    expect(await controller.bulkMove(['w1', 'w2'], 'f-core')).toBe(true);
    expect(controller.getSnapshot().modal.kind).toBe('none');
  });
});

describe('Issue #19: dependency error surfacing', () => {
  it('surfaces non-401/non-404 dependency errors in snapshot.error while keeping hydrated workflows/folders and loadError null', async () => {
    const folder: ManagedFolder = {
      id: 'f-etl',
      name: 'ETL',
      parentId: null,
      sortOrder: 0,
      createdAt: '',
      updatedAt: '',
    };
    const workflow: WorkflowSummary = {
      id: 'w1',
      name: 'etl__orders',
      active: true,
      isArchived: false,
      updatedAt: '2026-12-17T01:00:00Z',
      tags: [],
    };
    const { controller, n8nHost } = createHarness({
      folders: [folder],
      assignments: [{ workflowId: 'w1', folderId: 'f-etl', assignedAt: '' }],
      workflows: [workflow],
    });

    vi.mocked(n8nHost.getWorkflowDependencies).mockRejectedValueOnce(
      Object.assign(new Error('resourceIds must contain no more than 100 elements'), {
        status: 400,
      }),
    );

    await controller.refreshData();

    const snap = controller.getSnapshot();
    expect(snap.loading).toBe(false);
    expect(snap.error).toBe('resourceIds must contain no more than 100 elements');
    expect(snap.loadError).toBeNull();
    expect(snap.workflows.map((w) => w.id)).toEqual(['w1']);
    expect(snap.folders.map((f) => f.id)).toEqual(['f-etl']);
    expect(snap.assignments).toHaveLength(1);
    expect(snap.dependenciesByWorkflow).toEqual({});

    controller.dismissError();
    expect(controller.getSnapshot().error).toBeNull();
  });

  it('preserves silent 401 loadError behavior when dependency lookup returns 401', async () => {
    const { controller, n8nHost } = createHarness({
      workflows: [
        {
          id: 'w1',
          name: 'ops__notifier',
          active: true,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
    });

    vi.mocked(n8nHost.getWorkflowDependencies).mockRejectedValueOnce(
      Object.assign(new Error('Unauthorized'), { status: 401 }),
    );

    await controller.refreshData();

    const snap = controller.getSnapshot();
    expect(snap.loading).toBe(false);
    expect(snap.error).toBeNull();
    expect(snap.loadError).toBe('n8n says that you are not signed in. Sign in again.');
  });

  it('degrades silently without setting error when dependency lookup returns 404', async () => {
    const { controller, n8nHost } = createHarness({
      workflows: [
        {
          id: 'w1',
          name: 'ops__notifier',
          active: true,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
    });

    vi.mocked(n8nHost.getWorkflowDependencies).mockRejectedValueOnce(
      Object.assign(new Error('Not Found'), { status: 404 }),
    );

    await controller.refreshData();

    const snap = controller.getSnapshot();
    expect(snap.loading).toBe(false);
    expect(snap.error).toBeNull();
    expect(snap.loadError).toBeNull();
    expect(snap.workflows.map((w) => w.id)).toEqual(['w1']);
    expect(snap.dependenciesByWorkflow).toEqual({});
  });
});

describe('CommandHubController & folder-paths (#22)', () => {
  const makeFolder = (id: string, name: string, parentId: string | null, sortOrder = 0): ManagedFolder => ({
    id,
    name,
    parentId,
    sortOrder,
    createdAt: '',
    updatedAt: '',
  });

  const makeWf = (id: string, name: string, isArchived = false): WorkflowSummary => ({
    id,
    name,
    active: !isArchived,
    isArchived,
    updatedAt: '2026-12-17T01:00:00Z',
    tags: [],
  });

  it('collectFolderSubtreeIds traverses multi-level descendants and handles cycles and missing IDs safely', () => {
    const folders: ManagedFolder[] = [
      makeFolder('f-root', 'Root', null),
      makeFolder('f-child', 'Child', 'f-root'),
      makeFolder('f-grand', 'Grandchild', 'f-child'),
      makeFolder('f-other', 'Other', null),
    ];

    expect(Array.from(collectFolderSubtreeIds('f-root', folders)).sort()).toEqual([
      'f-child',
      'f-grand',
      'f-root',
    ]);
    expect(Array.from(collectFolderSubtreeIds('f-child', folders)).sort()).toEqual([
      'f-child',
      'f-grand',
    ]);
    expect(Array.from(collectFolderSubtreeIds('f-missing', folders))).toEqual([]);

    const cyclic: ManagedFolder[] = [
      makeFolder('f-a', 'A', 'f-b'),
      makeFolder('f-b', 'B', 'f-a'),
      makeFolder('f-c', 'C', 'f-b'),
    ];
    expect(Array.from(collectFolderSubtreeIds('f-a', cyclic)).sort()).toEqual(['f-a', 'f-b', 'f-c']);
  });

  it('computes recursive subtreeCount respecting showArchived and rolls up visibleWorkflows and relationGraph', async () => {
    const folders: ManagedFolder[] = [
      makeFolder('f-root', 'Root', null, 0),
      makeFolder('f-child', 'Child', 'f-root', 0),
      makeFolder('f-grand', 'Grandchild', 'f-child', 0),
      makeFolder('f-other', 'Other', null, 1),
    ];
    const workflows: WorkflowSummary[] = [
      makeWf('w-root', 'etl__root'),
      makeWf('w-child', 'etl__child'),
      makeWf('w-grand', 'etl__grand'),
      makeWf('w-grand-arch', 'etl__grand_archived', true),
      makeWf('w-other', 'ops__other'),
      makeWf('w-unassigned', 'misc__unassigned'),
    ];
    const assignments: WorkflowAssignment[] = [
      { workflowId: 'w-root', folderId: 'f-root', assignedAt: '' },
      { workflowId: 'w-child', folderId: 'f-child', assignedAt: '' },
      { workflowId: 'w-grand', folderId: 'f-grand', assignedAt: '' },
      { workflowId: 'w-grand-arch', folderId: 'f-grand', assignedAt: '' },
      { workflowId: 'w-other', folderId: 'f-other', assignedAt: '' },
    ];
    const deps: WorkflowDependenciesMap = {
      'w-root': { dependencies: [{ id: 'w-grand', type: 'workflowCall' }] },
    };

    const { controller } = createHarness({ folders, workflows, assignments, deps });
    await controller.refreshData();

    // Verify subtreeCount without archived workflows
    const snap1 = controller.getSnapshot();
    const rootNode1 = snap1.folderTree.find((n) => n.folder.id === 'f-root')!;
    const childNode1 = rootNode1.children[0]!;
    const grandNode1 = childNode1.children[0]!;
    expect(rootNode1.directCount).toBe(1);
    expect(rootNode1.subtreeCount).toBe(3);
    expect(childNode1.directCount).toBe(1);
    expect(childNode1.subtreeCount).toBe(2);
    expect(grandNode1.directCount).toBe(1);
    expect(grandNode1.subtreeCount).toBe(1);

    // Selecting Root rolls up Root -> Child -> Grandchild workflows and scopes relationGraph to subtree
    controller.setActiveView({ kind: 'folder', folderId: 'f-root' });
    const rootView = controller.getSnapshot();
    expect(rootView.visibleWorkflows.map((w) => w.id).sort()).toEqual(['w-child', 'w-grand', 'w-root']);
    expect(rootView.relationGraph.hasWorkflowRelations).toBe(true);
    expect(rootView.relationGraph.nodes.find((n) => n.id === 'w-root')?.inScope).toBe(true);
    expect(rootView.relationGraph.nodes.find((n) => n.id === 'w-grand')?.inScope).toBe(true);

    // Selecting Child scopes only to Child + Grandchild
    controller.setActiveView({ kind: 'folder', folderId: 'f-child' });
    expect(
      controller
        .getSnapshot()
        .visibleWorkflows.map((w) => w.id)
        .sort(),
    ).toEqual(['w-child', 'w-grand']);

    // Toggling showArchived updates subtreeCount and visibleWorkflows
    controller.toggleShowArchived();
    const snap2 = controller.getSnapshot();
    const rootNode2 = snap2.folderTree.find((n) => n.folder.id === 'f-root')!;
    expect(rootNode2.subtreeCount).toBe(4);
    expect(snap2.visibleWorkflows.map((w) => w.id).sort()).toEqual([
      'w-child',
      'w-grand',
      'w-grand-arch',
    ]);
  });

  it('assigns createWorkflow to active parent folder while duplicateWorkflow preserves source folder', async () => {
    const folders: ManagedFolder[] = [
      makeFolder('f-root', 'Root', null, 0),
      makeFolder('f-child', 'Child', 'f-root', 0),
      makeFolder('f-grand', 'Grandchild', 'f-child', 0),
    ];
    const workflows: WorkflowSummary[] = [
      makeWf('w-child', 'etl__child'),
      makeWf('w-grand', 'etl__grand'),
      makeWf('w-unassigned', 'misc__unassigned'),
    ];
    const assignments: WorkflowAssignment[] = [
      { workflowId: 'w-child', folderId: 'f-child', assignedAt: '' },
      { workflowId: 'w-grand', folderId: 'f-grand', assignedAt: '' },
    ];

    const { controller, folderService } = createHarness({ folders, workflows, assignments });
    await controller.refreshData();

    // Viewing parent folder: createWorkflow assigns to active parent folder
    controller.setActiveView({ kind: 'folder', folderId: 'f-root' });
    await controller.createWorkflow();
    expect(folderService.assignWorkflow).toHaveBeenLastCalledWith(expect.any(String), 'f-root');

    // Viewing parent folder: duplicateWorkflow of grandchild workflow preserves grandchild folder
    await controller.duplicateWorkflow('w-grand');
    const dupGrand = controller.getSnapshot().workflows.find((w) => w.name === 'etl__grand Copy')!;
    expect(controller.getSnapshot().assignmentsByWorkflow.get(dupGrand.id)).toBe('f-grand');

    // Viewing parent folder: duplicateWorkflow of unassigned workflow falls back to active folder
    await controller.duplicateWorkflow('w-unassigned');
    const dupUnassignedInParent = controller
      .getSnapshot()
      .workflows.find((w) => w.name === 'misc__unassigned Copy')!;
    expect(controller.getSnapshot().assignmentsByWorkflow.get(dupUnassignedInParent.id)).toBe('f-root');

    // Viewing All Workflows: duplicateWorkflow preserves source child folder, and keeps unassigned unassigned
    controller.setActiveView({ kind: 'all' });
    await controller.duplicateWorkflow('w-child');
    const dupChild = controller.getSnapshot().workflows.find((w) => w.name === 'etl__child Copy')!;
    expect(controller.getSnapshot().assignmentsByWorkflow.get(dupChild.id)).toBe('f-child');

    const assignCallsBefore = vi.mocked(folderService.assignWorkflow).mock.calls.length;
    await controller.duplicateWorkflow('w-unassigned');
    expect(vi.mocked(folderService.assignWorkflow).mock.calls.length).toBe(assignCallsBefore);
  });
});

describe('CommandHubController resize preferences (#21)', () => {
  it('defensively normalizes legacy partial preferences from prefsStorage.load()', () => {
    const legacyLoad = vi.fn(
      () =>
        ({
          expandedFolderIds: ['f-1'],
          collapsedSections: [],
          stageMode: 'auto',
          showArchived: false,
          sortBy: 'updatedAt',
          dismissedFallbackVersions: [],
        }) as unknown as ViewPreferences,
    );
    const save = vi.fn();
    const { folderService, n8nHost } = createHarness();

    const controller = new CommandHubController({
      folderService,
      n8nHost,
      prefsStorage: { load: legacyLoad, save },
    });

    expect(controller.getSnapshot().prefs.sidebarWidth).toBe(262);
    expect(controller.getSnapshot().prefs.columnWidths).toEqual({});
    expect(controller.getSnapshot().prefs.expandedFolderIds).toEqual(['f-1']);
  });

  it('clamps and persists sidebarWidth via setSidebarWidth/resetSidebarWidth without calling FolderServicePort', () => {
    const { controller, folderService, prefsStorage } = createHarness();
    const saveSpy = vi.spyOn(prefsStorage, 'save');
    const listener = vi.fn();
    controller.subscribe(listener);

    controller.setSidebarWidth(120);
    expect(controller.getSnapshot().prefs.sidebarWidth).toBe(200);
    expect(saveSpy).toHaveBeenLastCalledWith(expect.objectContaining({ sidebarWidth: 200 }));

    controller.setSidebarWidth(540.4);
    expect(controller.getSnapshot().prefs.sidebarWidth).toBe(480);

    controller.setSidebarWidth(332.6);
    expect(controller.getSnapshot().prefs.sidebarWidth).toBe(333);

    controller.resetSidebarWidth();
    expect(controller.getSnapshot().prefs.sidebarWidth).toBe(262);
    expect(saveSpy).toHaveBeenLastCalledWith(expect.objectContaining({ sidebarWidth: 262 }));
    expect(listener).toHaveBeenCalledTimes(4);

    for (const fn of Object.values(folderService)) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('clamps and persists columnWidths via setColumnWidth/resetColumnWidth without calling FolderServicePort', () => {
    const { controller, folderService, prefsStorage } = createHarness();
    const saveSpy = vi.spyOn(prefsStorage, 'save');

    controller.setColumnWidth('workflow', 90);
    expect(controller.getSnapshot().prefs.columnWidths).toEqual({ workflow: 150 });

    controller.setColumnWidth('tags', 240.6);
    expect(controller.getSnapshot().prefs.columnWidths).toEqual({ workflow: 150, tags: 241 });

    controller.setColumnWidth('actions', 500);
    expect(controller.getSnapshot().prefs.columnWidths).toEqual({
      workflow: 150,
      tags: 241,
      actions: 240,
    });
    expect(saveSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        columnWidths: { workflow: 150, tags: 241, actions: 240 },
      }),
    );

    controller.resetColumnWidth('tags');
    expect(controller.getSnapshot().prefs.columnWidths).toEqual({
      workflow: 150,
      actions: 240,
    });
    expect('tags' in controller.getSnapshot().prefs.columnWidths).toBe(false);

    for (const fn of Object.values(folderService)) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});

describe('#20 workflow row actions, MCP access, and archive-gated delete', () => {
  it('hydrates mcpEnabled only when modalOpen is true to preserve Command Hub /settings invariant', async () => {
    const { controller, n8nHost } = createHarness({
      workflows: [
        {
          id: 'w1',
          name: 'etl__orders',
          active: true,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
    });
    const getMcpEnabled = vi.fn(async () => true);
    n8nHost.getMcpEnabled = getMcpEnabled;

    // Background refresh (e.g. from Command Hub) must NOT query /rest/settings
    await controller.refreshData();
    expect(getMcpEnabled).not.toHaveBeenCalled();
    expect(controller.getSnapshot().mcpEnabled).toBe(false);

    // Opening the Command Hub hydrates mcpEnabled, in the refresh that the opening starts
    controller.openHub();
    await controller.whenRefreshed();
    expect(getMcpEnabled).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().mcpEnabled).toBe(true);
  });

  it('refuses requestDeleteWorkflow and deleteWorkflow for non-archived workflows and deletes archived ones', async () => {
    const activeWf: WorkflowSummary = {
      id: 'w-active',
      name: 'etl__active',
      active: true,
      isArchived: false,
      updatedAt: '2026-12-17T01:00:00Z',
      tags: [],
    };
    const archivedWf: WorkflowSummary = {
      id: 'w-arch',
      name: 'etl__old',
      active: false,
      isArchived: true,
      updatedAt: '2026-12-17T01:00:00Z',
      tags: [],
    };
    const { controller, folderService, n8nHost } = createHarness({
      workflows: [activeWf, archivedWf],
      assignments: [{ workflowId: 'w-arch', folderId: 'f1', assignedAt: '' }],
    });
    controller.openHub();
    await controller.refreshData();

    controller.setOpenWorkflowMenuId('w-active');
    controller.requestDeleteWorkflow(activeWf);
    expect(controller.getSnapshot().modal.kind).toBe('none');
    expect(controller.getSnapshot().openWorkflowMenuId).toBeNull();
    expect(controller.getSnapshot().error).toBe('Only archived workflows can be deleted');

    expect(await controller.deleteWorkflow(activeWf)).toBe(false);
    expect(n8nHost.deleteWorkflow).not.toHaveBeenCalled();
    expect(controller.getSnapshot().error).toBe('Only archived workflows can be deleted');

    // Archived workflow opens confirmation modal and stays open on failure
    controller.requestDeleteWorkflow(archivedWf);
    expect(controller.getSnapshot().modal).toEqual({ kind: 'delete-workflow', workflow: archivedWf });
    vi.mocked(n8nHost.deleteWorkflow).mockRejectedValueOnce(new Error('Delete blocked'));
    expect(await controller.deleteWorkflow(archivedWf)).toBe(false);
    expect(controller.getSnapshot().modal.kind).toBe('delete-workflow');
    expect(controller.getSnapshot().error).toBe('Delete blocked');

    // Retry succeeds, deletes workflow + assignment, closes modal
    expect(await controller.deleteWorkflow(archivedWf)).toBe(true);
    expect(n8nHost.deleteWorkflow).toHaveBeenCalledWith(archivedWf);
    expect(folderService.deleteAssignment).toHaveBeenCalledWith('w-arch');
    expect(controller.getSnapshot().modal.kind).toBe('none');
    expect(controller.getSnapshot().workflows.map((w) => w.id)).toEqual(['w-active']);
  });

  it('toggles MCP access and preserves checksum', async () => {
    const wf: WorkflowSummary = {
      id: 'w1',
      name: 'etl__orders',
      active: true,
      isArchived: false,
      availableInMCP: false,
      checksum: 'chk-1',
      updatedAt: '2026-12-17T01:00:00Z',
      tags: [],
    };
    const { controller, n8nHost } = createHarness({ workflows: [wf] });
    const setMcp = vi.fn(async (_id: string, next: boolean) => {
      wf.availableInMCP = next;
    });
    n8nHost.setWorkflowMcpAccess = setMcp;

    controller.openHub();
    await controller.refreshData();

    controller.setOpenWorkflowMenuId('w1');
    expect(await controller.toggleMcpAccess(wf)).toBe(true);
    expect(setMcp).toHaveBeenCalledWith('w1', true, 'chk-1');
    expect(controller.getSnapshot().openWorkflowMenuId).toBeNull();
    expect(controller.getSnapshot().workflows[0]?.availableInMCP).toBe(true);
  });

  it('openWorkflowInNewTab keeps modal open and focusWorkflowOnMap switches list mode to split', async () => {
    const { folderService, n8nHost } = createHarness({
      workflows: [
        {
          id: 'w 1',
          name: 'etl__orders',
          active: false,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
    });
    const openInNewTab = vi.fn();
    let prefs = loadPrefs();
    const controller = new CommandHubController({
      folderService,
      n8nHost,
      prefsStorage: {
        load: () => ({ ...prefs }),
        save: (next) => {
          prefs = { ...next };
        },
      },
      openInNewTab,
    });

    controller.openHub();
    await controller.refreshData();
    expect(controller.getSnapshot().resolvedStageMode).toBe('list');

    controller.setOpenWorkflowMenuId('w 1');
    controller.openWorkflowInNewTab('w 1');
    expect(openInNewTab).toHaveBeenCalledWith('/workflow/w%201');
    expect(controller.getSnapshot().openWorkflowMenuId).toBeNull();
    expect(controller.getSnapshot().modalOpen).toBe(true);

    controller.setOpenWorkflowMenuId('w 1');
    controller.focusWorkflowOnMap('w 1');
    expect(controller.getSnapshot().selectedNodeId).toBe('w 1');
    expect(controller.getSnapshot().openWorkflowMenuId).toBeNull();
    expect(controller.getSnapshot().prefs.stageMode).toBe('split');
    expect(controller.getSnapshot().resolvedStageMode).toBe('split');
  });
});

describe('#23 credential asset hydration, persisted toggles, and resource breakdown', () => {
  it('hydrates credentialsById only when modalOpen is true, degrades gracefully on error, and keeps Auto in list mode without workflow edges', async () => {
    const { controller, n8nHost } = createHarness({
      workflows: [
        {
          id: 'w1',
          name: 'etl__orders',
          active: true,
          isArchived: false,
          updatedAt: '2026-12-17T01:00:00Z',
          tags: [],
        },
      ],
      deps: {
        w1: {
          dependencies: [
            { id: 'dt-1', name: 'orders', type: 'dataTableId' },
            { id: 'c-db', name: 'Orders DB', type: 'credentialId' },
            { id: 'c-sys', name: 'Ops Slack', type: 'credentialId' },
            { id: 'c-raw', name: 'Header Auth', type: 'credentialId' },
          ],
        },
      },
    });
    const getCredentialAssets = vi.fn(async () => ({
      'c-db': {
        id: 'c-db',
        name: 'Orders DB',
        type: 'postgres',
        category: 'database' as const,
        displayType: 'Postgres',
        iconUrl: '/icons/postgres.svg',
      },
      'c-sys': {
        id: 'c-sys',
        name: 'Ops Slack',
        type: 'slackApi',
        category: 'external-system' as const,
        displayType: 'Slack API',
        iconUrl: '/icons/slack.svg',
      },
      'c-raw': {
        id: 'c-raw',
        name: 'Header Auth',
        type: 'httpHeaderAuth',
        category: 'credential' as const,
      },
    }));
    n8nHost.getCredentialAssets = getCredentialAssets;

    // Background refresh (Command Hub) must NOT query credential assets
    await controller.refreshData();
    expect(getCredentialAssets).not.toHaveBeenCalled();
    expect(controller.getSnapshot().credentialsById).toEqual({});

    // Modal open hydrates credentialsById and scopeResourceCounts breakdown
    controller.openHub();
    await controller.refreshData();
    expect(getCredentialAssets).toHaveBeenCalled();
    await vi.waitFor(() => expect(controller.getSnapshot().credentialsById['c-db']?.category).toBe('database'));
    expect(controller.getSnapshot().scopeResourceCounts).toEqual({
      dataTables: 1,
      credentials: 3,
      databases: 1,
      externalSystems: 1,
    });
    // Auto mode stays in list mode when only DB/system/data-table edges exist
    expect(controller.getSnapshot().resolvedStageMode).toBe('list');

    // Graceful degradation when getCredentialAssets rejects
    getCredentialAssets.mockRejectedValueOnce(new Error('403 Forbidden'));
    await controller.refreshData();
    expect(controller.getSnapshot().error).toBeNull();
    expect(controller.getSnapshot().loadError).toBeNull();
    await vi.waitFor(() => expect(controller.getSnapshot().credentialsById).toEqual({}));
  });

  it('persists showDataTables and showCredentials in ViewPreferences defaulting to false', () => {
    const { controller, prefsStorage } = createHarness();
    const saveSpy = vi.spyOn(prefsStorage, 'save');

    expect(controller.getSnapshot().showDataTables).toBe(false);
    expect(controller.getSnapshot().showCredentials).toBe(false);
    expect(controller.getSnapshot().prefs.showDataTables).toBe(false);
    expect(controller.getSnapshot().prefs.showCredentials).toBe(false);

    controller.toggleDataTables();
    expect(controller.getSnapshot().showDataTables).toBe(true);
    expect(controller.getSnapshot().prefs.showDataTables).toBe(true);
    expect(saveSpy).toHaveBeenLastCalledWith(expect.objectContaining({ showDataTables: true }));

    controller.toggleCredentials();
    expect(controller.getSnapshot().showCredentials).toBe(true);
    expect(controller.getSnapshot().prefs.showCredentials).toBe(true);
    expect(saveSpy).toHaveBeenLastCalledWith(expect.objectContaining({ showCredentials: true }));
  });
});

describe('#24 shared drag-and-drop Managed Folder reordering and reparenting', () => {
  const makeFolder = (id: string, name: string, parentId: string | null, sortOrder: number): ManagedFolder => ({
    id,
    name,
    parentId,
    sortOrder,
    createdAt: '',
    updatedAt: '',
  });

  it('computeReorderedSiblingIds avoids off-by-one shifts on same-parent reorders and handles reparenting', () => {
    const folders: ManagedFolder[] = [
      makeFolder('f1', 'Alpha', null, 0),
      makeFolder('f2', 'Beta', null, 1),
      makeFolder('f3', 'Gamma', null, 2),
      makeFolder('f4', 'Nested', 'f1', 0),
    ];

    // Move f1 forward after f2 -> ['f2', 'f1', 'f3'] (no off-by-one!)
    expect(
      computeReorderedSiblingIds(folders, 'f1', null, { position: 'after', anchorFolderId: 'f2' }),
    ).toEqual(['f2', 'f1', 'f3']);

    // Move f3 backward before f2 -> ['f1', 'f3', 'f2']
    expect(
      computeReorderedSiblingIds(folders, 'f3', null, { position: 'before', anchorFolderId: 'f2' }),
    ).toEqual(['f1', 'f3', 'f2']);

    // Move f1 before f3 -> ['f2', 'f1', 'f3']
    expect(
      computeReorderedSiblingIds(folders, 'f1', null, { position: 'before', anchorFolderId: 'f3' }),
    ).toEqual(['f2', 'f1', 'f3']);

    // Reparent f3 into f1 at end -> ['f4', 'f3']
    expect(computeReorderedSiblingIds(folders, 'f3', 'f1', { position: 'end' })).toEqual([
      'f4',
      'f3',
    ]);

    // Reparent f4 to root before f1 -> ['f4', 'f1', 'f2', 'f3']
    expect(
      computeReorderedSiblingIds(folders, 'f4', null, { position: 'before', anchorFolderId: 'f1' }),
    ).toEqual(['f4', 'f1', 'f2', 'f3']);
  });

  it('reorderFolder updates folderTree order, auto-expands targetParentId, and surfaces errors without corrupting state', async () => {
    const folders: ManagedFolder[] = [
      makeFolder('f1', 'Alpha', null, 0),
      makeFolder('f2', 'Beta', null, 1),
      makeFolder('f3', 'Gamma', null, 2),
    ];
    const { controller, folderService } = createHarness({ folders });
    await controller.refreshData();

    expect(controller.getSnapshot().folderTree.map((n) => n.folder.id)).toEqual([
      'f1',
      'f2',
      'f3',
    ]);

    // Reorder root siblings: f3 first
    const ordered = computeReorderedSiblingIds(controller.getSnapshot().folders, 'f3', null, {
      position: 'before',
      anchorFolderId: 'f1',
    });
    expect(await controller.reorderFolder('f3', null, ordered)).toBe(true);
    expect(folderService.reorderFolders).toHaveBeenCalledWith({
      folderId: 'f3',
      targetParentId: null,
      orderedSiblingIds: ['f3', 'f1', 'f2'],
    });
    expect(controller.getSnapshot().folderTree.map((n) => n.folder.id)).toEqual([
      'f3',
      'f1',
      'f2',
    ]);

    // Reparent f2 into f1 -> auto-expands f1
    const nestedOrder = computeReorderedSiblingIds(controller.getSnapshot().folders, 'f2', 'f1', {
      position: 'end',
    });
    expect(await controller.reorderFolder('f2', 'f1', nestedOrder)).toBe(true);
    expect(controller.getSnapshot().prefs.expandedFolderIds).toContain('f1');
    const f1Node = controller.getSnapshot().folderTree.find((n) => n.folder.id === 'f1')!;
    expect(f1Node.children.map((c) => c.folder.id)).toEqual(['f2']);

    // Error on rejection surfaces in snapshot.error and preserves previous folders
    const beforeFolders = controller.getSnapshot().folders;
    vi.mocked(folderService.reorderFolders).mockRejectedValueOnce(new Error('Cycle detected'));
    expect(await controller.reorderFolder('f1', 'f2', ['f1'])).toBe(false);
    expect(controller.getSnapshot().error).toBe('Cycle detected');
    expect(controller.getSnapshot().folders).toEqual(beforeFolders);
  });
});

describe('#29 Folder Scope in the Workflow list and a choice that is gone', () => {
  const makeFolder = (id: string, parentId: string | null): ManagedFolder => ({
    id,
    name: id,
    parentId,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  });
  const makeWf = (
    id: string,
    opts: { active?: boolean; isArchived?: boolean; tags?: string[] } = {},
  ): WorkflowSummary => ({
    id,
    name: `${id} name`,
    active: opts.active ?? false,
    isArchived: opts.isArchived ?? false,
    updatedAt: '2026-12-17T01:00:00Z',
    tags: (opts.tags ?? []).map((name) => ({ id: `t-${name}`, name })),
  });
  const opsGroup: SmartGroup = {
    id: 'sg-ops',
    name: 'Ops',
    icon: null,
    rule: { status: 'any', tagsAny: ['ops'] },
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  };
  const fixture = () => ({
    folders: [makeFolder('f-parent', null), makeFolder('f-child', 'f-parent'), makeFolder('f-other', null)],
    workflows: [
      makeWf('w-parent', { active: true }),
      makeWf('w-child'),
      makeWf('w-child-arch', { isArchived: true }),
      makeWf('w-loose', { active: true, tags: ['ops'] }),
      makeWf('w-loose-arch', { isArchived: true, tags: ['ops'] }),
      makeWf('w-other', { tags: ['ops'] }),
    ],
    assignments: [
      { workflowId: 'w-parent', folderId: 'f-parent', assignedAt: '' },
      { workflowId: 'w-child', folderId: 'f-child', assignedAt: '' },
      { workflowId: 'w-child-arch', folderId: 'f-child', assignedAt: '' },
      { workflowId: 'w-other', folderId: 'f-other', assignedAt: '' },
    ],
    smartGroups: [opsGroup],
  });
  const ids = (c: CommandHubController) =>
    c.getSnapshot().visibleWorkflows.map((w) => w.id).sort();

  it('shows the same Workflow list as before for every choice, with and without search and Archived', async () => {
    const { controller } = createHarness(fixture());
    await controller.refreshData();

    const cases: Array<[ActiveFolderView, string[], string[]]> = [
      // [choice, Archived off, Archived on]
      [{ kind: 'all' }, ['w-child', 'w-loose', 'w-other', 'w-parent'],
        ['w-child', 'w-child-arch', 'w-loose', 'w-loose-arch', 'w-other', 'w-parent']],
      [{ kind: 'unassigned' }, ['w-loose'], ['w-loose', 'w-loose-arch']],
      [{ kind: 'folder', folderId: 'f-parent' }, ['w-child', 'w-parent'], ['w-child', 'w-child-arch', 'w-parent']],
      [{ kind: 'smart-group', groupId: 'builtin:published' }, ['w-loose', 'w-parent'], ['w-loose', 'w-parent']],
      [{ kind: 'smart-group', groupId: 'builtin:drafts' }, ['w-child', 'w-other'], ['w-child', 'w-other']],
      [{ kind: 'smart-group', groupId: 'builtin:archived' }, ['w-child-arch', 'w-loose-arch'], ['w-child-arch', 'w-loose-arch']],
      [{ kind: 'smart-group', groupId: 'sg-ops' }, ['w-loose', 'w-other'], ['w-loose', 'w-loose-arch', 'w-other']],
    ];

    for (const [view, archivedOff, archivedOn] of cases) {
      controller.setActiveView(view);
      expect(controller.getSnapshot().prefs.showArchived).toBe(false);
      expect(ids(controller)).toEqual(archivedOff);
      controller.toggleShowArchived();
      expect(ids(controller)).toEqual(archivedOn);
      // Search narrows the list after the scope and never widens it.
      controller.setSearchQuery('arch');
      expect(ids(controller)).toEqual(archivedOn.filter((id) => id.includes('arch')));
      controller.setSearchQuery('');
      controller.toggleShowArchived();
      expect(controller.getSnapshot().activeView).toEqual(view);
    }
  });

  it('goes back to all workflows when a refresh no longer has the picked folder', async () => {
    const h = createHarness(fixture());
    await h.controller.refreshData();
    h.controller.setActiveView({ kind: 'folder', folderId: 'f-parent' });
    expect(ids(h.controller)).toEqual(['w-child', 'w-parent']);

    await h.folderService.deleteFolder('f-parent'); // a colleague deletes it
    await h.controller.refreshData();

    const snap = h.controller.getSnapshot();
    expect(snap.activeView).toEqual({ kind: 'all' });
    expect(snap.viewTitle).toBe('All Workflows');
    expect(ids(h.controller)).toEqual(['w-child', 'w-loose', 'w-other', 'w-parent']);
  });

  it('goes back to all workflows when a refresh no longer has the picked Smart Group', async () => {
    const h = createHarness(fixture());
    await h.controller.refreshData();
    h.controller.setActiveView({ kind: 'smart-group', groupId: 'sg-ops' });
    expect(ids(h.controller)).toEqual(['w-loose', 'w-other']);

    await h.folderService.deleteSmartGroup('sg-ops'); // a colleague deletes it
    await h.controller.refreshData();

    const snap = h.controller.getSnapshot();
    expect(snap.activeView).toEqual({ kind: 'all' });
    expect(snap.viewTitle).toBe('All Workflows');
    expect(snap.activeSmartGroup).toBeUndefined();
  });

  it('keeps a choice that still exists, built-ins included, and keeps it when a refresh fails', async () => {
    const h = createHarness(fixture());
    await h.controller.refreshData();

    h.controller.setActiveView({ kind: 'smart-group', groupId: 'builtin:archived' });
    await h.controller.refreshData();
    expect(h.controller.getSnapshot().activeView).toEqual({ kind: 'smart-group', groupId: 'builtin:archived' });

    h.controller.setActiveView({ kind: 'folder', folderId: 'f-child' });
    await h.controller.refreshData();
    expect(h.controller.getSnapshot().activeView).toEqual({ kind: 'folder', folderId: 'f-child' });

    vi.mocked(h.folderService.bootstrap).mockRejectedValueOnce(new Error('Folder Service is down'));
    await h.controller.refreshData();
    expect(h.controller.getSnapshot().loadError).toBe('Folder Service is down');
    expect(h.controller.getSnapshot().activeView).toEqual({ kind: 'folder', folderId: 'f-child' });
  });
});
