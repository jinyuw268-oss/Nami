// Budget (05 Section 8.5): Mandates are suspended because of budget suspension (kind budget Rules budget category internal, cause Point task.paused)
// You ignore it, you go straight to the mission view and you stop it. It's useless.superseded Both examples see and ask only once: the inclusion of the premise that the underlying task is not subject to a pending budget request.
// Stage 1 Only approval.resolved; re-budget as you, continue the mission at phase 6.
import type { ApprovalRequest, EventEnvelope, TaskId, TaskPausedData, TaskResumedData, TaskStoppedData } from '@product/protocol';
import { draft, isGuardRejection, SYSTEM, type Core } from './core.js';
import { groupKey } from './pure/request.js';
import { isWaiting, type PolicyWorld } from './state.js';

const openFor = (world: PolicyWorld, root: TaskId) => Object.values(world.approvals)
  .filter((a) => a.request.kind === 'budget' && a.request.rootTaskId === root && isWaiting(a));

function budgetRequest(core: Core, root: TaskId): ApprovalRequest {
  return {
    approvalId: core.deps.ids.next('apr'), kind: 'budget', rootTaskId: root, subject: { kind: 'budget' },
    // Factual bar (expended, capped, currency) for 03 BudgetState It's not in the calculations yet. It's empty.
    action: { summary: '预算到上限，任务已暂停', category: 'internal', target: { kind: 'none' }, items: [], facts: [] },
    consequence: { text: '任务停在这里，等你提高上限、不设上限继续，或保持暂停', reversible: 'yes' },
    rule: 'budget', options: { answers: ['raise_budget', 'unlimited_budget', 'keep_paused'], scopes: [], objects: [] },
    route: 'user', group: groupKey(root, 'internal', { kind: 'none' }),
  };
}

function expected(error: unknown): void {
  // Expected failure: another example or you wrote it in first; the other mistake was a procedural defect, and then you left it behind.
  if (!isGuardRejection(error)) throw error;
}

async function ask(core: Core, paused: EventEnvelope, root: TaskId): Promise<void> {
  if (openFor(core.world(), root).length > 0) return;
  const request = budgetRequest(core, root);
  await core.append([{ ...draft('approval.requested', request, SYSTEM, { rootTaskId: root }, request.approvalId), cause: paused.seq }], {
    guard: (world) => (openFor(world, root).length === 0 ? true : { reject: '这个根任务已经在问预算了' }),
  });
}

async function supersede(core: Core, by: EventEnvelope, root: TaskId): Promise<void> {
  for (const a of openFor(core.world(), root)) {
    await core.append([{
      ...draft('approval.resolved', { approvalId: a.approvalId, decision: 'aborted', by: 'system', abortReason: 'superseded' }, SYSTEM, { rootTaskId: root }, a.approvalId),
      cause: by.seq,
    }], {
      guard: (world) => {
        const now = world.approvals[a.approvalId];
        return now !== undefined && isWaiting(now) ? true : { reject: '这条预算请求已经处理过' };
      },
    });
  }
}

export function watchBudget(core: Core): void {
  core.watchers.push((event) => {
    if (event.type === 'task.paused') {
      const data = event.data as TaskPausedData;
      // Not to be: Line up when you see pause; it's probably just a question from somewhere else.
      if (data.reason === 'budget') void core.serial(() => ask(core, event, data.taskId)).catch(expected);
    } else if (event.type === 'task.resumed' || event.type === 'task.stopped') {
      const data = event.data as TaskResumedData | TaskStoppedData;
      // Different: Idem, scrap in line
      void core.serial(() => supersede(core, event, data.taskId)).catch(expected);
    }
  });
}
