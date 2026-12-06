// Circumstances 1-notes End to End (12 Section 4.5 1-1): Really service, really do business, really write files in the work folder, recorded replay-check verify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notes } from '../../scenarios/1-notes.js';
import { isEvent, Scenario } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[1-1] 1-notes：默认 Agent 写出 notes.txt 并交付，任务完成，记录过全部不变量', async () => {
  const s = await Scenario.open({ root: ROOT, script: '1-notes' });
  try {
    const { taskId, events } = await notes(s);
    const types = events.map((e) => e.type);
    assert.ok(types.includes('task.completed'), `没完成：${types.slice(-12).join(', ')}`);
    assert.equal(fs.readFileSync(path.join(s.dirs.workspace, 'notes.txt'), 'utf8'), '1. 回复邮件\n2. 整理发票\n3. 写周报\n');
    const finished = events.filter((e) => e.type === 'tool.call_finished').length;
    assert.ok(finished >= 2, 'fs_write 和 deliver 各一次');
    assert.ok(events.some((e) => isEvent(e, 'task.created') && e.data.taskId === taskId));
    assert.deepEqual(s.scriptedViolations(), [], '脚本的 expect 全对上');
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({ error: report.error, broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked') }));
  } finally {
    await s.close();
  }
});
