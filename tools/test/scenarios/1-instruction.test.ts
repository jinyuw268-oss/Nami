// Circumstances 1-instruction End-to-end: really organized, really done. Make sure the instructions sent by the user are halfway into the next model call.
// The instructions before the first call to take the task are retried and the subsequent calls are no longer entered; the calculations are based on the actual assignment includedIn Just for the first time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { instructionsForTask, unseenInstructions } from '@product/projection';
import { FakeToolProvider, Gates } from '@product/testkit';
import { callsOf, instructWhileHeld, releaseUntilEnded, retryUntilEnded } from '../../scenarios/1-instruction.js';
import { replayWorld } from '../../scenarios/1-restart.js';
import { isEvent, Scenario } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('1-instruction：做到一半追加的指示进下一次模型调用；重试的新分派第一次调用带上它、之后不再列；记录过全部不变量', async () => {
  const gates = new Gates();
  const s = await Scenario.open({ root: ROOT, script: '1-instruction', providers: [new FakeToolProvider({ gates })] });
  try {
    const held = await instructWhileHeld(s, gates);
    assert.deepEqual(unseenInstructions(replayWorld(await s.events()), held.agentId).map((i) => i.seq), [held.seq], '闸门放开之前 Agent 还没看到这条指示');

    const first = await releaseUntilEnded(s, gates, held);
    assert.ok(first.some((e) => isEvent(e, 'task.failed') && e.data.taskId === held.taskId), `模型看到指示后交了 fail：${first.slice(-8).map((e) => e.type).join(', ')}`);
    const firstCalls = callsOf(first, held.assignmentId);
    assert.deepEqual(firstCalls.map((c) => c.data.input.includes.instructions), [[], [held.seq]], '指示进了它之后的那一次模型调用');
    const seen = firstCalls[1];
    assert.ok(seen !== undefined && seen.seq > held.seq);
    const listed = { callId: seen.data.callId, seq: seen.seq };
    assert.deepEqual(instructionsForTask(replayWorld(first), held.taskId).map((i) => ({ seq: i.seq, includedIn: i.includedIn })), [{ seq: held.seq, includedIn: listed }]);

    const retried = await retryUntilEnded(s, held);
    const created = retried.events.find((e) => isEvent(e, 'assignment.created') && e.data.assignmentId === retried.assignmentId);
    assert.ok(created !== undefined && isEvent(created, 'assignment.created'));
    assert.equal(created.data.reason, 'retry');
    assert.equal(created.data.inheritsFrom, held.assignmentId);
    assert.deepEqual(callsOf(retried.events, retried.assignmentId).map((c) => c.data.input.includes.instructions), [[held.seq], []], '新分派第一次调用列出带过来的指示，之后不再列（Z-437）');
    const world = replayWorld(retried.events);
    assert.deepEqual(instructionsForTask(world, held.taskId).map((i) => i.includedIn), [listed], 'includedIn 仍只记第一次');
    assert.equal(world.tasks[held.taskId]?.status.value, 'completed');
    assert.deepEqual(s.scriptedViolations(), [], '脚本的 expect 全对上');
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({ error: report.error, broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked') }));
  } finally {
    await s.close();
  }
});
