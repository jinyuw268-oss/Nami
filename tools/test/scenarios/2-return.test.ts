// 2-return T3a: scene 2-return (04b I'm sorry 6.6 Section).B returns completed A;Same amount reopened With new assignments; end of period replay-check verify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runReturnScenario } from '../../accept/support/return-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-return] 乙退回已完成的甲，甲改完乙再完成；replay-check verify', async () => {
  const run = await runReturnScenario(ROOT);
  assert.deepEqual(run.problems, [], [...run.problems, ...run.notes].join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('task.reopened')));
  assert.ok(run.notes.some((n) => n.includes('reason=reopened')));
  assert.ok(run.notes.some((n) => n.includes('被退回')));
  assert.ok(run.notes.some((n) => n.includes('replay-check verify 通过')));
});
