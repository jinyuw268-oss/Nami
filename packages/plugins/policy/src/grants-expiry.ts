// Mandate expires with termination of mandate (Section 6.3: mandate completed / cancelled Time
// Write grant.revoked (reason: task_ended- It's a mistake. Stop and wait until you're done.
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
  // Insulated unscruted partition: on envelope root and task Same thing as the mission.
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
    // The extrapolation of the root end-of-mission event is set, and the queue is cancelled; failure to write may be the result of a departure elsewhere.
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
