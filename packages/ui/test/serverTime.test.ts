import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerClock, OFFSET_HYSTERESIS_MS, OFFSET_WINDOW_MS } from '../src/clock/serverTime.js';

// 07 第 3.5 节：时差取最近 30 秒内各帧“服务器时间 − 收到时的本地时间”的最大值；新估计与旧值相差不到 250 毫秒就不改；now 永不倒退；断开停住。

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
  clock.observe(10_300, 5_000); // 5300：这一帧在路上多耽搁了 700 毫秒
  clock.observe(10_900, 6_000); // 4900
  assert.equal(clock.offsetMs, 6_000);
});

test('[E-02] 新估计与旧值相差不到 250 毫秒不改，到了才改（免得数字来回跳）', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  clock.observe(10_000 + 200 + 1_000, 5_000); // 差 6200，比旧值大 200
  assert.equal(OFFSET_HYSTERESIS_MS, 250);
  assert.equal(clock.offsetMs, 6_000);
  clock.observe(10_000 + 300 + 2_000, 6_000); // 差 6300，大了 300
  assert.equal(clock.offsetMs, 6_300);
});

test('[E-02] 窗口是 30 秒：正好 30 秒前的样本还算，再早一毫秒就丢；旧的最大值丢掉后时差会降下来', () => {
  assert.equal(OFFSET_WINDOW_MS, 30_000);
  const kept = createServerClock();
  kept.observe(10_000, 4_000); // 差 6000
  kept.observe(34_000 - 1_000, 34_000); // 本地时间到了 34000，与第一个样本正好隔 30000；这个样本的差只有 -1000
  assert.equal(kept.offsetMs, 6_000);
  const dropped = createServerClock();
  dropped.observe(10_000, 4_000);
  dropped.observe(34_001 - 1_000, 34_001); // 隔了 30001：第一个样本出窗
  assert.equal(dropped.offsetMs, -1_000);
});

test('[E-02] now 永不倒退：时差降下来时先停着，等真实时间追上', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  assert.equal(clock.now(40_000), 46_000);
  clock.observe(39_000, 40_000); // 旧样本出窗，新的差是 -1000，时差降了 7000
  assert.equal(clock.offsetMs, -1_000);
  assert.equal(clock.now(40_000), 46_000);
  assert.equal(clock.now(45_000), 46_000);
  assert.equal(clock.now(47_000), 46_000);
  assert.equal(clock.now(48_000), 47_000);
});

test('[E-02] 断开：now 停在“最后一帧的服务器时间”与“已经给出去的最大值”里较大的那个，之后不管本地时间走多远都不动', () => {
  const clock = createServerClock();
  clock.observe(10_000, 4_000);
  assert.equal(clock.now(8_000), 14_000); // 页面已经把 14000 当成了现在
  clock.freeze(12_000, 8_000); // 最后一帧是服务器 12000，比已经给出去的 14000 小：不倒退
  assert.equal(clock.frozen, true);
  assert.equal(clock.now(8_000), 14_000);
  assert.equal(clock.now(60_000), 14_000);
  const ahead = createServerClock();
  ahead.observe(10_000, 4_000);
  assert.equal(ahead.now(5_000), 11_000);
  ahead.freeze(13_000, 5_000); // 最后一帧比已经给出去的 11000 大：停在 13000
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
  clock.observe(30_000, 24_000); // 断开期间收到的新帧不改停住的值，但更新时差（样本仍在 30 秒窗口里）
  assert.equal(clock.now(24_000), 11_000);
  clock.thaw();
  assert.equal(clock.frozen, false);
  assert.equal(clock.now(24_000), 30_000);
  assert.ok(clock.now(24_500) >= 30_000);
});

test('[E-02] 收到服务器时间之前问过 now，不锁住下限：本地时间比服务器晚很多，收到 hello 以后 now 跟着服务器走', () => {
  const clock = createServerClock();
  assert.equal(clock.now(5_000_000), 5_000_000, '没有依据时按本地时间给');
  clock.observe(1_000, 5_000_000); // 服务器时间远在本地时间之前（样例预览：录好的数据停在很久以前）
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
