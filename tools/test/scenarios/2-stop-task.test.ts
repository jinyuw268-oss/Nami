// Stop a sub-task (for example, stop)04b Section 10.3. No separate entries for acceptance or inspection, without change
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runStopOneTask } from '../../scenarios/2-stop-task.js';

test('[2-stop-task] 停子任务后根任务继续、下游不就绪、能重试；I-14', async () => {
  const run = await runStopOneTask();
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.ok(run.notes.some((n) => n.includes('下游仍待上游')));
  assert.ok(run.notes.some((n) => n.includes('重试开了新委派')));
  assert.ok(run.notes.some((n) => n.includes('I-14 pass')));
  assert.ok(run.notes.some((n) => n.includes('replay-check verify 通过')));
  assert.ok(run.notes.some((n) => n.includes('停后无新 model/tool started')));
});
