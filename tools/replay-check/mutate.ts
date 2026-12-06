// 造坏记录（11 第 6.3 节）：每个 src/mutations/I-xx.ts 导出 mutations: Mutation[]，从一份好记录（从第 1 条起、哈希链完整）出发，
// 只破坏这一条规则并重算哈希；at 是 verify 应报出的那条序号。
import { eventHash } from '@product/journal';
import type { EventEnvelope, Seq } from '@product/protocol';

export interface Mutation {
  readonly name: string;
  apply(good: readonly EventEnvelope[]): { events: EventEnvelope[]; at: Seq };
}

/** 从 from（下标）起按顺序重算 hash，前面的不动。 */
export function reseal(events: readonly EventEnvelope[], from = 0): EventEnvelope[] {
  const out = [...events];
  let prev = from === 0 ? '' : (out[from - 1]?.hash ?? '');
  for (let i = from; i < out.length; i += 1) {
    const event = out[i];
    if (event === undefined) continue;
    const hash = eventHash(prev, event);
    if (!hash.ok) throw new Error(`重算第 ${event.seq} 条的 hash 失败：${hash.issues.map((issue) => issue.message).join('；')}`);
    out[i] = { ...event, hash: hash.value };
    prev = hash.value;
  }
  return out;
}

/** 取中间那条的下标；好记录至少要 3 条。 */
export function middleOf(good: readonly EventEnvelope[]): number {
  if (good.length < 3) throw new Error('变异要至少 3 条的好记录');
  return Math.floor(good.length / 2);
}
