// I-03 and the bad record (11, section 6.3): cause Point back.
import { middleOf, reseal, type Mutation } from '../../mutate.js';

export const mutations: readonly Mutation[] = [
  {
    name: 'cause 指向后面',
    apply(good) {
      const i = middleOf(good);
      const target = good[i];
      const later = good[i + 1];
      if (target === undefined || later === undefined) throw new Error('取不到中间那条');
      const events = [...good];
      events[i] = { ...target, cause: later.seq };
      return { events: reseal(events, i), at: target.seq };
    },
  },
];
