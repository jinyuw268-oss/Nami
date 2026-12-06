// SeededRandom, SeededIds (11) Section 4.2: Achieved contracts It's...Random, IdGenerator,same sequences with torrents; printing when nature testing fails seed I can recreate.
// Not a safe random number, just for testing.
import type { Clock, IdGenerator, Random } from '@product/contracts';
import { makeId, type Id, type IdPrefix } from '@product/protocol';

/** mulberry32:32 bits, cycle 2^32.*/
export class SeededRandom implements Random {
  readonly seed: number;
  #state: number;

  constructor(seed: number) {
    if (!Number.isSafeInteger(seed)) throw new RangeError(`种子要是整数，实际是 ${seed}`);
    this.seed = seed;
    this.#state = seed >>> 0;
  }

  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** [min, maxExclusive The integers in it.*/
  int(min: number, maxExclusive: number): number {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(maxExclusive) || maxExclusive <= min) {
      throw new RangeError(`int 的区间要是 min < maxExclusive 的整数，实际是 [${min}, ${maxExclusive})`);
    }
    return min + Math.floor(this.next() * (maxExclusive - min));
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick 的数组是空的');
    return items[this.int(0, items.length)] as T;
  }
}

/** The time portion of the marking is taken from the injected clock and the random portion from the torrent (01 Section 2.1 format, by protocol It's...makeId). */
export class SeededIds implements IdGenerator {
  readonly #clock: Clock;
  readonly #random: SeededRandom;

  constructor(opts: { seed: number; clock: Clock }) {
    this.#clock = opts.clock;
    this.#random = new SeededRandom(opts.seed);
  }

  next<P extends IdPrefix>(prefix: P): Id<P> {
    return makeId(prefix, this.#clock.now(), this.#random);
  }
}
