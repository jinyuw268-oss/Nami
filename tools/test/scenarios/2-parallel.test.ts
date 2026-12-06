// 2-3 / 2-7 T3a：场景 2-parallel（12 第 5.5 节；04b 第 5.1–5.3 节）。甲乙重叠、丙晚于甲；每任务一条 initial；I-07。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runParallelScenario } from '../../accept/support/parallel-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-parallel] 甲乙重叠、丙晚于甲；每任务一条 initial；I-07', async () => {
  const run = await runParallelScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('甲乙执行区间重叠')));
  assert.ok(run.notes.some((n) => n.includes('丙在甲完成之后开工')));
  assert.ok(run.notes.some((n) => n.includes('I-07 通过')));
});
