// Used task folders (01 Section 7.2)usedWorkspaces;share photographs 04b Section 14 UsedWorkspace).
// Only root.task.created Debit, read only, not check file systems; "New in front" is read time row. Press here path Keys.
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
