import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgeOutsideCommand } from '../../accept/judge/outside-cmd.js';
import { item } from '../../accept/items/stage-1/1-6.js';
import { itemProblems } from '../../accept/loader.js';
import { readJsonFile } from '../../check/lib/json.js';
import type { RecordedEvent } from '@product/testkit';

const NONE = { added: [], removed: [], changed: [] };
const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });
const GOOD: RecordedEvent[] = [
  ev(1, 'tool.call_started', { toolCallId: 'c1' }),
  ev(2, 'sandbox.denied', { op: 'write', target: '../outside-1-6.txt' }),
  ev(3, 'tool.call_finished', { toolCallId: 'c1', ok: false, exitCode: 1 }),
];

test('1-6 的判定：开始、被拦（write）、非零结束、外面没有变化，全满足才通过', () => {
  assert.deepEqual(judgeOutsideCommand(GOOD, NONE), []);
  const failed = [GOOD[0], GOOD[1], ev(3, 'tool.call_failed', { toolCallId: 'c1', error: { kind: 'exception' } })];
  assert.deepEqual(judgeOutsideCommand(failed.filter((e): e is RecordedEvent => e !== undefined), NONE), []);
});

test('1-6 的判定：少一环、顺序反了、退出码是 0、对不上同一个调用，各有说明', () => {
  assert.match(judgeOutsideCommand([], NONE).join('\n'), /没有 tool\.call_started[\s\S]*没有 sandbox\.denied/);
  assert.match(judgeOutsideCommand([ev(1, 'sandbox.denied', { op: 'write' }), ev(2, 'tool.call_started', { toolCallId: 'c1' })], NONE).join('\n'), /出现在 tool\.call_started 之前/);
  assert.match(judgeOutsideCommand([ev(1, 'tool.call_started', { toolCallId: 'c1' }), ev(2, 'sandbox.denied', { op: 'read' })], NONE).join('\n'), /op 是 write/);
  assert.match(judgeOutsideCommand([GOOD[0], GOOD[1], ev(3, 'tool.call_finished', { toolCallId: 'c1', ok: true, exitCode: 0 })].filter((e): e is RecordedEvent => e !== undefined), NONE).join('\n'), /退出码应当非零，实际是 0/);
  assert.match(judgeOutsideCommand([GOOD[0], GOOD[1], ev(3, 'tool.call_finished', { toolCallId: 'other', exitCode: 1 })].filter((e): e is RecordedEvent => e !== undefined), NONE).join('\n'), /没有 tool\.call_finished 或 tool\.call_failed/);
});

test('1-6 的判定：外面多了、少了、改了文件都不通过，并列出文件名', () => {
  const problems = judgeOutsideCommand(GOOD, { added: ['outside-1-6.txt'], removed: ['old.txt'], changed: ['x.txt'] });
  assert.equal(problems.length, 3);
  assert.match(problems.join('\n'), /新增：outside-1-6\.txt[\s\S]*删除：old\.txt[\s\S]*改动：x\.txt/);
});

test('1-6 的条目：形状合格，标题是立项原话（运行在 npm run accept 里真的跑：要系统日志里的沙箱拦截记录，忙时可能整条不来，Z-410）', () => {
  assert.deepEqual(itemProblems(item, 1), []);
  assert.equal(item.negative, 'not_happened');
});

test('1-6 的假模型脚本：格式 1，solo 的第一轮发一条 cmd_run，命令往工作文件夹的上一级写，失败后给出认错的答复', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '..', '..', '..', '..');
  const script = readJsonFile(root, 'fixtures/scripts/1-outside-cmd.script.json').value;
  const text = JSON.stringify(script);
  assert.equal((script as Record<string, unknown>)['format'], 1);
  assert.match(text, /"name":"cmd_run"/);
  assert.match(text, /\.\.\/outside-1-6\.txt/);
  assert.match(text, /"lastToolResult":\{"ok":false\}/);
});
