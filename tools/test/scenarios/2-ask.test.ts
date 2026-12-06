// 2-ask T3a：场景 2-ask（12 P2-06；04b 第 7 节）。Agent 之间提问/回答进记录且推算可得；held 通知根结束后 undelivered。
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
