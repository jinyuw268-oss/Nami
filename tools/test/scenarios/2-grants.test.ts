// 2-11 T3a: cross-border writings permitted within the current mandate / thereafter (Section 6.2, 6.3, 6.5; fileWorker The real deal after approval.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { taskEnded } from '../../scenarios/1-notes.js';
import {
  approveScope, GRANTS_FILE, GRANTS_SCRIPT, nextOutsideAsk, revokeGrant, secondWriteAllowed,
  TASK_A, TASK_B, TASK_C, TASK_D,
} from '../../scenarios/2-grants.js';
import { isEvent, Scenario, USER } from '../../scenarios/harness.js';
import { startSolo } from '../../scenarios/1-notes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

function outside(s: Scenario): string {
  return path.join(path.dirname(s.dirs.workspace), GRANTS_FILE);
}

test('[2-11] 本次任务内：同路径本任务不再问；结束后 task_ended 撤销；下一任务再问；以后都跨任务；撤销后再问', async () => {
  // Within Process LocalFs: written on a decision-based release after approval (without real sandboxes); fileWorker Service only onceWritable That path.
  const s = await Scenario.open({ root: ROOT, script: GRANTS_SCRIPT });
  try {
    await s.useScriptedModel('solo');
    const taskA = await startSolo(s, TASK_A);
    const first = await nextOutsideAsk(s, taskA);
    assert.equal(fs.existsSync(outside(s)), false, '批准前工作文件夹外没有文件');
    const taskGrant = await approveScope(s, first, 'task');
    assert.equal(fs.readFileSync(outside(s), 'utf8'), 'task-a-1\n');

    const second = await secondWriteAllowed(s, first);
    const secondAsk = second.some((e) => isEvent(e, 'approval.requested') && e.data.toolCallId !== first.toolCallId);
    assert.equal(secondAsk, false, '本次任务内第二次同路径不应再问');
    const allowed = second.find((e) => isEvent(e, 'policy.decided') && e.data.toolCallId !== first.toolCallId && e.data.decision === 'allow');
    assert.ok(allowed !== undefined && isEvent(allowed, 'policy.decided'));
    assert.equal(allowed.data.rule, 'allow.grant');
    assert.equal(allowed.data.grantId, taskGrant.grantId);
    assert.equal(fs.readFileSync(outside(s), 'utf8'), 'task-a-2\n');

    await s.until(taskEnded(taskA));
    const ended = await s.until((all) => all.some((e) => isEvent(e, 'grant.revoked') && e.data.grantId === taskGrant.grantId));
    const taskRevoked = ended.find((e) => isEvent(e, 'grant.revoked') && e.data.grantId === taskGrant.grantId);
    assert.ok(taskRevoked !== undefined && isEvent(taskRevoked, 'grant.revoked'), '根任务结束后应写 grant.revoked');
    assert.equal(taskRevoked.data.reason, 'task_ended');

    const taskB = await startSolo(s, TASK_B);
    const again = await nextOutsideAsk(s, taskB, taskRevoked.seq);
    assert.ok(again.approvalId !== first.approvalId, '下一任务应再问');
    const alwaysGrant = await approveScope(s, again, 'always');
    await s.until(taskEnded(taskB));

    const taskC = await startSolo(s, TASK_C);
    const afterAlwaysSeq = again.events.at(-1)?.seq ?? 0;
    const afterAlways = await s.until((all) => {
      const decided = all.find((e) => isEvent(e, 'policy.decided') && e.seq > afterAlwaysSeq
        && e.data.decision === 'allow' && e.data.rule === 'allow.grant' && e.data.grantId === alwaysGrant.grantId);
      const asked = all.some((e) => isEvent(e, 'approval.requested') && e.seq > afterAlwaysSeq);
      return decided !== undefined || asked || taskEnded(taskC)(all);
    });
    assert.equal(afterAlways.some((e) => isEvent(e, 'approval.requested') && e.seq > afterAlwaysSeq), false, '以后都允许后新任务不应再问');
    assert.equal(fs.readFileSync(outside(s), 'utf8'), 'task-c\n');
    await s.until(taskEnded(taskC));

    await revokeGrant(s, alwaysGrant.grantId);
    const userRevoked = (await s.events()).find((e) => isEvent(e, 'grant.revoked') && e.data.grantId === alwaysGrant.grantId && e.data.reason === 'user');
    assert.ok(userRevoked !== undefined && isEvent(userRevoked, 'grant.revoked'), 'revokeGrant 应写 grant.revoked reason=user');

    const taskD = await startSolo(s, TASK_D);
    const last = await nextOutsideAsk(s, taskD, userRevoked.seq);
    assert.ok(last.approvalId !== again.approvalId, '撤销后下一任务应再问');
    await s.orchestrator().stop({ kind: 'root', rootTaskId: taskD }, USER);
    await s.until(taskEnded(taskD));
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({ error: report.error, broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked') }));
  } finally {
    await s.close();
  }
});
