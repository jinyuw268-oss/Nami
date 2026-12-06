import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOT_TIMEOUT_MS, encodePipeLine } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { BootGate, type BootOutcome } from '../../src/channel/boot.js';

// False start-up password: the text is FAKE-Start (only this way to submit hooks).
const BOOT_SECRET = `lgc_FAKE-${'A'.repeat(38)}`;
const bootLine = encodePipeLine({ type: 'boot', v: 1, bootSecret: BOOT_SECRET }).trimEnd();

function pending(gate: BootGate): { outcome: () => BootOutcome | undefined } {
  let result: BootOutcome | undefined;
  // void: result in result Read by test; wait No, no, no. It's a flaw. Make it an unprocessed rejection.
  void gate.wait().then((value) => {
    result = value;
  }, (error: unknown) => {
    throw error;
  });
  return { outcome: () => result };
}

test('[08 第 9.2 节] 第一行是合格的 boot：交出口令', async () => {
  const gate = new BootGate(new FakeClock());
  const seen = pending(gate);
  assert.equal(gate.result, undefined);
  gate.firstLine(bootLine);
  await Promise.resolve();
  assert.deepEqual(seen.outcome(), { ok: true, bootSecret: BOOT_SECRET });
  assert.deepEqual(gate.result, { ok: true, bootSecret: BOOT_SECRET });
});

test('[08 第 9.2 节] 5 秒内没收到：boot_secret_missing（超时）；差 1 毫秒不算', async () => {
  const clock = new FakeClock();
  const gate = new BootGate(clock);
  const seen = pending(gate);
  assert.equal(BOOT_TIMEOUT_MS, 5000);
  await clock.advance(BOOT_TIMEOUT_MS - 1);
  assert.equal(seen.outcome(), undefined);
  await clock.advance(1);
  assert.deepEqual(seen.outcome(), { ok: false, failure: 'boot_secret_missing', reason: 'timeout' });
});

test('[08 第 9.2 节] 第一行不是 boot：boot_secret_missing（not_boot）', async () => {
  const gate = new BootGate(new FakeClock());
  const seen = pending(gate);
  gate.firstLine(encodePipeLine({ type: 'stop', reason: 'user' }).trimEnd());
  await Promise.resolve();
  assert.deepEqual(seen.outcome(), { ok: false, failure: 'boot_secret_missing', reason: 'not_boot' });
});

test('[08 第 9.2 节] 第一行读不懂（不是 JSON、口令格式不对、太长）：unreadable_line', async () => {
  for (const feed of [
    (gate: BootGate) => gate.firstLine('not json'),
    (gate: BootGate) => gate.firstLine(JSON.stringify({ type: 'boot', v: 1, bootSecret: 'lgc_FAKE-short' })),
    (gate: BootGate) => gate.unreadable(),
  ]) {
    const gate = new BootGate(new FakeClock());
    const seen = pending(gate);
    feed(gate);
    await Promise.resolve();
    assert.deepEqual(seen.outcome(), { ok: false, failure: 'boot_secret_missing', reason: 'unreadable_line' });
  }
});

test('[08 第 9.3 节] 输入在 boot 之前就关了：boot_secret_missing（input_closed）', async () => {
  const gate = new BootGate(new FakeClock());
  const seen = pending(gate);
  gate.inputClosed();
  await Promise.resolve();
  assert.deepEqual(seen.outcome(), { ok: false, failure: 'boot_secret_missing', reason: 'input_closed' });
});

test('[08 第 9.2 节] 结果只交一次：之后再来的行、超时都不改它；计时随之取消', async () => {
  const clock = new FakeClock();
  const gate = new BootGate(clock);
  const seen = pending(gate);
  gate.firstLine(bootLine);
  gate.firstLine('not json');
  gate.inputClosed();
  await clock.advance(BOOT_TIMEOUT_MS * 2);
  assert.deepEqual(seen.outcome(), { ok: true, bootSecret: BOOT_SECRET });
  assert.equal(clock.pending(), 0);
});

test('[CR-06] wait 只能调一次；没调 wait 就给行是程序错误', () => {
  const gate = new BootGate(new FakeClock());
  pending(gate);
  assert.throws(() => gate.wait(), /只能调一次/);
  assert.throws(() => new BootGate(new FakeClock()).firstLine(bootLine), /先调 wait/);
});
