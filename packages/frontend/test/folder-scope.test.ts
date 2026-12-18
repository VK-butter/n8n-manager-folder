import { describe, expect, it } from 'vitest';
import type { ManagedFolder, SmartGroup, WorkflowAssignment } from '@n8n-fm/shared';
import {
  folderScopeFilter,
  resolveFolderScope,
  type FolderScopeData,
} from '../src/domain/folder-scope.js';
import type { WorkflowSummary } from '../src/domain/workflows.js';
import type { ActiveFolderView } from '../src/host/prefs.js';

const folder = (id: string, parentId: string | null): ManagedFolder => ({
  id,
  name: id,
  parentId,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
});

const wf = (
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

const assign = (workflowId: string, folderId: string): WorkflowAssignment => ({
  workflowId,
  folderId,
  assignedAt: '',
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

const workflows: WorkflowSummary[] = [
  wf('w-parent', { active: true }),
  wf('w-child'),
  wf('w-child-arch', { isArchived: true }),
  wf('w-loose', { active: true, tags: ['ops'] }),
  wf('w-loose-arch', { isArchived: true, tags: ['ops'] }),
  wf('w-other', { tags: ['ops'] }),
];

const data: FolderScopeData = {
  folders: [folder('f-parent', null), folder('f-child', 'f-parent'), folder('f-other', null)],
  assignments: [
    assign('w-parent', 'f-parent'),
    assign('w-child', 'f-child'),
    assign('w-child-arch', 'f-child'),
    assign('w-other', 'f-other'),
  ],
  smartGroups: [opsGroup],
};

const inScope = (scope: ActiveFolderView, d: FolderScopeData = data): string[] =>
  workflows.filter(folderScopeFilter(scope, d)).map((w) => w.id).sort();

describe('Folder Scope rule (#29)', () => {
  it('covers all workflows, Unassigned, a Managed Folder with its subfolders and Smart Groups', () => {
    expect(inScope({ kind: 'all' })).toEqual(workflows.map((w) => w.id).sort());
    expect(inScope({ kind: 'unassigned' })).toEqual(['w-loose', 'w-loose-arch']);
    expect(inScope({ kind: 'folder', folderId: 'f-parent' })).toEqual([
      'w-child',
      'w-child-arch',
      'w-parent',
    ]);
    expect(inScope({ kind: 'folder', folderId: 'f-child' })).toEqual(['w-child', 'w-child-arch']);
    expect(inScope({ kind: 'smart-group', groupId: 'builtin:published' })).toEqual([
      'w-loose',
      'w-parent',
    ]);
    expect(inScope({ kind: 'smart-group', groupId: 'builtin:drafts' })).toEqual([
      'w-child',
      'w-other',
    ]);
    expect(inScope({ kind: 'smart-group', groupId: 'builtin:archived' })).toEqual([
      'w-child-arch',
      'w-loose-arch',
    ]);
    expect(inScope({ kind: 'smart-group', groupId: 'sg-ops' })).toEqual([
      'w-loose',
      'w-loose-arch',
      'w-other',
    ]);
  });

  it('keeps a choice that still exists, built-in Smart Groups included', () => {
    const kept: ActiveFolderView[] = [
      { kind: 'all' },
      { kind: 'unassigned' },
      { kind: 'folder', folderId: 'f-child' },
      { kind: 'smart-group', groupId: 'builtin:published' },
      { kind: 'smart-group', groupId: 'builtin:drafts' },
      { kind: 'smart-group', groupId: 'builtin:archived' },
      { kind: 'smart-group', groupId: 'sg-ops' },
    ];
    for (const scope of kept) {
      expect(resolveFolderScope(scope, data)).toBe(scope);
    }
    // Built-ins are known to the rule, so data without custom groups keeps them too.
    const builtin: ActiveFolderView = { kind: 'smart-group', groupId: 'builtin:archived' };
    expect(resolveFolderScope(builtin, { ...data, smartGroups: [] })).toBe(builtin);
  });

  it('goes back to all workflows when the folder or Smart Group is gone', () => {
    const withoutParent: FolderScopeData = {
      ...data,
      folders: data.folders.filter((f) => f.id !== 'f-parent'),
    };
    expect(resolveFolderScope({ kind: 'folder', folderId: 'f-parent' }, withoutParent)).toEqual({
      kind: 'all',
    });
    expect(inScope({ kind: 'folder', folderId: 'f-parent' }, withoutParent)).toEqual(
      inScope({ kind: 'all' }),
    );

    const withoutOps: FolderScopeData = { ...data, smartGroups: [] };
    expect(resolveFolderScope({ kind: 'smart-group', groupId: 'sg-ops' }, withoutOps)).toEqual({
      kind: 'all',
    });
    expect(inScope({ kind: 'smart-group', groupId: 'sg-ops' }, withoutOps)).toEqual(
      inScope({ kind: 'all' }),
    );
  });
});
