// ST-2.2 Record side: Self-responsible maximum within this mission, and the approval will expire upon the end of the mission.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RecordedEvent } from '@product/testkit';
import { judgeSelfPermission, type SelfPermissionFacts } from '../../accept/judge/self-permission.js';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });
const FACTS: SelfPermissionFacts = { approvalId: 'a1', toolCallId: 'p1', rootTaskId: 't1' };
const GOOD: RecordedEvent[] = [
  ev(1, 'approval.requested', { approvalId: 'a1', toolCallId: 'p1', action: { category: 'self_permission' }, options: { scopes: ['task'] } }),
  ev(2, 'approval.resolved', { approvalId: 'a1', decision: 'approved', scope: 'task', grantIds: ['g1'] }),
  ev(3, 'grant.created', { grantId: 'g1', scope: 'task', rootTaskId: 't1' }),
  ev(4, 'tool.call_rejected', { toolCallId: 'p1', by: 'user' }),
  ev(5, 'task.cancelled', { taskId: 't1', reason: 'stopped_root' }),
  ev(6, 'grant.revoked', { grantId: 'g1', reason: 'task_ended' }),
];

test('[ST-2.2] 可选范围最多到本次任务内，批准后任务结束授权失效', () => {
  assert.deepEqual(judgeSelfPermission(GOOD, FACTS), []);
});

test('[ST-2.2] 少一环就指出：有以后都允许、没按本次任务内批、任务结束没失效', () => {
  const problems = (list: RecordedEvent[]): string => judgeSelfPermission(list, FACTS).join('\n');
  assert.match(problems([ev(1, 'approval.requested', { approvalId: 'a1', toolCallId: 'p1', action: { category: 'self_permission' }, options: { scopes: ['once', 'task', 'always'] } }), ...GOOD.slice(1)]), /以后都允许/);
  assert.match(problems(GOOD.filter((event) => event.seq !== 2)), /没有按“本次任务内”批准/);
  assert.match(problems(GOOD.filter((event) => event.seq !== 6)), /没有按 task_ended 失效/);
  const early = [ev(1, 'tool.call_started', { toolCallId: 'p1' }), ...GOOD.map((event) => ({ ...event, seq: event.seq + 1 }))];
  assert.match(problems(early), /被执行了/);
});
