// 写入一侧的测试用：取出整批拒绝的错误；包一层存储，换掉其中几个方法（卡住、弄坏 appendSealed，谎报末尾）。
import assert from 'node:assert/strict';
import type { JournalStore } from '@product/contracts';

export async function rejection(promise: Promise<unknown>): Promise<{ name: string; reason: unknown; message: string }> {
  try {
    await promise;
  } catch (error) {
    // 预期失败：要核对整批拒绝的错误形状。
    if (error instanceof Error) return { name: error.name, reason: 'reason' in error ? error.reason : undefined, message: error.message };
    throw error;
  }
  throw new assert.AssertionError({ message: '应当整批拒绝，却写进去了' });
}

/** 记下每次 appendSealed 交来的条数；hold() 之后的下一次卡住，release() 放行。 */
export function gatedStore(store: JournalStore): { store: JournalStore; calls: number[]; hold(): Promise<void>; release(): void } {
  const calls: number[] = [];
  let gate: { reached: () => void; open?: () => void } | undefined;
  const wrapped = wrapStore(store, {
    appendSealed: async (events) => {
      calls.push(events.length);
      const current = gate;
      if (current !== undefined) {
        await new Promise<void>((resolve) => {
          current.open = resolve;
          current.reached();
        });
      }
      return store.appendSealed(events);
    },
  });
  return {
    store: wrapped,
    calls,
    hold: () => new Promise<void>((reached) => {
      gate = { reached };
    }),
    release: () => {
      const open = gate?.open;
      gate = undefined;
      if (open === undefined) throw new Error('没有卡住的 appendSealed');
      open();
    },
  };
}

export function wrapStore(store: JournalStore, overrides: Partial<JournalStore>): JournalStore {
  return {
    appendSealed: overrides.appendSealed ?? ((events) => store.appendSealed(events)),
    readRange: overrides.readRange ?? ((q) => store.readRange(q)),
    tail: overrides.tail ?? (() => store.tail()),
    blobBegin: overrides.blobBegin ?? ((mime) => store.blobBegin(mime)),
    blobChunk: overrides.blobChunk ?? ((id, chunk) => store.blobChunk(id, chunk)),
    blobCommit: overrides.blobCommit ?? ((id) => store.blobCommit(id)),
    blobRead: overrides.blobRead ?? ((ref, offset, length) => store.blobRead(ref, offset, length)),
  };
}
