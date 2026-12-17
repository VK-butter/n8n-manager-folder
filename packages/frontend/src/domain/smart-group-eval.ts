import type { SmartGroup, SmartGroupRule } from '@n8n-fm/shared';
import type { WorkflowSummary } from './workflows.js';

export const BUILTIN_SMART_GROUPS: readonly SmartGroup[] = [
  {
    id: 'builtin:published',
    name: 'Published',
    icon: 'play',
    rule: { status: 'published' },
    sortOrder: 0,
    createdAt: '1970-01-01T00:00:00.000Z',
    updatedAt: '1970-01-01T00:00:00.000Z',
    isBuiltin: true,
  },
  {
    id: 'builtin:drafts',
    name: 'Drafts',
    icon: 'file',
    rule: { status: 'draft' },
    sortOrder: 1,
    createdAt: '1970-01-01T00:00:00.000Z',
    updatedAt: '1970-01-01T00:00:00.000Z',
    isBuiltin: true,
  },
  {
    id: 'builtin:archived',
    name: 'Archived',
    icon: 'archive',
    rule: { status: 'archived' },
    sortOrder: 2,
    createdAt: '1970-01-01T00:00:00.000Z',
    updatedAt: '1970-01-01T00:00:00.000Z',
    isBuiltin: true,
  },
];

export function evaluateSmartGroup(
  rule: SmartGroupRule,
  workflow: Pick<WorkflowSummary, 'name' | 'active' | 'isArchived' | 'tags'>,
): boolean {
  switch (rule.status) {
    case 'published':
      if (!workflow.active || workflow.isArchived) return false;
      break;
    case 'draft':
      if (workflow.active || workflow.isArchived) return false;
      break;
    case 'archived':
      if (!workflow.isArchived) return false;
      break;
    case 'any':
    default:
      break;
  }

  const tagNames = new Set(workflow.tags.map((t) => t.name.toLowerCase()));

  if (rule.tagsAny && rule.tagsAny.length > 0) {
    const hasAny = rule.tagsAny.some((t) => tagNames.has(t.trim().toLowerCase()));
    if (!hasAny) return false;
  }

  if (rule.tagsAll && rule.tagsAll.length > 0) {
    const hasAll = rule.tagsAll.every((t) => tagNames.has(t.trim().toLowerCase()));
    if (!hasAll) return false;
  }

  if (rule.tagsNone && rule.tagsNone.length > 0) {
    const hasForbidden = rule.tagsNone.some((t) => tagNames.has(t.trim().toLowerCase()));
    if (hasForbidden) return false;
  }

  if (rule.namePrefix && rule.namePrefix.length > 0) {
    if (!workflow.name.toLowerCase().startsWith(rule.namePrefix.toLowerCase())) {
      return false;
    }
  }

  if (rule.nameContains && rule.nameContains.length > 0) {
    if (!workflow.name.toLowerCase().includes(rule.nameContains.toLowerCase())) {
      return false;
    }
  }

  if (rule.nameRegex && rule.nameRegex.length > 0) {
    try {
      const re = new RegExp(rule.nameRegex, 'i');
      if (!re.test(workflow.name)) return false;
    } catch {
      return false;
    }
  }

  return true;
}

export function deriveWorkflowPrefillFromRule(rule: SmartGroupRule): {
  namePrefix: string;
  tagNames: string[];
} {
  const namePrefix = rule.namePrefix?.trim() ?? '';
  const tags = new Set<string>();
  for (const t of rule.tagsAll ?? []) {
    if (t.trim()) tags.add(t.trim());
  }
  if (tags.size === 0 && rule.tagsAny && rule.tagsAny.length > 0 && rule.tagsAny[0]?.trim()) {
    tags.add(rule.tagsAny[0].trim());
  }
  return { namePrefix, tagNames: Array.from(tags) };
}
