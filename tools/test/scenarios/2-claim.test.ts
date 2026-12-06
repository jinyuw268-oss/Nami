// 2-5 T3a: scene 2-claim (12 Section 5.5; 04b Section 6.3, 6.4.... the submission failed + the supervisor claims to have completed; taskClaims; I-05.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runClaimScenario } from '../../accept/support/claim-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-claim] 子任务失败后主管声称完成；taskClaims；I-05', async () => {
  const run = await runClaimScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('task.failed')));
  assert.ok(run.notes.some((n) => n.includes('status_claimed')));
  assert.ok(run.notes.some((n) => n.includes('taskClaims')));
  assert.ok(run.notes.some((n) => n.startsWith('I-05 ')));
});
