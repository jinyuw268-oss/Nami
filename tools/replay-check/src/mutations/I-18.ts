// I-18 的坏记录（11 第 6.3 节）：从引用了大块内容的好记录出发，只破坏“引用有效”这一条。
// 引用不存在的摘要：把一条事件里的引用（blobs 和 data 里同一份）改成另一个摘要，该摘要没有文件、也没被清理过，要配数据目录来源才查得出；
// data 里的引用没列进 blobs；同一个摘要在两条事件里的 size 不一致（blobs 和 data 里一起改，别的规则照样过）。
import { createHash } from 'node:crypto';
import { blobRef, isPlainObject, type BlobRef, type EventEnvelope } from '@product/protocol';
import { reseal, type Mutation } from '../../mutate.js';

/** 把 value 里每个等于 from 的 BlobRef 换成 to，别的原样（深拷贝）。 */
function swapRef(value: unknown, from: BlobRef, to: BlobRef): unknown {
  if (Array.isArray(value)) return value.map((item) => swapRef(item, from, to));
  if (!isPlainObject(value)) return value;
  const checked = blobRef.check(value);
  if (checked.ok && checked.value.hash === from.hash) return { ...value, ...to };
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swapRef(item, from, to)]));
}

function withRef(event: EventEnvelope, from: BlobRef, to: BlobRef): EventEnvelope {
  return { ...event, data: swapRef(event.data, from, to), blobs: (event.blobs ?? []).map((ref) => (ref.hash === from.hash ? { ...ref, ...to } : ref)) };
}

function replaceAt(good: readonly EventEnvelope[], index: number, event: EventEnvelope): EventEnvelope[] {
  const events = [...good];
  events[index] = event;
  return reseal(events, index);
}

function at(good: readonly EventEnvelope[], index: number): EventEnvelope {
  const event = good[index];
  if (event === undefined) throw new Error(`取不到第 ${index + 1} 条`);
  return event;
}

function firstWithBlobs(good: readonly EventEnvelope[], atLeast: number, what: string): number {
  const index = good.findIndex((event) => (event.blobs?.length ?? 0) >= atLeast);
  if (index < 0) throw new Error(`好记录里没有能造“${what}”的事件`);
  return index;
}

export const mutations: readonly Mutation[] = [
  {
    name: '引用不存在的摘要',
    apply(good) {
      const index = firstWithBlobs(good, 1, '引用不存在的摘要');
      const event = at(good, index);
      const from = event.blobs?.[0];
      if (from === undefined) throw new Error('取不到引用');
      const to = { hash: createHash('sha256').update(`没有这份大块内容：第 ${event.seq} 条`).digest('hex'), size: from.size, mime: from.mime };
      return { events: replaceAt(good, index, withRef(event, from, to)), at: event.seq };
    },
  },
  {
    name: 'data 里的引用没列进 blobs',
    apply(good) {
      const index = firstWithBlobs(good, 2, 'data 里的引用没列进 blobs');
      const event = at(good, index);
      return { events: replaceAt(good, index, { ...event, blobs: (event.blobs ?? []).slice(0, -1) }), at: event.seq };
    },
  },
  {
    name: '同一个摘要在两条事件里的 size 不一致',
    apply(good) {
      const firstSeen = new Map<string, number>();
      for (const [index, event] of good.entries()) {
        for (const ref of event.blobs ?? []) {
          if (!firstSeen.has(ref.hash)) {
            firstSeen.set(ref.hash, index);
            continue;
          }
          const to = { ...ref, size: ref.size + 1 };
          return { events: replaceAt(good, index, withRef(event, ref, to)), at: event.seq };
        }
      }
      throw new Error('好记录里没有被两条事件引用的大块内容');
    },
  },
];
