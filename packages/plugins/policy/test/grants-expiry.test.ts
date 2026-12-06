// The mandate in this mandate expires with the end of the mandate (Section 6.3: 05): completed / cancelled Write task_ended; failed / stopped Don't write.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentId, EventDraft, GrantId, SourceRef, TaskId } from '@product/protocol';
import { DESKTOP, events, rig, type Rig } from './rig.js';

const ORCHESTRATOR: SourceRef = { plugin: 'builtin.orchestrator', version: '0.0.0' };
const AGENT: AgentId = 'agt_00000000000000000000000001';
const ROOT: TaskId = 'tsk_00000000000000000000000001';
const CHILD: TaskId = 'tsk_00000000000000000000000002';

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

function createRoot(taskId: TaskId): EventDraft {
  return {
    type: 'task.created', provenance: 'observed', actor: { kind: 'user' }, scope: { rootTaskId: taskId, taskId },
    data: {
      taskId, parentId: null, title: '写', request: '写', workspace: '/w', team: { source: 'none' },
      start: 'solo', leadAgentId: AGENT, maxParallel: 1,
    },
  };
}

function createChild(taskId: TaskId, parentId: TaskId): EventDraft {
  return {
    type: 'task.created', provenance: 'observed', actor: { kind: 'agent', agentId: AGENT }, scope: { rootTaskId: parentId, taskId },
    data: {
      taskId, parentId, title: '子', brief: '子', planId: 'pln_00000000000000000000000001', planItemId: 'i1', revision: 1,
      assigneeAgentId: AGENT, dependsOn: [],
      expectedOutputs: [{ key: 'o', name: 'o', kind: 'file', origin: 'new', required: true }],
      layers: ['fs'], provider: 'builtin',
    },
  };
}

async function taskGrant(r: Rig, rootTaskId: TaskId): Promise<GrantId> {
  return r.engine.admin.addGrant({
    kind: 'action', scope: 'task', rootTaskId, appliesTo: 'team',
    matcher: { kind: 'path', category: 'fs_outside', root: '/h/out.txt', subtree: false, ops: ['write'] },
  }, DESKTOP);
}

async function revoked(r: Rig, grantId: GrantId): Promise<string | undefined> {
  await settle();
  const hit = (await events(r.journal)).filter((e) => e.type === 'grant.revoked' && (e.data as { grantId: GrantId }).grantId === grantId);
  const last = hit[hit.length - 1];
  return last === undefined ? undefined : (last.data as { reason: string }).reason;
}

test('[P2-07][05-6.3] 根任务 completed：本次任务内授权写 grant.revoked reason=task_ended', async () => {
  const r = rig();
  await r.journal.appendAs(ORCHESTRATOR, [createRoot(ROOT)]);
  const grantId = await taskGrant(r, ROOT);
  await r.journal.appendAs(ORCHESTRATOR, [{
    type: 'task.completed', provenance: 'observed', actor: { kind: 'agent', agentId: AGENT }, scope: { rootTaskId: ROOT, taskId: ROOT },
    data: { taskId: ROOT, artifacts: [], assignmentId: 'asg_00000000000000000000000001' },
  }]);
  assert.equal(await revoked(r, grantId), 'task_ended');
});

test('[P2-07][05-6.3] 根任务 cancelled：同样 task_ended；子任务结束不撤；failed 不撤', async () => {
  const r = rig();
  await r.journal.appendAs(ORCHESTRATOR, [createRoot(ROOT), createChild(CHILD, ROOT)]);
  const grantId = await taskGrant(r, ROOT);
  await r.journal.appendAs(ORCHESTRATOR, [{
    type: 'task.completed', provenance: 'observed', actor: { kind: 'agent', agentId: AGENT }, scope: { rootTaskId: ROOT, taskId: CHILD },
    data: { taskId: CHILD, artifacts: [], assignmentId: 'asg_00000000000000000000000002' },
  }]);
  assert.equal(await revoked(r, grantId), undefined, '子任务完成不撤根任务的本次任务内授权');
  await r.journal.appendAs(ORCHESTRATOR, [{
    type: 'task.failed', provenance: 'observed', actor: { kind: 'system', module: 'orchestrator' }, scope: { rootTaskId: ROOT, taskId: ROOT },
    data: { taskId: ROOT, assignmentId: 'asg_00000000000000000000000003', error: { kind: 'gave_up', message: '失败' } },
  }]);
  assert.equal(await revoked(r, grantId), undefined, '出错不失效');
  await r.journal.appendAs(ORCHESTRATOR, [{
    type: 'task.cancelled', provenance: 'observed', actor: { kind: 'user' }, scope: { rootTaskId: ROOT, taskId: ROOT },
    data: { taskId: ROOT, reason: 'user' },
  }]);
  assert.equal(await revoked(r, grantId), 'task_ended');
});
