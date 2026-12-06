import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD_TIMEOUTS, DEFAULT_RETRY_POLICY, LOCAL_TIMEOUTS, decideRetry, resolveTimeouts, retryTimeouts } from '../src/policy.js';

const MID = { next: () => 0.5 };
const LOW = { next: () => 0 };
const HIGH = { next: () => 0.999999 };

test('03 6.2：云端、本地的默认超时；合成顺序 模型 > 服务商 > 目录条目 > 默认', () => {
  assert.deepEqual(CLOUD_TIMEOUTS, { connectMs: 15_000, noResponseMs: 60_000, firstOutputMs: 600_000, totalMs: 3_600_000 });
  assert.deepEqual(LOCAL_TIMEOUTS, { connectMs: 60_000, noResponseMs: 300_000, firstOutputMs: 600_000, totalMs: 3_600_000 });
  assert.deepEqual(resolveTimeouts('local', [{ noResponseMs: 30_000 }, { noResponseMs: 45_000, connectMs: 5_000 }, undefined, { totalMs: 10 }]),
    { connectMs: 5_000, noResponseMs: 30_000, firstOutputMs: 600_000, totalMs: 10 });
  assert.deepEqual(resolveTimeouts('cloud', []), CLOUD_TIMEOUTS);
});

test('03 6.3：重试时 connectMs 取配置值与 10 秒中较小的，其余不变', () => {
  assert.equal(retryTimeouts(CLOUD_TIMEOUTS).connectMs, 10_000);
  assert.equal(retryTimeouts({ ...CLOUD_TIMEOUTS, connectMs: 3_000 }).connectMs, 3_000);
  assert.equal(retryTimeouts(LOCAL_TIMEOUTS).noResponseMs, 300_000);
});

test('network 还没收到输出、连接超时：最多 2 次，等 1 秒、2 秒，不加随机', () => {
  const at = (retriesSoFar: number, kind: 'network' | 'timeout' = 'network') =>
    decideRetry({ kind, retriesSoFar, hadOutput: false, connectTimeout: kind === 'timeout' }, DEFAULT_RETRY_POLICY, HIGH);
  assert.deepEqual([at(0), at(1), at(2)], [{ retry: true, delayMs: 1_000 }, { retry: true, delayMs: 2_000 }, { retry: false, retryable: true }]);
  assert.deepEqual(at(0, 'timeout'), { retry: true, delayMs: 1_000 });
});

test('network 已收到部分输出：只重试 1 次；无响应、首段输出、总时长超时不自动重试', () => {
  const after = (retriesSoFar: number) => decideRetry({ kind: 'network', retriesSoFar, hadOutput: true, connectTimeout: false }, DEFAULT_RETRY_POLICY, MID);
  assert.deepEqual([after(0), after(1)], [{ retry: true, delayMs: 1_000 }, { retry: false, retryable: true }]);
  assert.deepEqual(decideRetry({ kind: 'timeout', retriesSoFar: 0, hadOutput: false, connectTimeout: false }, DEFAULT_RETRY_POLICY, MID),
    { retry: false, retryable: true });
});

test('rate_limit 5、15、45 秒，overloaded 2、8、30 秒，各加减 20%；随机数取中间就是原值', () => {
  const d = (kind: 'rate_limit' | 'overloaded', retriesSoFar: number, random = MID) =>
    decideRetry({ kind, retriesSoFar, hadOutput: false, connectTimeout: false }, DEFAULT_RETRY_POLICY, random);
  assert.deepEqual([0, 1, 2].map((n) => d('rate_limit', n)), [5_000, 15_000, 45_000].map((delayMs) => ({ retry: true, delayMs })));
  assert.deepEqual([0, 1, 2].map((n) => d('overloaded', n)), [2_000, 8_000, 30_000].map((delayMs) => ({ retry: true, delayMs })));
  assert.deepEqual(d('rate_limit', 3), { retry: false, retryable: true });
  assert.deepEqual(d('rate_limit', 0, LOW), { retry: true, delayMs: 4_000 });
  assert.deepEqual(d('rate_limit', 0, HIGH), { retry: true, delayMs: 6_000 });
});

test('服务商给了等待时间就照它等、不加随机；超过 120 秒不自动等，按最终失败（retryable=true）', () => {
  const d = (retryAfterMs: number) => decideRetry({ kind: 'overloaded', retriesSoFar: 0, hadOutput: false, connectTimeout: false, retryAfterMs }, DEFAULT_RETRY_POLICY, HIGH);
  assert.deepEqual(d(7_000), { retry: true, delayMs: 7_000 });
  assert.deepEqual(d(120_000), { retry: true, delayMs: 120_000 });
  assert.deepEqual(d(120_001), { retry: false, retryable: true });
});

test('其他种类不重试；会过去的种类（network、timeout、rate_limit、overloaded）标可重试，其余不可', () => {
  const d = (kind: 'auth' | 'quota' | 'protocol' | 'cancelled') => decideRetry({ kind, retriesSoFar: 0, hadOutput: false, connectTimeout: false }, DEFAULT_RETRY_POLICY, MID);
  for (const kind of ['auth', 'quota', 'protocol', 'cancelled'] as const) assert.deepEqual(d(kind), { retry: false, retryable: false }, kind);
});
