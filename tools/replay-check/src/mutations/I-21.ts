// I-21 and the bad record (11, section 6.3): ts Backwards.
import { middleOf, reseal, type Mutation } from '../../mutate.js';

export const mutations: readonly Mutation[] = [
  {
    name: 'ts 倒退',
    apply(good) {
      const i = middleOf(good);
      const target = good[i];
      const before = good[i - 1];
      if (target === undefined || before === undefined) throw new Error('取不到中间那条');
      const events = [...good];
      events[i] = { ...target, ts: before.ts - 1 };
      return { events: reseal(events, i), at: target.seq };
    },
  },
];
