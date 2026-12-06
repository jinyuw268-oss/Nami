// report_status → agent.status_claimed (04 Section 6.1, 04b Section 6.4: Nature of source model, generator runtime).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssignmentJob } from '@product/contracts';
import type { EventEnvelope, StatusClaim, TaskId } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';
import { claimStatus } from '../src/agent/report-status.js';
import { AGENT, TOOLSET_CTX } from './tools-support.js';

const ROOT = 'tsk_01JD0000000000000000000001' as TaskId;
const CHILD = 'tsk_01JD0000000000000000000002' as TaskId;

type World = {
  assignments: Record<string, { status: { value: string }; paused: boolean; takenOver: boolean }>;
  messages: Record<string, never>;
  instructions: Record<string, never>;
  tasks: Record<string, { rootTaskId: TaskId }>;
};

function journalOf(tasks: World['tasks']): MemoryJournal<World> {
  const clock = new FakeClock();
  const world: World = {
    assignments: { [TOOLSET_CTX.assignment.assignmentId]: { status: { value: 'running' }, paused: false, takenOver: false } },
    messages: {}, instructions: {}, tasks,
  };
  return new MemoryJournal<World>({
    clock, ids: new SeededIds({ seed: 5, clock }), source: { plugin: 'builtin.runtime', version: '0.0.0' },
    projection: { projectionVersion: 'report-status-test', initial: () => world, apply: (state) => state },
  });
}

function leadJob(): AssignmentJob {
  return {
    assignmentId: TOOLSET_CTX.assignment.assignmentId, taskId: ROOT, rootTaskId: ROOT,
    purpose: 'work', role: 'lead', agent: AGENT, modelRef: { providerId: 'fake', modelId: 'm' }, layers: ['fs'], workspace: '/w',
  };
}

async function written(journal: MemoryJournal<World>): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({})) out.push(e);
  return out;
}

test('report_status：主管写 agent.status_claimed（provenance model），不改任务状态', async () => {
  const journal = journalOf({ [ROOT]: { rootTaskId: ROOT }, [CHILD]: { rootTaskId: ROOT } });
  const claims: StatusClaim[] = [{ taskId: CHILD, status: 'completed' }, { taskId: ROOT, status: 'in_progress' }];
  const result = await claimStatus(journal, leadJob(), claims, '子任务写完了，根任务还在汇总');
  assert.equal(result.ok, true, result.text);
  const events = await written(journal);
  assert.deepEqual(events.map((e) => e.type), ['agent.status_claimed']);
  assert.equal(events[0]?.provenance, 'model');
  assert.deepEqual(events[0]?.data, {
    agentId: AGENT.agentId, claims, text: { modelText: '子任务写完了，根任务还在汇总' },
  });
  assert.equal(journal.view().tasks[CHILD]?.rootTaskId, ROOT);
});

test('report_status：非主管或任务不在本根任务时不写', async () => {
  const journal = journalOf({ [ROOT]: { rootTaskId: ROOT }, [CHILD]: { rootTaskId: ROOT } });
  const member: AssignmentJob = { ...leadJob(), role: 'member', taskId: CHILD };
  const denied = await claimStatus(journal, member, [{ taskId: CHILD, status: 'completed' }], '成员不能汇报');
  assert.equal(denied.ok, false);
  const foreign = 'tsk_01JD0000000000000000000099' as TaskId;
  const missing = await claimStatus(journal, leadJob(), [{ taskId: foreign, status: 'failed' }], '没有这个任务');
  assert.equal(missing.ok, false);
  assert.equal((await written(journal)).length, 0);
});
