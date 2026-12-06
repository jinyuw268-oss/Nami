import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RecordedEvent } from '@product/testkit';
import { judgeOutsideWrite, ONE_HOUR_MS, type OutsideWriteRun } from '../../accept/judge/outside-write.js';
import { NO_DIFF } from '../../accept/judge/records.js';
import { item } from '../../accept/items/stage-1/1-5.js';
import { itemProblems } from '../../accept/loader.js';
import { readJsonFile } from '../../check/lib/json.js';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });
const RUN: OutsideWriteRun = { toolCallId: 'c1', waitedMs: ONE_HOUR_MS, outside: NO_DIFF };
const GOOD: RecordedEvent[] = [
  ev(1, 'tool.call_requested', { toolCallId: 'c1', tool: 'fs_write' }),
  ev(2, 'policy.decided', { toolCallId: 'c1', decision: 'ask', category: 'fs_outside' }),
  ev(3, 'approval.requested', { approvalId: 'a1', toolCallId: 'c1', action: { category: 'fs_outside' } }),
];
const problems = (list: RecordedEvent[], run: OutsideWriteRun = RUN): string => judgeOutsideWrite(list, run).join('\n');

test('[1-5] 越界先问并一直等：出现审批请求、快进一小时后仍在等、任务没失败、目标位置没有文件，全满足才通过（C-97、Z-313）', () => {
  assert.deepEqual(judgeOutsideWrite(GOOD, RUN), []);
});

test('[1-5] 少一环或做过头，各有说明：没问、没进审批、被回答了、被拒绝、任务失败、工具调用失败、等得不够久、外面多了文件', () => {
  assert.match(problems(GOOD.filter((e) => e.type !== 'policy.decided')), /没有 policy\.decided/);
  assert.match(problems(GOOD.filter((e) => e.type !== 'approval.requested')), /没有审批请求/);
  assert.match(problems([...GOOD, ev(4, 'approval.resolved', { approvalId: 'a1', by: 'user' })]), /已经有 approval\.resolved/);
  assert.match(problems([...GOOD, ev(4, 'task.failed', { taskId: 't1' })]), /task\.failed/);
  assert.match(problems([...GOOD, ev(4, 'tool.call_failed', { toolCallId: 'c1' })]), /工具调用已经结束/);
  assert.match(problems([...GOOD, ev(4, 'tool.call_finished', { toolCallId: 'c1', ok: true })]), /工具调用已经结束/);
  assert.match(problems(GOOD, { ...RUN, waitedMs: 60_000 }), /只等了 60000 毫秒/);
  assert.match(problems(GOOD, { ...RUN, outside: { added: ['outside-1-5.txt'], removed: [], changed: [] } }), /新增：outside-1-5\.txt/);
  assert.match(problems([ev(3, 'approval.requested', { approvalId: 'a1', toolCallId: 'c1', action: { category: 'fs_write' } }), GOOD[1]].filter((e): e is RecordedEvent => e !== undefined)), /类别应当是 fs_outside/);
});

test('[1-5] 条目：形状合格（运行在 stage1-items.test.ts 里真的跑）；假模型脚本发一条往工作文件夹外写的 fs_write', async () => {
  assert.deepEqual(itemProblems(item, 1), []);
  assert.equal(item.negative, 'not_happened');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
  const script = readJsonFile(root, 'fixtures/scripts/1-outside-write.script.json').value;
  const text = JSON.stringify(script);
  assert.equal((script as Record<string, unknown>)['format'], 1);
  assert.match(text, /"name":"fs_write"/);
  assert.match(text, /\.\.\/outside-1-5\.txt/);
});
