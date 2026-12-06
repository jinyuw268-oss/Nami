// 2-ask T3a: scene 2-ask (12 P2-06; 04b Section 7 Agent (a) The questions/responses between them are recorded and extrapolated to be available; held After the notification is finished undelivered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAskScenario } from '../../accept/support/ask-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-ask] 提问回答进记录且推算 answered；held 根结束后 undelivered', async () => {
  const run = await runAskScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('question')), run.notes.join('；'));
  assert.ok(run.notes.some((n) => n.includes('answered')), run.notes.join('；'));
  assert.ok(run.notes.some((n) => n.includes('undelivered')), run.notes.join('；'));
});
