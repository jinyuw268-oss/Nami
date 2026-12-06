// 2-14 T3a: scene 2-stop (12 Section 5.5; 04b Section 10.3; 11 Section 7.2.
// Three points: approval is pending, tools are running, complete Checking (in progress)MemoryJournal.hold- Hold it!assignment.completed Stop it again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStopScenario } from '../../accept/support/stop-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-stop] 三个时点停止后无新调用；complete 核对中不会既完成又取消；I-14', async () => {
  const run = await runStopScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.deepEqual([...run.points], ['approval', 'tool', 'complete']);
  for (const point of ['approval', 'tool', 'complete'] as const) {
    assert.ok(run.notes.some((n) => n.includes(`[${point}] I-14 `)), run.notes.join('；'));
    assert.ok(run.notes.some((n) => n.includes(`[${point}]`) && n.includes('停后无新 model/tool started')), run.notes.join('；'));
  }
  assert.ok(run.notes.some((n) => n.includes('[complete]') && n.includes('不会既完成又取消')), run.notes.join('；'));
  assert.equal(run.notes.some((n) => n.includes('complete 核对中时点未跑')), false);
});
