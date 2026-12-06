// 最近用过的工作文件夹（07 第 5.4 节，N-14）：来自 WorldState.usedWorkspaces（B 的推算），最近用的在前；
// 新任务输入框默认选最近一个，手机上只能从这里面选（13.6）。
import type { WorldState } from '@product/projection';

/** 最近用的在前；同一时刻用的按路径排，结果不随对象键的顺序变。 */
export function recentWorkspaces(world: WorldState, limit = 8): string[] {
  return Object.values(world.usedWorkspaces)
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((used) => used.path);
}
