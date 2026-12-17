import { describe, expect, it } from 'vitest';
import { smartGroupRuleSchema } from '@n8n-fm/shared';
import {
  BUILTIN_SMART_GROUPS,
  deriveWorkflowPrefillFromRule,
  evaluateSmartGroup,
} from '../src/domain/smart-group-eval.js';

const sampleWorkflows = [
  {
    id: 'w1',
    name: 'etl__sync_orders',
    active: true,
    isArchived: false,
    tags: [
      { id: 't1', name: 'env:prod' },
      { id: 't2', name: 'area:etl' },
    ],
  },
  {
    id: 'w2',
    name: 'lib__http_retry',
    active: false,
    isArchived: false,
    tags: [{ id: 't3', name: 'shared' }],
  },
  {
    id: 'w3',
    name: 'tmp__scratch_test',
    active: false,
    isArchived: true,
    tags: [{ id: 't4', name: 'temp' }],
  },
];

describe('evaluateSmartGroup', () => {
  it('evaluates built-in Published, Drafts, and Archived presets accurately', () => {
    const published = BUILTIN_SMART_GROUPS.find((g) => g.id === 'builtin:published')!;
    const drafts = BUILTIN_SMART_GROUPS.find((g) => g.id === 'builtin:drafts')!;
    const archived = BUILTIN_SMART_GROUPS.find((g) => g.id === 'builtin:archived')!;

    expect(sampleWorkflows.filter((w) => evaluateSmartGroup(published.rule, w)).map((w) => w.id)).toEqual(['w1']);
    expect(sampleWorkflows.filter((w) => evaluateSmartGroup(drafts.rule, w)).map((w) => w.id)).toEqual(['w2']);
    expect(sampleWorkflows.filter((w) => evaluateSmartGroup(archived.rule, w)).map((w) => w.id)).toEqual(['w3']);
  });

  it('evaluates combined prefix, tag, and regex rules safely', () => {
    const matched = sampleWorkflows.filter((w) =>
      evaluateSmartGroup(
        {
          status: 'any',
          namePrefix: 'etl__',
          tagsAll: ['ENV:PROD', 'area:etl'],
          tagsNone: ['temp'],
          nameRegex: 'orders$',
        },
        w,
      ),
    );
    expect(matched.map((w) => w.id)).toEqual(['w1']);

    // Invalid regex safely evaluates to false without throwing
    expect(
      evaluateSmartGroup({ status: 'any', nameRegex: '[invalid(' }, sampleWorkflows[0]),
    ).toBe(false);
    expect(smartGroupRuleSchema.safeParse({ status: 'any', nameRegex: '[invalid(' }).success).toBe(
      false,
    );
  });

  it('derives deterministic pre-fill prefix and tags for + New Workflow', () => {
    expect(
      deriveWorkflowPrefillFromRule({
        status: 'any',
        namePrefix: 'lib__',
        tagsAll: ['shared', 'core'],
      }),
    ).toEqual({ namePrefix: 'lib__', tagNames: ['shared', 'core'] });

    expect(
      deriveWorkflowPrefillFromRule({
        status: 'published',
        tagsAny: ['env:prod', 'env:staging'],
      }),
    ).toEqual({ namePrefix: '', tagNames: ['env:prod'] });
  });
});
