// Bad record (11 section 6.3): Each src/mutations/I-xx.ts Export mutations: Mutation[ Laughs ] Proceed from a good record (from article 1, the Hashi chain is complete),
// (a) Only the rule is violated and the al-Hashi is recalculated; at Yes.verify The serial number that should be reported.
import { eventHash } from '@product/journal';
import type { EventEnvelope, Seq } from '@product/protocol';

export interface Mutation {
  readonly name: string;
  apply(good: readonly EventEnvelope[]): { events: EventEnvelope[]; at: Seq };
}

/** From from (subscript) Rerun in order from the beginning hash Don't move in front.*/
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

/** Take the bottom of the middle; at least three for the good record.*/
export function middleOf(good: readonly EventEnvelope[]): number {
  if (good.length < 3) throw new Error('变异要至少 3 条的好记录');
  return Math.floor(good.length / 2);
}
