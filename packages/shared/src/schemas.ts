import { z } from 'zod';

export const MAX_FOLDER_DEPTH = 10;

/** How long a deleted Managed Folder can be restored. */
export const TRASH_DAYS = 30;

const folderNameSchema = z
  .string()
  .trim()
  .min(1, 'Folder name is required')
  .max(120, 'Folder name must be at most 120 characters');

export const pinTargetTypeSchema = z.enum(['folder', 'workflow']);

export const smartGroupStatusFilterSchema = z.enum(['any', 'published', 'draft', 'archived']);

export const createFolderSchema = z.object({
  name: folderNameSchema,
  parentId: z.string().min(1).nullable().optional().default(null),
  sortOrder: z.number().int().min(0).optional().default(0),
});

export const updateFolderSchema = z
  .object({
    name: folderNameSchema.optional(),
    parentId: z.string().min(1).nullable().optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine((v) => v.name !== undefined || v.parentId !== undefined || v.sortOrder !== undefined, {
    message: 'At least one field must be provided',
  });

export const reorderFoldersSchema = z
  .object({
    folderId: z.string().min(1),
    targetParentId: z.string().min(1).nullable(),
    orderedSiblingIds: z.array(z.string().min(1)).min(1).max(1000),
  })
  .refine((v) => new Set(v.orderedSiblingIds).size === v.orderedSiblingIds.length, {
    message: 'orderedSiblingIds must not contain duplicates',
  })
  .refine((v) => v.orderedSiblingIds.includes(v.folderId), {
    message: 'orderedSiblingIds must include folderId',
  });

export const assignWorkflowSchema = z.object({
  folderId: z.string().min(1).nullable(),
});

export const bulkAssignSchema = z.object({
  workflowIds: z.array(z.string().min(1)).min(1).max(500),
  folderId: z.string().min(1).nullable(),
});

export const reconcileAssignmentsSchema = z.object({
  candidateWorkflowIds: z.array(z.string().min(1)).max(1000).optional(),
  dryRun: z.boolean().optional().default(false),
});

export const createPinSchema = z.object({
  targetType: pinTargetTypeSchema,
  targetId: z.string().min(1),
});

export const reorderPinsSchema = z.object({
  orderedIds: z.array(z.string().min(1)).max(500),
});

export const smartGroupRuleSchema = z
  .object({
    status: smartGroupStatusFilterSchema.default('any'),
    tagsAny: z.array(z.string().trim().min(1)).max(50).optional(),
    tagsAll: z.array(z.string().trim().min(1)).max(50).optional(),
    tagsNone: z.array(z.string().trim().min(1)).max(50).optional(),
    namePrefix: z.string().max(100).optional(),
    nameContains: z.string().max(100).optional(),
    nameRegex: z
      .string()
      .max(120)
      .optional()
      .refine((pattern) => {
        if (!pattern) return true;
        try {
          new RegExp(pattern);
          return true;
        } catch {
          return false;
        }
      }, 'Invalid regular expression'),
  })
  .strict();

export const createSmartGroupSchema = z.object({
  name: z.string().trim().min(1).max(120),
  icon: z.string().trim().max(32).nullable().optional().default(null),
  rule: smartGroupRuleSchema,
  sortOrder: z.number().int().min(0).optional().default(0),
});

export const updateSmartGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    icon: z.string().trim().max(32).nullable().optional(),
    rule: smartGroupRuleSchema.optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.icon !== undefined ||
      v.rule !== undefined ||
      v.sortOrder !== undefined,
    { message: 'At least one field must be provided' }
  );

export type PinTargetType = z.infer<typeof pinTargetTypeSchema>;
export type SmartGroupStatusFilter = z.infer<typeof smartGroupStatusFilterSchema>;
export type SmartGroupRule = z.infer<typeof smartGroupRuleSchema>;

export type CreateFolderInput = z.input<typeof createFolderSchema>;
export type UpdateFolderInput = z.input<typeof updateFolderSchema>;
export type ReorderFoldersInput = z.input<typeof reorderFoldersSchema>;
export type BulkAssignInput = z.input<typeof bulkAssignSchema>;
export type CreatePinInput = z.input<typeof createPinSchema>;
export type CreateSmartGroupInput = z.input<typeof createSmartGroupSchema>;
export type UpdateSmartGroupInput = z.input<typeof updateSmartGroupSchema>;
