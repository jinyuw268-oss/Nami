import { test } from 'node:test';
import assert from 'node:assert/strict';
import { id } from '@product/protocol';
import { FakeClock } from '../../src/core/fake-clock.js';
import { SeededIds, SeededRandom } from '../../src/core/seeded.js';

const sample = (random: SeededRandom, n: number): number[] => Array.from({ length: n }, () => random.next());

test('[CR-08] SeededRandom：同种子同序列，都落在 [0, 1)；种子不同序列不同', () => {
  const a = new SeededRandom(42);
  const xs = sample(a, 1_000);
  assert.deepEqual(xs, sample(new SeededRandom(42), 1_000));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notDeepEqual(xs.slice(0, 20), sample(new SeededRandom(43), 20));
  assert.equal(a.seed, 42);
});

test('[CR-08] SeededRandom：int 落在 [min, max) 且两端都取得到，pick 只取给定的项', () => {
  const random = new SeededRandom(7);
  const ints = Array.from({ length: 2_000 }, () => random.int(-3, 4));
  assert.ok(ints.every((n) => Number.isInteger(n) && n >= -3 && n < 4));
  assert.deepEqual([...new Set(ints)].sort((x, y) => x - y), [-3, -2, -1, 0, 1, 2, 3]);
  const items = ['甲', '乙', '丙'] as const;
  const picked = Array.from({ length: 300 }, () => random.pick(items));
  assert.deepEqual([...new Set(picked)].sort(), [...items].sort());
});

test('[CR-08] SeededRandom：空数组、反了的区间、不是整数的种子是程序缺陷，抛错', () => {
  const random = new SeededRandom(1);
  assert.throws(() => random.pick([]), RangeError);
  assert.throws(() => random.int(5, 5), RangeError);
  assert.throws(() => new SeededRandom(1.5), RangeError);
});

test('[CR-08] SeededIds：标识合乎 01 第 2.1 节的格式，同种子同时钟得到同一串', () => {
  const make = (): SeededIds => new SeededIds({ seed: 9, clock: new FakeClock(1_790_000_000_000) });
  const one = make();
  const two = make();
  const a = [one.next('tsk'), one.next('agt'), one.next('tsk')];
  const b = [two.next('tsk'), two.next('agt'), two.next('tsk')];
  assert.deepEqual(a, b);
  assert.ok(id('tsk').check(a[0]).ok);
  assert.ok(id('agt').check(a[1]).ok);
  assert.notEqual(a[0], a[2]);
});

// 01 Section 2.1: Prefix_10 bits of millisecond time after that Crockford Base32- Big end.
function timeOf(value: string): number {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  return [...value.slice(value.indexOf('_') + 1, value.indexOf('_') + 11)].reduce((acc, ch) => acc * 32 + alphabet.indexOf(ch), 0);
}

test('[CR-08] SeededIds：时间部分取自注入的时钟，时钟往后走，标识按字符串比较也排在后面', async () => {
  const clock = new FakeClock(1_790_000_000_000);
  const ids = new SeededIds({ seed: 3, clock });
  const earlier = ids.next('evt');
  await clock.advance(5);
  const later = ids.next('evt');
  assert.equal(timeOf(earlier), 1_790_000_000_000);
  assert.equal(timeOf(later), 1_790_000_000_005);
  assert.ok(earlier < later);
});
