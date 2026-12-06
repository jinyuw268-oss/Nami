// 改派对话框里上一任改过的文件（04b 第 10.2 节、07 第 6.4 节）。
// 取这个任务上该 Agent 的 tool.call_finished.effects，按路径合并：同一路径后来的改动盖过前面的。
import { ApiError } from '@product/client';
import type { EventEnvelope, EventsPage, FileEffect, Seq, TaskId } from '@product/protocol';

export interface ChangedFile { readonly path: string; readonly op: 'create' | 'modify' | 'delete' }

export const FILE_OP_TEXT: Readonly<Record<ChangedFile['op'], string>> = { create: '新建', modify: '修改', delete: '删除' };

function isFinished(event: EventEnvelope): event is EventEnvelope<'tool.call_finished'> {
  return event.type === 'tool.call_finished';
}

/** 按路径合并。移动记成删掉原路径、新建目标路径。结果按路径排序。 */
export function mergeChangedFiles(batches: readonly (readonly FileEffect[])[]): ChangedFile[] {
  const byPath = new Map<string, ChangedFile['op']>();
  for (const effects of batches) {
    for (const effect of effects) {
      if (effect.op === 'move') {
        byPath.set(effect.path, 'delete');
        if (effect.to !== undefined) byPath.set(effect.to, 'create');
      } else byPath.set(effect.path, effect.op);
    }
  }
  return [...byPath.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([path, op]) => ({ path, op }));
}

/** 翻完 tool.call_finished，只留这个任务上的。接口错误交回空表，不抛。 */
export async function loadChangedFiles(pageOf: (after: Seq | undefined) => Promise<EventsPage>, taskId: TaskId): Promise<ChangedFile[]> {
  const batches: FileEffect[][] = [];
  let cursor: Seq | undefined;
  try {
    for (;;) {
      const page = await pageOf(cursor);
      for (const event of page.events) {
        if (!isFinished(event) || event.scope.taskId !== taskId) continue;
        batches.push(event.data.effects);
      }
      const next = page.nextAfterSeq;
      if (next === undefined || (cursor !== undefined && next <= cursor)) break;
      cursor = next;
    }
  } catch (error) {
    // 预期失败：事件列表暂时读不了。对话框仍可改派，文件清单空着。
    if (!(error instanceof ApiError)) throw error;
    return [];
  }
  return mergeChangedFiles(batches);
}
