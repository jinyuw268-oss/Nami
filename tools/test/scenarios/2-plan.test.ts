// 2-1 / 2-2 T3a：场景 2-plan（12 第 5.5 节；04b 第 4.2 节）。确认前无子 Agent 开工；删项、改派、换模型后确认落地与方案一致。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPlanScenario } from '../../accept/support/plan-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-plan] 确认前无子 Agent 开工；修订删项/改派/换模型后确认与方案一致', async () => {
  const run = await runPlanScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('确认前无子 Agent 开工')));
  assert.ok(run.notes.some((n) => n.includes('修订后确认落地')));
});
