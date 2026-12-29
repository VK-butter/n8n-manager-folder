import type { WorkflowSummary } from '../domain/workflows.js';
import type { WorkflowTriggers } from '../host/n8n-client.js';

/** The triggers as n8n sent them. Every tab gets the same answer, so a tab that changes something does so in a copy. */
export type TriggerRead = (workflows: WorkflowSummary[]) => Promise<readonly Readonly<WorkflowTriggers>[]>;

/**
 * One read of the triggers per refresh of the shared data, for all tabs: it is the most expensive request that we make.
 * Every refresh makes a new list of workflows, so the same list means the same refresh.
 */
export function createTriggerRead(listTriggers: TriggerRead): TriggerRead {
  let last: { workflows: WorkflowSummary[]; answer: ReturnType<TriggerRead> } | null = null;
  return (workflows) => {
    if (last?.workflows === workflows) return last.answer;
    const mine = { workflows, answer: listTriggers(workflows) };
    last = mine;
    mine.answer.catch(() => {
      if (last === mine) last = null; // the next tab that asks tries again
    });
    return mine.answer;
  };
}
