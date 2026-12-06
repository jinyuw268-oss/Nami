import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { createFakeEnv } from './support/fakeEnv.js';

// 07 Section 3.4: The picture is only painted when there is something.invalidate (b) Merge into one frame; if an animation is available, then request the next frame; and the numerical boundary is only set with a timer;
// No frame or timer while free; page cannot be unscrambled, and immediately draw a frame back to the front desk. Time comes from the artificially advanced false environment (Pretty time).CR-08).

function setup() {
  const env = createFakeEnv(1_000_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  return { env, server, clock };
}

test('[E-02] 空闲：创建之后不排帧、不留定时器；订阅了画面回调也一样', () => {
  const { env, clock } = setup();
  clock.onFrame(() => ({ next: null }));
  assert.equal(env.pendingFrames, 0);
  assert.equal(env.pendingTimers, 0);
  assert.deepEqual(env.requested, { frames: 0, timers: 0 });
  assert.deepEqual(clock.stats(), { frames: 0, timers: 0, invalidations: {} });
});

test('[E-02] 同一时刻多次 invalidate 合并成一帧，回调只跑一次', () => {
  const { env, clock } = setup();
  let calls = 0;
  clock.onFrame(() => { calls += 1; return { next: null }; });
  clock.invalidate('event');
  clock.invalidate('local');
  clock.invalidate('event');
  assert.equal(env.pendingFrames, 1);
  assert.equal(env.runFrame(), 1);
  assert.equal(calls, 1);
  assert.equal(env.pendingFrames, 0);
  assert.deepEqual(clock.stats(), { frames: 1, timers: 0, invalidations: { event: 2, local: 1 } });
});

test('[E-02] 一帧里 now() 不变，peek() 跟着本地时间走；没有帧之前 now() 就是此刻的估计', () => {
  const { env, clock } = setup();
  assert.equal(clock.now(), 1_000_000);
  const seen: number[] = [];
  clock.onFrame((now) => { seen.push(now); env.advance(40); seen.push(clock.now()); seen.push(clock.peek()); return { next: null }; });
  env.advance(100);
  clock.invalidate('event');
  env.advance(16);
  env.runFrame();
  assert.deepEqual(seen, [1_000_116, 1_000_116, 1_000_156]);
  assert.equal(clock.now(), 1_000_116, '帧与帧之间 now() 停在上一帧的时间');
  assert.equal(clock.peek(), 1_000_156);
});

test('[E-02] 时间按服务器时间走：观察到服务器比本地快 6 秒后，帧时间也快 6 秒', () => {
  const { env, server, clock } = setup();
  server.observe(1_006_000, 1_000_000);
  let got = 0;
  clock.onFrame((now) => { got = now; return { next: null }; });
  clock.invalidate('live');
  env.runFrame();
  assert.equal(got, 1_006_000);
});

test('[E-02] 回调回 animating：下一帧接着请求，直到它回 null', () => {
  const { env, clock } = setup();
  let left = 3;
  clock.onFrame(() => { left -= 1; return { next: left > 0 ? 'animating' : null }; });
  clock.invalidate('local');
  assert.equal(env.runFrame(), 1);
  assert.equal(env.pendingFrames, 1);
  assert.equal(env.runFrame(), 1);
  assert.equal(env.pendingFrames, 1);
  assert.equal(env.runFrame(), 1);
  assert.equal(env.pendingFrames, 0, '回 null 之后不再排帧');
  assert.equal(env.pendingTimers, 0);
});

test('[E-02] 数值边界：设一个定时器，到点请求一帧并重新问回调；不是每帧轮询', () => {
  const { env, clock } = setup();
  const times: number[] = [];
  clock.onFrame((now) => {
    times.push(now);
    return { next: times.length === 1 ? now + 8_000 : null };
  });
  clock.invalidate('event');
  env.runFrame();
  assert.equal(env.pendingFrames, 0);
  assert.equal(env.pendingTimers, 1);
  assert.equal(env.nextTimerIn(), 8_000);
  env.advance(7_999);
  assert.equal(env.pendingFrames, 0);
  env.advance(1);
  assert.equal(env.pendingFrames, 1, '到点后请求一帧');
  env.runFrame();
  assert.deepEqual(times, [1_000_000, 1_008_000]);
  assert.equal(env.pendingTimers, 0);
  assert.equal(clock.stats().timers, 1);
});

test('[E-02] 多个回调的边界取最早的一个，只设一个定时器', () => {
  const { env, clock } = setup();
  clock.onFrame((now) => ({ next: now + 9_000 }));
  clock.onFrame((now) => ({ next: now + 3_000 }));
  clock.onFrame(() => ({ next: null }));
  clock.invalidate('event');
  env.runFrame();
  assert.equal(env.pendingTimers, 1);
  assert.equal(env.nextTimerIn(), 3_000);
});

test('[E-02] 有 animating 时不再为数值边界设定时器（下一帧反正会重新问）', () => {
  const { env, clock } = setup();
  clock.onFrame(() => ({ next: 'animating' }));
  clock.onFrame((now) => ({ next: now + 5_000 }));
  clock.invalidate('local');
  env.runFrame();
  assert.equal(env.pendingFrames, 1);
  assert.equal(env.pendingTimers, 0);
});

test('[E-02] 定时器还没到点就有更早的 invalidate：取消定时器，这一帧重新问出新的边界', () => {
  const { env, clock } = setup();
  let boundary = 10_000;
  clock.onFrame((now) => ({ next: now + boundary }));
  clock.invalidate('event');
  env.runFrame();
  assert.equal(env.nextTimerIn(), 10_000);
  env.advance(2_000);
  boundary = 4_000;
  clock.invalidate('event');
  assert.equal(env.pendingTimers, 0, '旧的定时器取消了');
  assert.equal(env.pendingFrames, 1);
  env.runFrame();
  assert.equal(env.pendingTimers, 1);
  assert.equal(env.nextTimerIn(), 4_000);
});

test('[E-02] 服务器时间停住（断开）时不为数值边界设定时器；解冻后 invalidate 再问一次', () => {
  const { env, server, clock } = setup();
  clock.onFrame((now) => ({ next: now + 5_000 }));
  server.freeze(undefined, env.localNow());
  clock.invalidate('live');
  env.runFrame();
  assert.equal(env.pendingTimers, 0, '时间不走，数值边界永远不会到');
  server.thaw();
  clock.invalidate('live');
  env.runFrame();
  assert.equal(env.pendingTimers, 1);
});

// The probe.settled (07) Section 15.1: The image clock is idle = no frame in row or animation; the timer in numerical boundary is not a frame in row.

test('[E-02] 空闲判断：有排着的帧不算空闲；帧跑完没有再排就空闲；动画中不空闲', () => {
  const { env, clock } = setup();
  let animating = true;
  clock.onFrame(() => ({ next: animating ? 'animating' : null }));
  assert.equal(clock.isIdle(), true, '什么都没排');
  clock.invalidate('event');
  assert.equal(clock.isIdle(), false, '帧排着');
  env.runFrame();
  assert.equal(clock.isIdle(), false, '动画要下一帧');
  animating = false;
  env.runFrame();
  assert.equal(clock.isIdle(), true);
});

test('[E-02] 数值边界的定时器不算排着的帧：留着倒计时的画面也是空闲的', () => {
  const { env, clock } = setup();
  clock.onFrame((now) => ({ next: now + 5000 }));
  clock.invalidate('event');
  env.runFrame();
  assert.equal(env.pendingTimers, 1);
  assert.equal(clock.isIdle(), true);
});

test('[E-02] onSettled：帧跑完不再排帧时回调一次；已经空闲不回调（调用方自己先问 isIdle）；可退订', () => {
  const { env, clock } = setup();
  let animating = true;
  clock.onFrame(() => ({ next: animating ? 'animating' : null }));
  const calls: string[] = [];
  clock.onSettled(() => { calls.push('a'); });
  const off = clock.onSettled(() => { calls.push('b'); });
  off();
  clock.invalidate('event');
  env.runFrame();
  assert.deepEqual(calls, [], '动画中');
  animating = false;
  env.runFrame();
  assert.deepEqual(calls, ['a']);
  env.runFrame();
  clock.invalidate('local');
  env.runFrame();
  assert.deepEqual(calls, ['a'], '回调只用一次');
});

test('[E-02] onSettled 的回调里又 invalidate：不当作空闲的残留，下一帧照常画', () => {
  const { env, clock } = setup();
  let frames = 0;
  clock.onFrame(() => { frames += 1; return { next: null }; });
  clock.onSettled(() => { clock.invalidate('local'); });
  clock.invalidate('event');
  env.runFrame();
  assert.equal(env.pendingFrames, 1);
  env.runFrame();
  assert.equal(frames, 2);
});
