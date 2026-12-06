// 预算（05 第 8.5 节）：根任务因预算暂停就问你（kind budget、规则 budget、类别 internal，cause 指向 task.paused）
// 你没理它、直接在任务视图里继续或停止，它作废（superseded）。两个实例都看到也只问一次：写入前提是这个根任务没有在等的预算请求。
// 阶段 1 只写到 approval.resolved；以你的身份改预算、继续任务在阶段 6 接。
import type { ApprovalRequest, EventEnvelope, TaskId, TaskPausedData, TaskResumedData, TaskStoppedData } from '@product/protocol';
import { draft, isGuardRejection, SYSTEM, type Core } from './core.js';
import { groupKey } from './pure/request.js';
import { isWaiting, type PolicyWorld } from './state.js';

const openFor = (world: PolicyWorld, root: TaskId) => Object.values(world.approvals)
  .filter((a) => a.request.kind === 'budget' && a.request.rootTaskId === root && isWaiting(a));

function budgetRequest(core: Core, root: TaskId): ApprovalRequest {
  return {
    approvalId: core.deps.ids.next('apr'), kind: 'budget', rootTaskId: root, subject: { kind: 'budget' },
    // 事实栏（已花、上限、币种）要 03 的 BudgetState，推算里还没有，先空着
    action: { summary: '预算到上限，任务已暂停', category: 'internal', target: { kind: 'none' }, items: [], facts: [] },
    consequence: { text: '任务停在这里，等你提高上限、不设上限继续，或保持暂停', reversible: 'yes' },
    rule: 'budget', options: { answers: ['raise_budget', 'unlimited_budget', 'keep_paused'], scopes: [], objects: [] },
    route: 'user', group: groupKey(root, 'internal', { kind: 'none' }),
  };
}

function expected(error: unknown): void {
  // 预期失败：另一个实例或你先写进去了；别的错是程序缺陷，照抛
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
      // 不等：看到暂停就排进串行队列去写；写不进去只可能是别处先问了
      if (data.reason === 'budget') void core.serial(() => ask(core, event, data.taskId)).catch(expected);
    } else if (event.type === 'task.resumed' || event.type === 'task.stopped') {
      const data = event.data as TaskResumedData | TaskStoppedData;
      // 不等：同上，作废排进串行队列
      void core.serial(() => supersede(core, event, data.taskId)).catch(expected);
    }
  });
}
