// 2-20 T3a：场景 2-pause（12 第 5.5 节；04b 第 10 节）。模型调用中、工具运行中、等批准时点暂停再继续；journal；显示 T4 后切片。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPauseScenario } from '../../accept/support/pause-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-pause] 模型调用中与工具运行中暂停后无新调用，继续后原委派做完；I-14', async () => {
  const run = await runPauseScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.deepEqual([...run.points], ['model', 'tool', 'approval']);
  assert.ok(run.notes.some((n) => n.includes('abortReason=paused')));
  assert.ok(run.notes.some((n) => n.includes('by=paused')));
  assert.ok(run.notes.some((n) => n.includes('[model] I-14 ')));
  assert.ok(run.notes.some((n) => n.includes('[tool] I-14 ')));
  assert.ok(run.notes.some((n) => n.includes('[model] I-07 pass')));
  assert.ok(run.notes.some((n) => n.includes('[tool] I-07 pass')));
  assert.ok(run.notes.some((n) => n.includes('暂停期间无新 model/tool started')));
  assert.ok(run.notes.some((n) => n.includes('继续链顺序')));
  assert.ok(run.notes.some((n) => n.includes('assignment.resumed')));
  assert.ok(run.notes.some((n) => n.includes('任务做完')));
});
