import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock } from '../../src/core/fake-clock.js';

const never = (): AbortSignal => new AbortController().signal;

test('[CR-08] FakeClock：now() 从给定的起点开始，jump 只改 now()', () => {
  const clock = new FakeClock(1_000);
  assert.equal(clock.now(), 1_000);
  clock.jump(-400);
  assert.equal(clock.now(), 600);
  clock.jump(900);
  assert.equal(clock.now(), 1_500);
});

test('[CR-08] FakeClock：sleep 只随 advance 前进，按到期先后放行，放行时 now() 是到期时刻', async () => {
  const clock = new FakeClock(10_000);
  const woke: [string, number][] = [];
  const a = clock.sleep(300, never()).then(() => woke.push(['a', clock.now()]));
  const b = clock.sleep(100, never()).then(() => woke.push(['b', clock.now()]));
  assert.equal(clock.pending(), 2);
  await clock.advance(99);
  assert.deepEqual(woke, []);
  await clock.advance(250);
  await Promise.all([a, b]);
  assert.deepEqual(woke, [['b', 10_100], ['a', 10_300]]);
  assert.equal(clock.now(), 10_349);
  assert.equal(clock.pending(), 0);
});

test('[CR-08] FakeClock：同时到期的按排定的先后放行', async () => {
  const clock = new FakeClock(0);
  const order: string[] = [];
  const first = clock.sleep(50, never()).then(() => order.push('first'));
  const second = clock.sleep(50, never()).then(() => order.push('second'));
  await clock.advance(50);
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first', 'second']);
});

test('[CR-08] FakeClock：被唤醒的代码再排的等待，落在同一次 advance 里的也按时放行', async () => {
  const clock = new FakeClock(0);
  const times: number[] = [];
  const loop = (async () => {
    for (let i = 0; i < 3; i += 1) {
      await clock.sleep(100, never());
      times.push(clock.now());
    }
  })();
  await clock.advance(1_000);
  await loop;
  assert.deepEqual(times, [100, 200, 300]);
  assert.equal(clock.now(), 1_000);
});

test('[CR-08] [I-21] FakeClock：回拨一小时再前跳，已排定的 60 秒等待仍在 60 个虚拟秒后放行', async () => {
  const clock = new FakeClock(5_000_000);
  let woke = false;
  const wait = clock.sleep(60_000, never()).then(() => {
    woke = true;
  });
  clock.jump(-3_600_000);
  await clock.advance(59_999);
  assert.equal(woke, false);
  await clock.advance(1);
  await wait;
  assert.equal(woke, true);
  assert.equal(clock.now(), 5_000_000 - 3_600_000 + 60_000);
  clock.jump(3_600_000);
  assert.equal(clock.now(), 5_060_000);
});

test('[CR-08] FakeClock：signal 触发时以 signal.reason 拒绝，并撤掉这次等待', async () => {
  const clock = new FakeClock(0);
  const controller = new AbortController();
  const wait = clock.sleep(1_000, controller.signal);
  const reason = new Error('停止');
  controller.abort(reason);
  await assert.rejects(wait, (error: unknown) => error === reason);
  assert.equal(clock.pending(), 0);
});

test('[CR-08] FakeClock：signal 已触发时立即拒绝；ms 不大于 0 立即完成', async () => {
  const clock = new FakeClock(0);
  const stopped = new AbortController();
  stopped.abort(new Error('早就停了'));
  await assert.rejects(clock.sleep(10, stopped.signal), /早就停了/);
  await clock.sleep(0, never());
  await clock.sleep(-5, never());
  assert.equal(clock.pending(), 0);
  assert.equal(clock.now(), 0);
});

test('[CR-08] FakeClock：时长不是有限数、advance 给负数，是程序缺陷，抛 RangeError', () => {
  const clock = new FakeClock(0);
  assert.throws(() => clock.sleep(Number.NaN, never()), RangeError);
  assert.throws(() => clock.sleep(Number.POSITIVE_INFINITY, never()), RangeError);
  assert.throws(() => clock.advance(-1), RangeError);
  assert.throws(() => clock.jump(Number.NaN), RangeError);
});

test('[CR-08] FakeClock：nextDue 给最早一个还在等的 sleep 离现在多少毫秒，jump 不影响它；没有在等的为 undefined', async () => {
  const clock = new FakeClock(10_000);
  assert.equal(clock.nextDue(), undefined);
  const stop = new AbortController();
  const late = clock.sleep(500, never());
  const early = clock.sleep(200, stop.signal);
  assert.equal(clock.nextDue(), 200);
  clock.jump(-5_000);
  assert.equal(clock.nextDue(), 200, '回拨不改到期');
  await clock.advance(150);
  assert.equal(clock.nextDue(), 50);
  stop.abort();
  await assert.rejects(early);
  assert.equal(clock.nextDue(), 350, '取消了的不算');
  await clock.advance(350);
  await late;
  assert.equal(clock.nextDue(), undefined);
});
