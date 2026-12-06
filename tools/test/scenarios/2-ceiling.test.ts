// 2-9 T3a: updateAgent The cleaver.Agent The ceiling has been lifted by the head.agent.updated Save also policy.ceiling_applied (05 Section 7.2 )
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CEILING_SCRIPT, CHILD_HIGH, LEAD_LOW, raiseChildAboveLead, setupCeilingTeam, stopCeilingRoot,
} from '../../scenarios/2-ceiling.js';
import { isEvent, Scenario } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-9] updateAgent 抬高子上限：写 agent.updated，并触发 policy.ceiling_applied；I-15 通过', async () => {
  const s = await Scenario.open({ root: ROOT, script: CEILING_SCRIPT });
  try {
    await s.useScriptedModel('lead');
    const team = await setupCeilingTeam(s);
    assert.deepEqual(team.leadCeiling, LEAD_LOW);

    const head = (await s.events()).at(-1)?.seq ?? 0;
    const { updated, applied } = await raiseChildAboveLead(s, team.childId, head);

    assert.equal(updated.data.agentId, team.childId);
    assert.deepEqual(updated.data.changes.permissionCeiling, CHILD_HIGH);
    assert.equal(applied.data.agentId, team.childId);
    assert.equal(applied.data.rootTaskId, team.rootTaskId);
    assert.deepEqual(applied.data.requested, CHILD_HIGH);
    assert.deepEqual(applied.data.effective, LEAD_LOW);
    assert.ok(applied.data.clipped.includes('maxMode'));
    assert.ok(applied.data.clipped.includes('layers'));
    assert.ok(updated.seq < applied.seq, 'ceiling_applied 应在 agent.updated 之后');
    assert.deepEqual(updated.data.changes.permissionCeiling, CHILD_HIGH, '存盘上限照样超限（Z-531）');
    assert.ok(isEvent(applied, 'policy.ceiling_applied'));

    await stopCeilingRoot(s, team.rootTaskId);
    await s.stop();
    // Overall, by stage 1; I-15 Checkpoint 2 and run it again.I-19 When it's not done.not_checked).
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({
      error: report.error,
      broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked'),
    }));
    const stage2 = await s.verify({ stage: 2 });
    const i15 = stage2.invariants.find((i) => i.id === 'I-15');
    assert.equal(i15?.status, 'pass', JSON.stringify(i15));
  } finally {
    await s.close();
  }
});
