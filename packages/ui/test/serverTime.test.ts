import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerClock, OFFSET_HYSTERESIS_MS, OFFSET_WINDOW_MS } from '../src/clock/serverTime.js';

// Section 3.5: Time difference takes the maximum value of the last frame "server time - local time at the time of receipt" within 30 seconds; the new estimate is less than 250 ms; now Never back down; cut off.

test('[E-02] 还没观察到任何帧时，服务器时间就是本地时间，时差是 0', () => {
  const clock = createServerClock();
  assert.equal(clock.offsetMs, 0);
  assert.equal(clock.now(5_000), 5_000);
  assert.equal(clock.frozen, false);
});

test('[E-02] 第一次观察就取它：服务器 10000、本地 4000，时差 6000，本地 5000 时服务器时间是 11000', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  assert.equal(clock.offsetMs, 6_000);
  assert.equal(clock.now(5_000), 11_000);
});

test('[E-02] 网络延迟只会让服务器时间显得偏旧，所以窗口里取最大的差，偏小的样本不拉低它', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000); // 6000
  clock.observe(10_300, 5_000); // 5300: This frame is delayed by 700 milliseconds on the road.
  clock.observe(10_900, 6_000); // 4900
  assert.equal(clock.offsetMs, 6_000);
});

test('[E-02] 新估计与旧值相差不到 250 毫秒不改，到了才改（免得数字来回跳）', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  clock.observe(10_000 + 200 + 1_000, 5_000); // 6200. Bigger than the old. 200.
  assert.equal(OFFSET_HYSTERESIS_MS, 250);
  assert.equal(clock.offsetMs, 6_000);
  clock.observe(10_000 + 300 + 2_000, 6_000); // 6000, big 300.
  assert.equal(clock.offsetMs, 6_300);
});

test('[E-02] 窗口是 30 秒：正好 30 秒前的样本还算，再早一毫秒就丢；旧的最大值丢掉后时差会降下来', () => {
  assert.equal(OFFSET_WINDOW_MS, 30_000);
  const kept = createServerClock();
  kept.observe(10_000, 4_000); // 6000.
  kept.observe(34_000 - 1_000, 34_000); // It's time for the local 34,000, which is exactly 30000 from the first sample; the difference is only -1,000.
  assert.equal(kept.offsetMs, 6_000);
  const dropped = createServerClock();
  dropped.observe(10_000, 4_000);
  dropped.observe(34_001 - 1_000, 34_001); // 30001: First sample out of the window.
  assert.equal(dropped.offsetMs, -1_000);
});

test('[E-02] now 永不倒退：时差降下来时先停着，等真实时间追上', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  assert.equal(clock.now(40_000), 46_000);
  clock.observe(39_000, 40_000); // The old sample came out of the window, the new difference was -1000, the time difference was down 7000.
  assert.equal(clock.offsetMs, -1_000);
  assert.equal(clock.now(40_000), 46_000);
  assert.equal(clock.now(45_000), 46_000);
  assert.equal(clock.now(47_000), 46_000);
  assert.equal(clock.now(48_000), 47_000);
});

test('[E-02] 断开：now 停在“最后一帧的服务器时间”与“已经给出去的最大值”里较大的那个，之后不管本地时间走多远都不动', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  assert.equal(clock.now(8_000), 14_000); // The page has taken 14,000 as the present.
  clock.freeze(12_000, 8_000); // The last frame is server 12,000, smaller than the one that's already been given: no backsliding.
  assert.equal(clock.frozen, true);
  assert.equal(clock.now(8_000), 14_000);
  assert.equal(clock.now(60_000), 14_000);
  const ahead = createServerClock();
  ahead.observe(10_000, 4_000);
  assert.equal(ahead.now(5_000), 11_000);
  ahead.freeze(13_000, 5_000); // Last frame is bigger than the one already given: at 13,000
  assert.equal(ahead.now(99_000), 13_000);
});

test('[E-02] 断开时从没收到过帧：停在此刻的估计；重复断开不改已经停住的值', () => {
  const clock = createServerClock();
  clock.freeze(undefined, 7_000);
  assert.equal(clock.now(70_000), 7_000);
  clock.freeze(9_999, 80_000);
  assert.equal(clock.now(90_000), 7_000);
});

test('[E-02] 重新连上以后接着走：用最新的时差估计，只往前跳（断开多久就跳多久），不倒退', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  clock.freeze(11_000, 5_000);
  const stopped = clock.now(5_000);
  assert.equal(stopped, 11_000);
  clock.observe(30_000, 24_000); // The new frame received during the break does not change the value that is stopped, but the time difference is updated (samples are still in 30 seconds window)
  assert.equal(clock.now(24_000), 11_000);
  clock.thaw();
  assert.equal(clock.frozen, false);
  assert.equal(clock.now(24_000), 30_000);
  assert.ok(clock.now(24_500) >= 30_000);
});

test('[E-02] 收到服务器时间之前问过 now，不锁住下限：本地时间比服务器晚很多，收到 hello 以后 now 跟着服务器走', () => {
  const clock = createServerClock();
  assert.equal(clock.now(5_000_000), 5_000_000, '没有依据时按本地时间给');
  clock.observe(1_000, 5_000_000); // Server time is long before local time (sample preview: recorded data stopped a long time ago)
  assert.equal(clock.now(5_001_000), 2_000, '以后按服务器时间算，不被先前给过的本地时间拖住');
  assert.equal(clock.now(5_002_000), 3_000);
});

test('[E-02] 收到服务器时间之后，now 仍然不倒退（时差变小时停在已给出的最大值）', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  assert.equal(clock.now(5_000), 11_000);
  clock.freeze(undefined, 5_000);
  assert.equal(clock.now(9_000), 11_000);
});
