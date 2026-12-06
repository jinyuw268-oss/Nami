// I-15"The bad record" (replaces the word "uplifting the upper limit"): "a good record"Agent The memory disk is over-limited and correct.policy.ceiling_applied.
// 1 Delete the pressure back event; 2 effective To above responsible;3 clipped It's not recalculated.at It's a serial number to be given.
import type { EventEnvelope, JsonValue } from '@product/protocol';
import type { Mutation } from '../../mutate.js';
import { reseal } from '../../mutate.js';
import { dataOf, edit, indexOf, where } from './edit.js';

const HIGH: JsonValue = {
  maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any',
};

function removeApplied(good: readonly EventEnvelope[]): { events: EventEnvelope[]; at: number } {
  const i = indexOf(good, where('policy.ceiling_applied'), '压回事件');
  const child = good[indexOf(good, where('agent.created'), '子 Agent', 1)];
  const at = child?.seq ?? good[i]?.seq ?? 0;
  const events = reseal([...good.slice(0, i), ...good.slice(i + 1)]);
  return { events, at };
}

export const mutations: readonly Mutation[] = [
  {
    name: '删掉应有的 policy.ceiling_applied',
    apply: (good) => removeApplied(good),
  },
  {
    name: '把 ceiling_applied.effective 抬到高于负责人',
    apply(good) {
      const { events, edited } = edit(good, where('policy.ceiling_applied'), '压回事件', (e) => ({
        data: { ...dataOf(e), effective: HIGH },
      }));
      return { events, at: edited };
    },
  },
  {
    name: '改 ceiling_applied.clipped 与重算不符',
    apply(good) {
      const { events, edited } = edit(good, where('policy.ceiling_applied'), '压回事件', (e) => ({
        data: { ...dataOf(e), clipped: ['apps'] },
      }));
      return { events, at: edited };
    },
  },
];
