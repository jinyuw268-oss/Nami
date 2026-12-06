// 本次任务内授权随根任务结束失效（05 第 6.3 节）：根任务 completed / cancelled 时
// 写 grant.revoked（reason: task_ended）；出错、停下等你处理时不失效。
import type { EventEnvelope, TaskId } from '@product/protocol';
import { draft, isGuardRejection, SYSTEM, type Core } from './core.js';
import type { PolicyWorld } from './state.js';

const END: ReadonlySet<string> = new Set(['task.completed', 'task.cancelled']);

function endedRoot(event: EventEnvelope, world: PolicyWorld): TaskId | undefined {
  if (!END.has(event.type)) return undefined;
  const taskId = (event.data as { taskId?: TaskId }).taskId;
  if (taskId === undefined) return undefined;
  const task = world.tasks?.[taskId];
  if (task !== undefined) {
    if (task.parentId !== null) return undefined;
    return task.rootTaskId;
  }
  // 推算还没任务分区时：信封上的 root 与 task 相同才当根任务
  const root = event.scope.rootTaskId;
  if (root !== undefined && root !== taskId) return undefined;
  return root ?? taskId;
}

export function watchTaskGrants(core: Core): void {
  core.watchers.push((event: EventEnvelope) => {
    const rootTaskId = endedRoot(event, core.world());
    if (rootTaskId === undefined) return;
    const hit = Object.values(core.world().grants).filter(
      (g) => g.status.value === 'active' && g.scope === 'task' && g.rootTaskId === rootTaskId,
    );
    if (hit.length === 0) return;
    // 不等：根任务结束事件的推算已落定，撤销进串行队列写；写不进去只可能是别处先撤了
    void core.serial(async () => {
      const still = Object.values(core.world().grants).filter(
        (g) => g.status.value === 'active' && g.scope === 'task' && g.rootTaskId === rootTaskId,
      );
      if (still.length === 0) return;
      await core.append(still.map((g) => draft('grant.revoked', { grantId: g.grantId, reason: 'task_ended' }, SYSTEM, {})));
    }).catch((error: unknown) => {
      if (!isGuardRejection(error)) throw error;
    });
  });
}
