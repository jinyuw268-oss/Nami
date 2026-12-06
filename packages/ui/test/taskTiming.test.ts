import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope } from '@product/protocol';
import { taskArtifacts } from '../src/store/select/taskArtifacts.js';
import { taskTiming } from '../src/store/select/taskTiming.js';
import { ROOT_EVENT_TYPES } from '../src/store/select/rootEvents.js';

// 07 Section 6.2: Time and output from event cache. Output segment not included in the cache.

const TASK = 'tsk_0123456789ABCDEFGHJKMNPQRS';
const ASG = 'asg_0123456789ABCDEFGHJKMNPQRS';

function ev(type: string, ts: number, data: object, scope: object = {}): EventEnvelope {
  return { type, ts, data, scope, seq: ts } as EventEnvelope;
}

test('[P2-13] 用时从第一次开工到完成，工具用 durationMs，进行中算到现在', () => {
  const events = [
    ev('assignment.created', 500, { assignmentId: ASG, taskId: TASK }),
    ev('assignment.started', 1_000, { assignmentId: ASG }),
    ev('tool.call_started', 1_100, { toolCallId: 'tcl_0123456789ABCDEFGHJKMNPQRS' }, { taskId: TASK }),
    ev('tool.call_finished', 1_600, { toolCallId: 'tcl_0123456789ABCDEFGHJKMNPQRS', durationMs: 500 }, { taskId: TASK }),
    ev('approval.requested', 1_200, { approvalId: 'apr_0123456789ABCDEFGHJKMNPQRS' }, { taskId: TASK }),
    ev('approval.resolved', 1_500, { approvalId: 'apr_0123456789ABCDEFGHJKMNPQRS' }, { taskId: TASK }),
    ev('task.completed', 2_000, { taskId: TASK }),
  ];
  assert.deepEqual(taskTiming(TASK, events, 9_000, false), { started: true, totalMs: 1_000, approvalMs: 300, waitingMs: 0, toolMs: 500 });
  const running = taskTiming(TASK, events.slice(0, 2), 1_800, true);
  assert.equal(running.totalMs, 800);
});

test('[P2-13] 产出取 artifact.recorded 的名字和副本', () => {
  const events = [
    ev('artifact.recorded', 3, { artifactId: 'art_0123456789ABCDEFGHJKMNPQRS', taskId: TASK, name: '甲产出', kind: 'text', blob: { hash: 'ab', size: 4, mime: 'text/plain' } }),
    ev('artifact.recorded', 4, { artifactId: 'art_22222222222222222222222222', taskId: 'tsk_99999999999999999999999999', name: '别的', kind: 'text' }),
  ];
  const rows = taskArtifacts(TASK, events);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.name, '甲产出');
  assert.equal(rows[0]?.blob?.hash, 'ab');
});

test('[P2-13] 根任务历史不含两种输出片段', () => {
  assert.equal(ROOT_EVENT_TYPES.includes('model.output_delta'), false);
  assert.equal(ROOT_EVENT_TYPES.includes('tool.output_delta'), false);
  assert.equal(ROOT_EVENT_TYPES.includes('task.completed'), true);
});
