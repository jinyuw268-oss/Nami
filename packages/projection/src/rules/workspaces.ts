// 用过的工作文件夹（01 第 7.2 节 usedWorkspaces；形状照 04b 第 14 节 UsedWorkspace）。
// 只由根任务的 task.created 推算，只读记录、不查文件系统；“新的在前”是读取时排，这里按 path 作键。
import type { EpochMs, EventEnvelope, TaskId } from '@product/protocol';
import type { Projector } from '../projection.js';
import { asCore, patch } from './core.js';

export interface UsedWorkspace { path: string; lastUsedAt: EpochMs; lastRootTaskId: TaskId; rootTaskCount: number }
export type UsedWorkspaces = Record<string, UsedWorkspace>;

function applyEvent(used: UsedWorkspaces, event: EventEnvelope): UsedWorkspaces {
  const e = asCore(event);
  if (e.type !== 'task.created' || e.data.parentId !== null) return used;
  const path = e.data.workspace;
  return patch(used, path, { path, lastUsedAt: e.ts, lastRootTaskId: e.data.taskId, rootTaskCount: (used[path]?.rootTaskCount ?? 0) + 1 });
}

export const usedWorkspaces: Projector<UsedWorkspaces> = {
  name: 'usedWorkspaces', version: 1,
  initial: () => ({}),
  apply: applyEvent,
};
