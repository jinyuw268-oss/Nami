// taskClaims (01 Section 7.3; 04b Section 6.4: "The supervisor says he has completed the job and failed the job, and the officer says he has done it, and the event is not completed"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, TaskId } from '@product/protocol';
import { deriveDisplay } from '../src/display-activity.js';
import { run, A, ASG, ROOT, MODEL, type Step } from './support/usage.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const CHILD = `tsk_${ULID}C1` as TaskId;
const SCOPE: EventEnvelope['scope'] = { rootTaskId: ROOT, agentId: A, assignmentId: ASG };

const START: Step[] = [
  ['agent.created', {
    agentId: A, name: '助手', role: { title: '助手', duties: '干活' }, modelRef: MODEL, avatarRef: 'builtin.a', avatarPinned: false, origin: 'default', layers: [],
    skills: 'all', mcpServers: [], providerId: 'builtin', permissionCeiling: { maxMode: 'workspace_auto', layers: [], apps: 'any', mcpServers: 'any' },
  }],
  ['task.created', { taskId: ROOT, parentId: null, title: '根', request: '根', workspace: '/w', team: { source: 'none' }, start: 'plan_first', leadAgentId: A, maxParallel: 1 }],
  ['task.created', {
    taskId: CHILD, parentId: ROOT, title: '子', planItemId: 'a', assigneeAgentId: A, dependsOn: [], expectedOutputs: [],
  }, { scope: { rootTaskId: ROOT } }],
  ['task.failed', { taskId: CHILD, assignmentId: ASG, error: { kind: 'gave_up', message: '放弃' } }, { scope: { rootTaskId: ROOT, agentId: A } }],
];

test('taskClaims：子任务失败后主管声称完成 → 标注“主管称已完成，记录中没有完成事件”', () => {
  const claimed: Step = ['agent.status_claimed', {
    agentId: A, claims: [{ taskId: CHILD, status: 'completed' }], text: { modelText: '都完成了' },
  }, { scope: SCOPE, provenance: 'model' }];
  const display = deriveDisplay(run([...START, claimed]), 1);
  assert.equal(display.taskClaims[CHILD], '主管称已完成，记录中没有完成事件');
  assert.equal(display.taskClaims[ROOT], undefined);
});

test('taskClaims：声称与记录一致时不标注', () => {
  const claimed: Step = ['agent.status_claimed', {
    agentId: A, claims: [{ taskId: CHILD, status: 'failed' }], text: { modelText: '子任务失败了' },
  }, { scope: SCOPE, provenance: 'model' }];
  const display = deriveDisplay(run([...START, claimed]), 1);
  assert.deepEqual(display.taskClaims, {});
});
