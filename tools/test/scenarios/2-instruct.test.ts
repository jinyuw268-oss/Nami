// 2-13 journal: scene 2-instruct (12 Section 5.5; 04b Section 10.1. Dialogue view, etc.P2-14.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInstructScenario } from '../../accept/support/instruct-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-instruct] 带目标的补充指示进入该子任务的下一次模型调用；I-20', async () => {
  const run = await runInstructScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('urgent 已记下')));
  assert.ok(run.notes.some((n) => n.includes('下一次模型调用列入了这条指示')));
  assert.ok(run.notes.some((n) => n.includes('I-20 pass')));
});
