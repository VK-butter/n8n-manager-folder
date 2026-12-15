import { z } from 'zod';

export const MAX_FOLDER_DEPTH = 10;

export const folderNameSchema = z
  .string()
  .trim()
  .min(1, 'Folder name is required')
  .max(120, 'Folder name must be at most 120 characters');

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
  targetType: z.enum(['folder', 'workflow']),
  targetId: z.string().min(1),
});

export const reorderPinsSchema = z.object({
  orderedIds: z.array(z.string().min(1)).max(500),
});

export const smartGroupRuleSchema = z
  .object({
    status: z.enum(['any', 'published', 'draft', 'archived']).default('any'),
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

export type CreateFolderInput = z.infer<typeof createFolderSchema>;
export type UpdateFolderInput = z.infer<typeof updateFolderSchema>;
export type BulkAssignInput = z.infer<typeof bulkAssignSchema>;
export type CreatePinInput = z.infer<typeof createPinSchema>;
export type CreateSmartGroupInput = z.infer<typeof createSmartGroupSchema>;
export type UpdateSmartGroupInput = z.infer<typeof updateSmartGroupSchema>;
