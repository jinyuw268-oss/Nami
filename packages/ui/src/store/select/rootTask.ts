// The root task is now at the top of the line, and it's not waiting for your choice. Pure function, not reading the clock.
// Root tasks in progress on restart are suspended (task.paused, reason Yes interrupted Section 9.1) when you choose "continue" or "stop";
// Stop the whole mission.task.cancelled (04b Section 10, Reason stopped_root) is "cancelled"; task.stopped It's another "stop" and not a "go."
import type { TaskState, WorldState } from '@product/projection';

export type RootPhase = 'running' | 'interrupted' | 'paused' | 'completed' | 'failed' | 'stopped' | 'cancelled';

export function rootPhase(task: TaskState): RootPhase {
  switch (task.status.value) {
    case 'completed': return 'completed';
    case 'failed': return 'failed';
    case 'stopped': return 'stopped';
    case 'cancelled': return 'cancelled';
    case 'paused': return task.root?.paused.value === 'interrupted' ? 'interrupted' : 'paused';
    default: return 'running';
  }
}

/** Still possible: ongoing, interrupted, suspended (07 Section 8.4 "Closure of the whole mission").*/
export function canStop(phase: RootPhase): boolean {
  return phase === 'running' || phase === 'interrupted' || phase === 'paused';
}

/** "When you're done with" has been interrupted.InboxItem It's...interrupted Reactivated, unselected root tasks, in order of creation.*/
export function interruptedRoots(world: WorldState): TaskState[] {
  return Object.values(world.tasks)
    .filter((task) => task.parentId === null && rootPhase(task) === 'interrupted')
    .sort((a, b) => a.seq - b.seq);
}
