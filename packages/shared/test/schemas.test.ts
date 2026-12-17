import { describe, expect, it } from 'vitest';
import {
  assignWorkflowSchema,
  bulkAssignSchema,
  createFolderSchema,
  createPinSchema,
  createSmartGroupSchema,
  reconcileAssignmentsSchema,
  reorderFoldersSchema,
  reorderPinsSchema,
  smartGroupRuleSchema,
  updateFolderSchema,
  updateSmartGroupSchema,
  type CreateFolderInput,
  type CreateSmartGroupInput,
  type ReorderFoldersInput,
} from '../src/schemas.js';

describe('shared wire schemas', () => {
  it('applies defaults and trims folder names while allowing optional z.input fields', () => {
    const input: CreateFolderInput = { name: '  Production  ' };
    expect(createFolderSchema.parse(input)).toEqual({
      name: 'Production',
      parentId: null,
      sortOrder: 0,
    });
    expect(createFolderSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(createFolderSchema.safeParse({ name: 'a'.repeat(121) }).success).toBe(false);
  });

  it('requires at least one field on update schemas', () => {
    expect(updateFolderSchema.safeParse({}).success).toBe(false);
    expect(updateFolderSchema.safeParse({ name: 'Renamed' }).success).toBe(true);

    expect(updateSmartGroupSchema.safeParse({}).success).toBe(false);
    expect(updateSmartGroupSchema.safeParse({ sortOrder: 2 }).success).toBe(true);
  });

  it('validates assignment, reconcile, and pin schemas', () => {
    expect(assignWorkflowSchema.parse({ folderId: null })).toEqual({ folderId: null });
    expect(bulkAssignSchema.safeParse({ workflowIds: [], folderId: null }).success).toBe(false);
    expect(reconcileAssignmentsSchema.parse({})).toEqual({ dryRun: false });
    expect(createPinSchema.safeParse({ targetType: 'folder', targetId: 'f1' }).success).toBe(true);
    expect(createPinSchema.safeParse({ targetType: 'other', targetId: 'f1' }).success).toBe(false);
    expect(reorderPinsSchema.safeParse({ orderedIds: ['p1', 'p2'] }).success).toBe(true);
  });

  it('validates strict smart group rules, regex syntax, and createSmartGroup defaults', () => {
    expect(smartGroupRuleSchema.safeParse({ status: 'any', unknownKey: true }).success).toBe(false);
    expect(smartGroupRuleSchema.safeParse({ status: 'any', nameRegex: '[broken(' }).success).toBe(false);

    const sgInput: CreateSmartGroupInput = {
      name: '  ETL  ',
      rule: { status: 'published', namePrefix: 'etl__' },
    };
    expect(createSmartGroupSchema.parse(sgInput)).toEqual({
      name: 'ETL',
      icon: null,
      rule: { status: 'published', namePrefix: 'etl__' },
      sortOrder: 0,
    });
  });

  it('validates reorderFoldersSchema including duplicates and folderId membership', () => {
    const validRoot: ReorderFoldersInput = {
      folderId: 'f2',
      targetParentId: null,
      orderedSiblingIds: ['f2', 'f1'],
    };
    expect(reorderFoldersSchema.parse(validRoot)).toEqual(validRoot);

    const validNested: ReorderFoldersInput = {
      folderId: 'f3',
      targetParentId: 'f1',
      orderedSiblingIds: ['f3'],
    };
    expect(reorderFoldersSchema.parse(validNested)).toEqual(validNested);

    // Rejects duplicate sibling IDs
    expect(
      reorderFoldersSchema.safeParse({
        folderId: 'f1',
        targetParentId: null,
        orderedSiblingIds: ['f1', 'f1'],
      }).success
    ).toBe(false);

    // Rejects missing folderId in orderedSiblingIds
    expect(
      reorderFoldersSchema.safeParse({
        folderId: 'f2',
        targetParentId: null,
        orderedSiblingIds: ['f1', 'f3'],
      }).success
    ).toBe(false);

    // Rejects empty orderedSiblingIds or empty ID strings
    expect(
      reorderFoldersSchema.safeParse({
        folderId: 'f1',
        targetParentId: null,
        orderedSiblingIds: [],
      }).success
    ).toBe(false);
    expect(
      reorderFoldersSchema.safeParse({
        folderId: '',
        targetParentId: null,
        orderedSiblingIds: [''],
      }).success
    ).toBe(false);
  });
});
