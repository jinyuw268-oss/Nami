import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { ToolCallId } from '@product/protocol';
import { callFingerprint, failingWarningNotice, LoopGuard, loopWarningNotice, resultFingerprint, type LoopCall } from '../src/index.js';

const H = 'a'.repeat(64);
let n = 0;
function call(over: Partial<LoopCall> = {}): LoopCall {
  n += 1;
  return { toolCallId: `tcl_${n}`, tool: 'cmd_run', argsHash: H, status: 'ok', resultText: '同样的输出', ...over };
}
const ids = (k: number): ToolCallId[] => Array.from({ length: k }, (_, i): ToolCallId => `tcl_${n - k + 1 + i}`);

test('04 4.7：调用指纹是工具名加 argsHash；结果指纹是成败加结果前 4 KB 的 UTF-8 字节的 SHA-256', () => {
  assert.equal(callFingerprint('cmd_run', H), `cmd_run:${H}`);
  const big = 'x'.repeat(4096);
  const digest = createHash('sha256').update(big).digest('hex');
  assert.equal(resultFingerprint(true, big + 'tail differs'), `ok:${digest}`);
  assert.equal(resultFingerprint(false, big), `error:${digest}`);
  assert.notEqual(resultFingerprint(true, '汉'.repeat(2000)), resultFingerprint(true, `${'汉'.repeat(1365)}a`));
});

test('04 4.7 repeat：调用和结果都相同，第 3 次提醒、第 5 次判定卡住，中间不重复提醒', () => {
  const g = new LoopGuard();
  assert.deepEqual(g.recordCall(call()), []);
  assert.deepEqual(g.recordCall(call()), []);
  assert.deepEqual(g.recordCall(call()), [{ level: 'warning', rule: 'repeat', count: 3, toolCallIds: ids(3) }]);
  assert.deepEqual(g.recordCall(call()), []);
  assert.deepEqual(g.recordCall(call()), [{ level: 'stuck', rule: 'repeat', count: 5, toolCallIds: ids(5) }]);
});

test('04 4.7 repeat：结果不同不算；pollable 的工具阈值加倍', () => {
  const g = new LoopGuard();
  for (let i = 0; i < 6; i += 1) assert.deepEqual(g.recordCall(call({ resultText: `第 ${i} 次` })), []);
  const p = new LoopGuard();
  const seen: string[] = [];
  for (let i = 0; i < 10; i += 1) for (const d of p.recordCall(call({ pollable: true }))) seen.push(`${i + 1}:${d.level}`);
  assert.deepEqual(seen, ['6:warning', '10:stuck']);
});

test('04 4.7：只数本委派最近 12 次工具调用', () => {
  const g = new LoopGuard();
  g.recordCall(call());
  g.recordCall(call());
  for (let i = 0; i < 10; i += 1) g.recordCall(call({ tool: 'fs_read', argsHash: String(i).repeat(64) }));
  assert.deepEqual(g.recordCall(call()), []);
});

test('04 4.7 failing：同一个调用指纹连续失败或被拒，第 3 次提醒、第 4 次判定卡住；中间成功一次就重数', () => {
  const g = new LoopGuard();
  assert.deepEqual(g.recordCall(call({ status: 'failed', resultText: 'e1' })), []);
  assert.deepEqual(g.recordCall(call({ status: 'ok', resultText: 'fine' })), []);
  assert.deepEqual(g.recordCall(call({ status: 'failed', resultText: 'e2' })), []);
  assert.deepEqual(g.recordCall(call({ tool: 'fs_read' })), []);
  const { resultText: _omit, ...rejected } = call({ status: 'rejected' });
  assert.deepEqual(g.recordCall(rejected), []);
  assert.deepEqual(g.recordCall(call({ status: 'failed', resultText: 'e3' })), [
    { level: 'warning', rule: 'failing', count: 3, toolCallIds: [`tcl_${n - 3}`, `tcl_${n - 1}`, `tcl_${n}`] },
  ]);
  const last = g.recordCall(call({ status: 'failed', resultText: 'e4' }));
  assert.deepEqual(last.map((d) => [d.level, d.rule, d.count]), [['stuck', 'failing', 4]]);
});

test('04 4.7：同一次调用同时满足两条时两条都报，判定卡住的排在前面', () => {
  const g = new LoopGuard();
  const failing = { status: 'failed' as const, resultText: '同样的错' };
  g.recordCall(call(failing));
  g.recordCall(call(failing));
  assert.deepEqual(g.recordCall(call(failing)).map((d) => `${d.level}:${d.rule}`), ['warning:repeat', 'warning:failing']);
  assert.deepEqual(g.recordCall(call(failing)).map((d) => `${d.level}:${d.rule}`), ['stuck:failing']);
});

test('04 4.7 text_only：连续两步只写文字且摘要值相同就提醒；判定卡住交给 3.4；中间有工具调用就重数', () => {
  const g = new LoopGuard();
  assert.equal(g.recordTextOnly(H), null);
  assert.deepEqual(g.recordTextOnly(H), { level: 'warning', rule: 'text_only', count: 2, toolCallIds: [] });
  assert.equal(g.recordTextOnly(H), null);
  assert.equal(g.recordTextOnly('b'.repeat(64)), null);
  g.recordCall(call());
  assert.equal(g.recordTextOnly('b'.repeat(64)), null);
});

test('04 4.7：提醒写进下一次调用的系统提示', () => {
  assert.equal(loopWarningNotice(3), '你已经连续 3 次做同一件事、结果相同。换个办法，或者调用 `fail` 说明卡在哪里。');
  assert.equal(failingWarningNotice(3), '同一个调用已经连续失败 3 次。换个办法，或者调用 `fail` 说明卡在哪里。');
});

test('04 4.7 failing：跳过、暂停、接管、停止、交给本人、重启造成的没执行不算失败，也不打断连续', () => {
  const g = new LoopGuard();
  g.recordCall(call({ status: 'failed', resultText: 'e1' }));
  const { resultText: _a, ...notRun } = call({ status: 'not_run' });
  assert.deepEqual(g.recordCall(notRun), []);
  const { resultText: _b, ...rejected } = call({ status: 'rejected' });
  g.recordCall(rejected);
  const { resultText: _c, ...again } = call({ status: 'not_run' });
  assert.deepEqual(g.recordCall(again), []);
  assert.deepEqual(g.recordCall(call({ status: 'failed', resultText: 'e3' })).map((d) => [d.rule, d.count, d.toolCallIds.length]), [['failing', 3, 3]]);
});
