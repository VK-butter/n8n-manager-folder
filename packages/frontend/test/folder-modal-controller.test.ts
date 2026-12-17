import { describe, expect, it, vi } from 'vitest';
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
  FolderModalController,
  type FolderServicePort,
  type N8nHostPort,
  type PrefsPort,
} from '../src/domain/folder-modal-controller.js';
import type { WorkflowDependenciesMap } from '../src/domain/relation-graph.js';
import type { N8nTag, WorkflowSummary } from '../src/domain/workflows.js';
import type { ViewPreferences } from '../src/host/prefs.js';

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
    expandedFolderIds: [],
    collapsedSections: [],
    stageMode: 'auto',
    showArchived: false,
    sortBy: 'updatedAt',
    dismissedFallbackVersions: [],
    ...opts?.initialPrefs,
  };

  const prefsStorage: PrefsPort = {
    load: () => ({ ...storedPrefs }),
    save: (next) => {
      storedPrefs = { ...next };
    },
  };

  const folderService: FolderServicePort = {
    bootstrap: vi.fn(async (): Promise<BootstrapResponse> => ({
      user: { id: 'u1' },
      folders: [...folders],
      assignments: [...assignments],
      pins: [...pins],
      smartGroups: [...smartGroups],
    })),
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

  const controller = new FolderModalController({
    folderService,
    n8nHost,
    prefsStorage,
    navigateTo,
    isAuthenticatedPath: () => opts?.authenticated ?? true,
    onModalOpenChange,
  });

  return { controller, folderService, n8nHost, navigateTo, onModalOpenChange };
}

describe('FolderModalController', () => {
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
