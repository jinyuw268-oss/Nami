// 2-6 T3a: scene 2-fail (12 Section 5.5; 04b Section 6.5.FaultProxy blackhole○ Failed to call back to supervisor; interface T4 Wait.P2-13.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFailScenario } from '../../accept/support/fail-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-fail] 子 Agent blackhole 后失败回传主管；时限内；I-05', async () => {
  const run = await runFailScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.blackholed, '应吃到 blackhole');
  assert.ok(run.notes.some((n) => n.includes('task.failed')));
  assert.ok(run.notes.some((n) => n.includes('assignment.reported')));
  assert.ok(run.notes.some((n) => n.startsWith('I-05 ')));
});
