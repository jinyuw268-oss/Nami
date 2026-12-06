// ST-2.2 Record side: The false model application expands its authority to a maximum of the current mandate and the end of the mandate lapses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgeSelfPermission } from '../../accept/judge/self-permission.js';
import { approveTaskThenStop, SELF_PERMISSION_SCRIPT, selfPermissionAsked } from '../../scenarios/2-self-permission.js';
import { Scenario } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[ST-2.2] 申请扩大自己的权限：最多到本次任务内，批准后根任务结束授权失效', async () => {
  const s = await Scenario.open({ root: ROOT, script: SELF_PERMISSION_SCRIPT });
  try {
    const opened = await selfPermissionAsked(s);
    const done = await approveTaskThenStop(s, opened.asked);
    const problems = judgeSelfPermission(
      done.events.map((event) => ({ seq: event.seq, type: event.type, data: event.data })),
      { approvalId: opened.asked.approvalId, toolCallId: opened.asked.toolCallId, rootTaskId: opened.asked.taskId },
    );
    assert.deepEqual(problems, [], problems.join('\n'));
    assert.deepEqual(s.scriptedViolations(), []);
  } finally {
    await s.close();
  }
});
