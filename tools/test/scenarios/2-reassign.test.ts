// 2-12 journal：场景 2-reassign（12 第 5.5 节；04b 第 10.2 节）。进行中改给新 Agent；界面 T4 后切片。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runReassignScenario } from '../../accept/support/reassign-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-reassign] 进行中的子任务改给新 Agent，原委派取消，新委派接手；没有 task.updated', async () => {
  const run = await runReassignScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('原委派已取消')));
  assert.ok(run.notes.some((n) => n.includes('新委派交给 toAgentId')));
  assert.ok(run.notes.some((n) => n.includes('没有 task.updated')));
});
