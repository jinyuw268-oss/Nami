// 依据面板要列的事件序号（07 第 9.1 节）：每一种打开的对象都能由推算状态得到一组序号。
// 现在接了三种：对话条目、时间线上的一段（entry，自带序号）、任务（status.basis）、完全放开横幅（world.mode.basis）。
// 其余几种（Agent 状态、连线、对话线、动作、计划中的工位、费用）要等对应的显示元素和推算字段出来再接，返回 undefined，面板写“这一类依据还没接”。
import type { Seq } from '@product/protocol';
import type { WorldState } from '@product/projection';
import type { BasisTarget } from '../local.js';

export function basisSeqs(target: BasisTarget, world: WorldState): readonly Seq[] | undefined {
  switch (target.kind) {
    case 'entry': return target.seqs;
    case 'task': return world.tasks[target.taskId]?.status.basis ?? [];
    case 'banner': return target.banner === 'full_access' ? world.mode.basis : undefined;
    default: return undefined;
  }
}
