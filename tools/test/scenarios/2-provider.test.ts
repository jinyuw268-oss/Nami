// 2-provider T3a: FakeSubAgentProvider (a) can be assigned and returned upon access (12 Section 5.5 2-16; 04b I'm sorry 8 Section).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProviderScenario } from '../../accept/support/provider-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-provider] FakeSubAgentProvider 分派并回传；provider=fake；无内置模型调用', async () => {
  const run = await runProviderScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('provider=fake')), run.notes.join('；'));
  assert.ok(run.notes.some((n) => n.includes('progress_reported')), run.notes.join('；'));
  assert.ok(run.notes.some((n) => n.includes('assignment.completed')), run.notes.join('；'));
  assert.ok(run.notes.some((n) => n.includes('out.txt')), run.notes.join('；'));
});
