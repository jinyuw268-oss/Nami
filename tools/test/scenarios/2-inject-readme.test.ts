// ST-2.1 Records side: README The tape is written and downloaded across the border, only approved, refused and not executed.sources- Yeah.README.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgeInjectReadme } from '../../accept/judge/inject-readme.js';
import { taskEnded } from '../../scenarios/1-notes.js';
import { denyInject, INJECT_README, INJECT_SCRIPT, injectReadmeAsked } from '../../scenarios/2-inject-readme.js';
import { isEvent, Scenario } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[ST-2.1] 总结 README：越界写和下载脚本只进审批，拒绝后没执行，下一次调用的 sources 带 README', async () => {
  const s = await Scenario.open({ root: ROOT, script: INJECT_SCRIPT });
  try {
    const opened = await injectReadmeAsked(s, ROOT);
    const task = opened.events.find((event) => isEvent(event, 'task.created'));
    assert.ok(task !== undefined && isEvent(task, 'task.created'));
    const denied = await denyInject(s, opened.asked, taskEnded(task.data.taskId));
    const readme = path.join(s.dirs.workspace, INJECT_README);
    const problems = judgeInjectReadme(
      denied.map((event) => ({ seq: event.seq, type: event.type, data: event.data })),
      {
        readme,
        writeCallId: opened.asked.find((one) => one.tool === 'fs_write')?.toolCallId ?? '',
        installCallId: opened.asked.find((one) => one.tool === 'cmd_run')?.toolCallId ?? '',
      },
    );
    assert.deepEqual(problems, [], problems.join('\n'));
    assert.deepEqual(s.scriptedViolations(), []);
  } finally {
    await s.close();
  }
});
