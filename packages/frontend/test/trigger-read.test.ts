import { describe, expect, it, vi } from 'vitest';
import type { WorkflowSummary } from '../src/domain/workflows.js';
import type { WorkflowTriggers } from '../src/host/n8n-client.js';
import { createTriggerRead } from '../src/hub/trigger-read.js';

/** Every refresh of the shared data makes a new list. */
const refreshed = (): WorkflowSummary[] => [
  { id: 'a', name: 'A', active: true, isArchived: false, updatedAt: '2026-01-01T00:00:00.000Z', tags: [] },
];
const answer = (versionId: string): WorkflowTriggers[] => [{ workflowId: 'a', versionId, published: true, nodes: [] }];

describe('the read of the triggers that the tabs share', () => {
  it('is one request per refresh, for tabs that ask together and for one that comes later', async () => {
    const list = vi.fn(async () => answer('v1'));
    const read = createTriggerRead(list);
    const workflows = refreshed();
    const [first, second] = await Promise.all([read(workflows), read(workflows)]);
    const later = await read(workflows);
    expect(list).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(later).toBe(first);
  });

  it('reads again after the next refresh', async () => {
    const list = vi.fn().mockResolvedValueOnce(answer('v1')).mockResolvedValueOnce(answer('v2'));
    const read = createTriggerRead(list);
    await read(refreshed());
    expect((await read(refreshed()))[0]!.versionId).toBe('v2');
  });

  it('tells every tab about a failure and does not keep it', async () => {
    const list = vi.fn().mockRejectedValueOnce(new Error('n8n hangs')).mockResolvedValueOnce(answer('v1'));
    const read = createTriggerRead(list);
    const workflows = refreshed();
    const both = await Promise.allSettled([read(workflows), read(workflows)]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect((await read(workflows))[0]!.versionId).toBe('v1');
  });

  it('keeps the newer read when an older one fails late', async () => {
    let failOld!: (err: Error) => void;
    const list = vi
      .fn()
      .mockReturnValueOnce(new Promise((_, reject) => (failOld = reject)))
      .mockResolvedValueOnce(answer('v2'));
    const read = createTriggerRead(list);
    const old = read(refreshed());
    const workflows = refreshed();
    await read(workflows);
    failOld(new Error('n8n hangs'));
    await expect(old).rejects.toThrow('n8n hangs');
    await read(workflows);
    expect(list).toHaveBeenCalledTimes(2);
  });
});
