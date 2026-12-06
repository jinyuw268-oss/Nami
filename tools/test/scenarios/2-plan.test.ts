// 2-1 / 2-2 T3a: scene 2-plan (12 Section 5.5; 04b Section 4.2. No child prior to confirmation Agent Start work; delete, reassign, confirm landing in line with the program after changing the model.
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
