import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { createFakeEnv } from './support/fakeEnv.js';

// Section 3.4: Pages are not visible, and a frame is drawn immediately back to the front desk; frame is retraced invalidate-withdrawn, clientClock, dispose.

function setup() {
  const env = createFakeEnv(1_000_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  return { env, server, clock };
}

test('[E-02] 页面不可见：invalidate 不排帧、已排的定时器收起来；回到前台立即画一帧', () => {
  const { env, clock } = setup();
  let calls = 0;
  clock.onFrame((now) => { calls += 1; return { next: now + 5_000 }; });
  clock.invalidate('event');
  env.runFrame();
  assert.equal(env.pendingTimers, 1);
  env.setVisible(false);
  assert.equal(env.pendingTimers, 0);
  assert.equal(env.pendingFrames, 0);
  clock.invalidate('event');
  clock.invalidate('live');
  assert.equal(env.pendingFrames, 0, '不可见时不排帧');
  env.setVisible(true);
  assert.equal(env.pendingFrames, 1, '回到前台立即请求一帧');
  env.runFrame();
  assert.equal(calls, 2);
  assert.equal(env.pendingTimers, 1, '回来以后边界定时器重新设上');
});

test('[E-02] 回到前台但之前什么都没欠：也画一帧，让画面追上这段时间的变化', () => {
  const { env, clock } = setup();
  let calls = 0;
  clock.onFrame(() => { calls += 1; return { next: null }; });
  env.setVisible(false);
  env.setVisible(true);
  assert.equal(env.pendingFrames, 1);
  env.runFrame();
  assert.equal(calls, 1);
});

test('[E-02] 帧回调里再 invalidate：合并到紧接着的下一帧，不在本帧里递归', () => {
  const { env, clock } = setup();
  let calls = 0;
  clock.onFrame(() => {
    calls += 1;
    if (calls === 1) clock.invalidate('local');
    return { next: null };
  });
  clock.invalidate('event');
  env.runFrame();
  assert.equal(calls, 1);
  assert.equal(env.pendingFrames, 1);
  env.runFrame();
  assert.equal(calls, 2);
  assert.equal(env.pendingFrames, 0);
});

test('[E-02] 退订后不再回调；退订最后一个回调后不留帧也不留定时器', () => {
  const { env, clock } = setup();
  let calls = 0;
  const off = clock.onFrame((now) => { calls += 1; return { next: now + 5_000 }; });
  clock.invalidate('event');
  env.runFrame();
  assert.equal(env.pendingTimers, 1);
  off();
  clock.invalidate('event');
  env.runFrame();
  assert.equal(calls, 1);
  assert.equal(env.pendingTimers, 0, '没有回调了，下一帧之后不再设边界');
  assert.equal(env.pendingFrames, 0);
});

test('[E-02] clientClock：now 是本地时间（不随帧冻结），setTimeout/clearTimeout 走注入的定时器', () => {
  const { env, clock } = setup();
  const client = clock.clientClock();
  assert.equal(client.now(), 1_000_000);
  env.advance(250);
  assert.equal(client.now(), 1_000_250);
  let fired = 0;
  const h = client.setTimeout(() => { fired += 1; }, 100);
  const h2 = client.setTimeout(() => { fired += 10; }, 100);
  client.clearTimeout(h2);
  env.advance(100);
  assert.equal(fired, 1);
  assert.equal(typeof h, 'number');
});

test('[E-02] dispose：不再响应页面可见性，也不再排帧', () => {
  const { env, clock } = setup();
  clock.onFrame(() => ({ next: 'animating' }));
  clock.invalidate('event');
  clock.dispose();
  assert.equal(env.pendingFrames, 0);
  clock.invalidate('event');
  env.setVisible(false);
  env.setVisible(true);
  assert.equal(env.pendingFrames, 0);
});
