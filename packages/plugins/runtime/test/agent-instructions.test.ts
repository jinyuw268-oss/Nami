// User's instructions are in context (04 Section 4.3, 4.8): next call to this assigned model inbox, Row includes.instructions Let's see.includedIn
// Only for this task or assignment; retry, reassignment, return to the assignment with all the instructions that have been seen before the mission.builtin.runtime- That's a good guess.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssignmentId, ModelCallStartedData, TaskId } from '@product/protocol';
import { inboxInstruction } from '../src/agent/index.js';
import {
  assembly, draft, eventsOf, facadeOf, orchestratorHost, ORCH_ACTOR, MODEL, soloStarted, SPEC, startPlugins, texts, USER, type Assembly, type Solo,
} from './plugin-rig.js';

const DELIVER = { name: 'deliver', args: { summary: '整理好了' } };

/** scope and the same goals (presumably first taken)scope Tasks). */
async function instruct(a: Assembly, solo: Solo, text: string, target: { assignmentId: AssignmentId } | { taskId: TaskId }): Promise<number> {
  const scope = 'taskId' in target ? { rootTaskId: solo.taskId, taskId: target.taskId, agentId: SPEC.agentId } : solo.scope;
  await a.journal.append([draft('intervention.instruction_added', { agentId: SPEC.agentId, text, target, urgent: false }, USER, scope)]);
  return a.journal.head();
}

async function startedCalls(a: Assembly): Promise<ModelCallStartedData[]> {
  return (await eventsOf(a.journal)).filter((e) => e.type === 'model.call_started').map((e) => e.data as ModelCallStartedData);
}

test('[P1-18] 开工前给的指示进第一次调用的 inbox（【用户的指示】）并列进 includes.instructions，下一次不再列；对着别的任务说的不进', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ text: '先看看' }, { toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const mine = await instruct(a, solo, '只整理 2024 年的', { assignmentId: solo.assignmentId });
  await instruct(a, solo, '别的任务的话', { taskId: a.ids.next('tsk') });
  assert.deepEqual(await facadeOf(a).start(solo.job, orchestratorHost(a, solo, [])).done, { outcome: 'completed' });

  const [first, second] = await startedCalls(a);
  assert.deepEqual(first?.input.includes.instructions, [mine]);
  assert.deepEqual(second?.input.includes.instructions, []);
  const sent = texts(model.gateway()?.calls[0]);
  assert.ok(sent.includes('【用户的指示】\n只整理 2024 年的'));
  assert.ok(!sent.some((t) => t.includes('别的任务的话')));
  assert.equal(a.journal.view().instructions[mine]?.includedIn?.callId, first?.callId);
});

test('重试的新委派：开头带上用户对这个任务说过、上一任看过的指示（instructions 段，带时间），第一次调用列进 includes，之后不再列（Z-437）', async () => {
  const a = assembly();
  const { model } = await startPlugins(a, [{ toolCalls: [DELIVER] }, { text: '先看看' }, { toolCalls: [DELIVER] }]);
  const solo = await soloStarted(a);
  const seq = await instruct(a, solo, '只整理 2024 年的', { taskId: solo.taskId });
  assert.deepEqual(await facadeOf(a).start(solo.job, orchestratorHost(a, solo, [])).done, { outcome: 'completed' });

  const assignmentId = a.ids.next('asg');
  const scope = { ...solo.scope, assignmentId };
  await a.journal.append([draft('assignment.created', {
    assignmentId, taskId: solo.taskId, assigneeAgentId: SPEC.agentId, requester: { kind: 'user' }, purpose: 'work', attempt: 2, provider: 'builtin', reason: 'retry',
    modelRef: MODEL, layers: ['fs'],
  }, USER, scope)]);
  await a.journal.append([draft('assignment.started', { assignmentId }, ORCH_ACTOR, scope)]);
  const retry: Solo = { ...solo, assignmentId, scope, job: { ...solo.job, assignmentId } };
  assert.deepEqual(await facadeOf(a).start(retry.job, orchestratorHost(a, retry, [])).done, { outcome: 'completed' });

  const call = model.gateway()?.calls[1];
  const carried = call?.messages.find((m) => m.label?.kind === 'instructions');
  const text = carried?.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n') ?? '';
  assert.match(text, /【用户对这个任务的指示】/);
  assert.match(text, /2026-09-21 14:13 UTC/);
  assert.match(text, /只整理 2024 年的/);
  const calls = await startedCalls(a);
  assert.deepEqual(calls[1]?.input.includes.instructions, [seq]);
  assert.deepEqual(calls[2]?.input.includes.instructions, []);
  assert.equal(a.journal.view().instructions[seq]?.includedIn?.callId, calls[0]?.callId);
});

test('审批时附的话当指示进 inbox，标“审批时附的话”', () => {
  const m = inboxInstruction({ seq: 7, ts: 0, kind: 'approval_note', agentId: SPEC.agentId, text: '下次先问我' });
  assert.deepEqual(m.label, { kind: 'inbox.instruction', ref: '7' });
  assert.deepEqual(m.content, [{ type: 'text', text: '【用户的指示（审批时附的话）】\n下次先问我' }]);
});
