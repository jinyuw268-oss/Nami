// 根任务现在处在哪一步、等不等你选（07 第 8.1、8.4、12.2 节）。纯函数，不读时钟。
// 重启时进行中的根任务被暂停（task.paused，reason 为 interrupted，01 第 9.1 节），等你选“继续”或“停止”；
// 停止整个任务写的是 task.cancelled（04b 第 10 节，原因 stopped_root），是“已取消”；task.stopped 是另一种“已停下（等你处理）”，不混。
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

/** 还能停的：进行中、已中断、已暂停（07 第 8.4 节“停止整个任务”）。 */
export function canStop(phase: RootPhase): boolean {
  return phase === 'running' || phase === 'interrupted' || phase === 'paused';
}

/** “等你处理”里的已中断（07 第 8.1 节 InboxItem 的 interrupted）：被重启中断、还没选的根任务，按创建先后排。 */
export function interruptedRoots(world: WorldState): TaskState[] {
  return Object.values(world.tasks)
    .filter((task) => task.parentId === null && rootPhase(task) === 'interrupted')
    .sort((a, b) => a.seq - b.seq);
}
