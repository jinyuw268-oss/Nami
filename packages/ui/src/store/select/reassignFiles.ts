// Previous reassigned files in the reassignment dialogue (in the previous reassign dialogue)04b Section 10.2, 07 Section 6.4.
// Take this mission to the point.Agent It's...tool.call_finished.effects, merge by path: later changes to the same path cover the front.
import { ApiError } from '@product/client';
import type { EventEnvelope, EventsPage, FileEffect, Seq, TaskId } from '@product/protocol';

export interface ChangedFile { readonly path: string; readonly op: 'create' | 'modify' | 'delete' }

export const FILE_OP_TEXT: Readonly<Record<ChangedFile['op'], string>> = { create: '新建', modify: '修改', delete: '删除' };

function isFinished(event: EventEnvelope): event is EventEnvelope<'tool.call_finished'> {
  return event.type === 'tool.call_finished';
}

/** Merge by path. Move to delete original path, create new target path. Results are sorted by path.*/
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

/** Turn it over.tool.call_finished Leave it on this mission. The interface is wrong to return the empty watch.*/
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
    // Expected failure: the list of events cannot be read for the time being. The dialogue box can still be reassigned and the list of documents is empty.
    if (!(error instanceof ApiError)) throw error;
    return [];
  }
  return mergeChangedFiles(batches);
}
