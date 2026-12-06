// 2-4 T3a: scene 2-handoff (12 Section 5.5; 04b Section 6.7. Accr., B/C. Manager; output to top artifact.recorded; I-26.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runHandoffScenario } from '../../accept/support/handoff-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-handoff] 甲→丙、乙/丙→主管的交接与产出；I-26', async () => {
  const run = await runHandoffScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('甲→丙交接')));
  assert.ok(run.notes.some((n) => n.includes('乙→主管交接')));
  assert.ok(run.notes.some((n) => n.includes('丙→主管交接')));
  assert.ok(run.notes.some((n) => n.includes('I-26 通过')));
});
