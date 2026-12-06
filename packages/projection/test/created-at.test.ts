// Tasks, assignments, tools to call the serial number and time to create the event (like MessageState It's...seq, ts): The interface dialogue line is rowed in rows, without the state of the state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const ROOT = `tsk_${ULID}R0`;
const CHILD = `tsk_${ULID}T1`;
const AGENT = `agt_${ULID}AG`;
const ASG = `asg_${ULID}A1`;
const CALL = `tcl_${ULID}T1`;
const MODEL = { providerId: 'fake', modelId: 'm' };

type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i): Projected<WorldState> => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}

const STEPS: Step[] = [
  ['task.created', { taskId: ROOT, parentId: null, title: '写', request: '写', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: AGENT, maxParallel: 1 }],
  ['task.created', {
    taskId: CHILD, parentId: ROOT, title: '子', brief: '说明', planId: `pln_${ULID}P1`, planItemId: 'i1', revision: 1, assigneeAgentId: AGENT, dependsOn: [],
    expectedOutputs: [], layers: [], provider: 'builtin',
  }],
  ['assignment.created', { assignmentId: ASG, taskId: ROOT, assigneeAgentId: AGENT, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin', reason: 'initial', modelRef: MODEL, layers: [] }, { ts: 7_000 }],
  ['assignment.started', { assignmentId: ASG }],
  ['tool.call_requested', { toolCallId: CALL, agentId: AGENT, tool: 'echo', summary: '回声', argsHash: 'h' }, { scope: { assignmentId: ASG }, ts: 9_500 }],
  ['tool.call_started', { toolCallId: CALL, summary: '回声', startedAt: 10_000 }],
  ['tool.call_finished', { toolCallId: CALL }],
  ['assignment.completed', { assignmentId: ASG, artifacts: [], via: 'deliver' }],
  ['task.completed', { taskId: ROOT, artifacts: [], assignmentId: ASG }],
];

test('任务带创建那条 task.created 的序号和时间（根任务、子任务一样），之后的状态变化不改它', () => {
  const state = run(STEPS);
  assert.equal(state.tasks[ROOT]?.seq, 1);
  assert.equal(state.tasks[ROOT]?.ts, 1_000);
  assert.equal(state.tasks[CHILD]?.seq, 2);
  assert.equal(state.tasks[CHILD]?.ts, 2_000);
  assert.equal(state.tasks[ROOT]?.status.value, 'completed');
});

test('委派带 assignment.created 的序号和时间，开工、完成不改它', () => {
  const state = run(STEPS);
  assert.equal(state.assignments[ASG]?.seq, 3);
  assert.equal(state.assignments[ASG]?.ts, 7_000);
  assert.equal(state.assignments[ASG]?.status.value, 'completed');
});

test('工具调用带 tool.call_requested 的序号和时间，开始、结束不改它', () => {
  const state = run(STEPS);
  assert.equal(state.toolCalls[CALL]?.seq, 5);
  assert.equal(state.toolCalls[CALL]?.ts, 9_500);
  assert.equal(state.toolCalls[CALL]?.status.value, 'finished');
});

test('推算版本：tasks、assignments、toolCalls 的规则版本各升一', () => {
  assert.match(createWorldProjection().projectionVersion, /assignments@2,.*tasks@4,.*toolCalls@4/);
});
