// Your instructions are extrapolated (04 Section 4.3; 04b Section 15 InstructionState The key is the serial number of the event. It's open.I-04 Based on the tests.
// intervention.instruction_added And with a note.approval.resolved One each; first time in the list model.call_started It's...includes.instructions Just remember.includedIn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, EventEnvelope, EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import { instructionsForAgent, instructionsForRoot, instructionsForTask, unseenInstructions, type InstructionState } from '../src/rules/instructions.js';
import { readWorldSnapshot } from '../src/snapshot.js';
import { event } from './support/events.js';

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const ROOT = `tsk_${ULID}R0`;
const T1 = `tsk_${ULID}T1`;
const T2 = `tsk_${ULID}T2`;
const A = `agt_${ULID}A1`;
const B = `agt_${ULID}A2`;
const ASG1 = `asg_${ULID}S1`;
const APR = `apr_${ULID}P1`;
const MODEL = { providerId: 'fake', modelId: 'm' };
const callId = (n: number): string => `mdl_${ULID}C${n}`;

type Step = [EventType, JsonValue] | [EventType, JsonValue, Partial<EventEnvelope>];
function run(steps: readonly Step[]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data, extra], i): Projected<WorldState> => projection.apply(state, { ...event(i + 1, type, data), ...extra }), projection.initial());
}
function instructionOf(state: Projected<WorldState>, seq: number): InstructionState {
  const found = state.instructions[seq];
  assert.ok(found, `第 ${seq} 条没有进指示`);
  return found;
}

const instruct = (agentId: AgentId, text: string, target: JsonValue, scope: EventEnvelope['scope'] = { rootTaskId: ROOT, taskId: T1, agentId }): Step =>
  ['intervention.instruction_added', { agentId, text, target, urgent: false }, { scope }];
const callStarted = (n: number, instructions: number[]): Step => ['model.call_started', {
  callId: callId(n), modelRef: MODEL, wireFormat: 'test.scripted', purpose: 'step',
  input: { manifest: { hash: 'a'.repeat(64), size: 2, mime: 'application/json' }, wire: { hash: 'b'.repeat(64), size: 2, mime: 'application/json' },
    includes: { instructions, messages: [], reports: [], notices: [] }, estInputTokens: 10 },
  redactions: 0, attempt: 1,
}];
const requested: Step = ['approval.requested', { approvalId: APR, kind: 'tool_call', agentId: B, rootTaskId: ROOT, route: 'user', subject: { kind: 'tool_call', stage: 'pre' } }];
const resolved = (answer: JsonValue, scope: EventEnvelope['scope'] = {}): Step => ['approval.resolved', { approvalId: APR, decision: 'approved', by: 'user', answer }, { scope }];

test('“立即”照抄 urgent；没写或不是布尔当 false；审批附言是 false（01 第 7.2 节，Z-488）', () => {
  const now = run([['intervention.instruction_added', { agentId: A, text: '马上', target: { taskId: T1 }, urgent: true }]]);
  assert.equal(instructionOf(now, 1).urgent, true);
  const later = run([instruct(A, '不急', { taskId: T1 })]);
  assert.equal(instructionOf(later, 1).urgent, false);
  const missing = run([['intervention.instruction_added', { agentId: A, text: '甲', target: { taskId: T1 } }]]);
  assert.equal(instructionOf(missing, 1).urgent, false);
  const junk = run([['intervention.instruction_added', { agentId: A, text: '乙', target: { taskId: T1 }, urgent: 'yes' }]]);
  assert.equal(instructionOf(junk, 1).urgent, false);
  const note = run([requested, resolved({ kind: 'approve', note: '附一句' })]);
  assert.equal(instructionOf(note, 2).urgent, false);
});

test('[I-20] instruction_added 建一条 kind=instruction 的指示：键是事件序号，scope 里的任务和根任务照抄，还没有 includedIn', () => {
  const state = run([['service.started', {}], instruct(A, '改用 B 方案', { taskId: T1 })]);
  assert.deepEqual(Object.keys(state.instructions), ['2']);
  assert.deepEqual(instructionOf(state, 2), { seq: 2, ts: 2_000, kind: 'instruction', agentId: A, taskId: T1, rootTaskId: ROOT, text: '改用 B 方案', urgent: false });
});

test('instruction_added：带附件照抄 userAttachments；scope 没有任务时从目标取（目标是委派就取它所属的任务）', () => {
  const attachment = { blob: { hash: 'c'.repeat(64), size: 3, mime: 'image/png' }, name: 'a.png', ref: 'att:cccccccccccc', kind: 'image' };
  const state = run([
    ['task.created', { taskId: ROOT, parentId: null, title: 't', request: 'r', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: A, maxParallel: 1 }],
    ['assignment.created', { assignmentId: ASG1, taskId: ROOT, assigneeAgentId: A, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin', reason: 'initial', modelRef: MODEL, layers: [] }],
    ['intervention.instruction_added', { agentId: A, text: '', target: { assignmentId: ASG1 }, urgent: true, userAttachments: [attachment] }],
    ['intervention.instruction_added', { agentId: A, text: '看看', target: { taskId: T2 }, urgent: false }],
  ]);
  const withAttachment = instructionOf(state, 3);
  assert.deepEqual(withAttachment.userAttachments, [attachment]);
  assert.equal(withAttachment.taskId, ROOT);
  assert.equal(withAttachment.rootTaskId, ROOT);
  assert.equal(withAttachment.text, '');
  assert.equal(instructionOf(state, 4).taskId, T2);
  assert.equal(instructionOf(state, 4).rootTaskId, undefined);
  assert.equal(instructionOf(state, 4).userAttachments, undefined);
});

test('[I-20] 第一次被列进 includes.instructions 的那次调用记在 includedIn（callId 和 call_started 的序号）；之后再列不改', () => {
  const state = run([
    instruct(A, '一', { taskId: T1 }), instruct(A, '二', { taskId: T1 }),
    callStarted(1, [1]), callStarted(2, [1, 2]),
  ]);
  assert.deepEqual(instructionOf(state, 1).includedIn, { callId: callId(1), seq: 3 });
  assert.deepEqual(instructionOf(state, 2).includedIn, { callId: callId(2), seq: 4 });
});

test('includes.instructions 里列了不存在的序号、不是指示的序号：不建、不报错', () => {
  const state = run([['service.started', {}], callStarted(1, [1, 99])]);
  assert.deepEqual(state.instructions, {});
});

test('带附言的 approval.resolved 建一条 kind=approval_note：agentId 取审批所属的 Agent，附言当 text', () => {
  const state = run([requested, resolved({ kind: 'approve', scope: { kind: 'once' }, note: '只改这一处' }, { taskId: T1 })]);
  assert.deepEqual(instructionOf(state, 2), { seq: 2, ts: 2_000, kind: 'approval_note', agentId: B, taskId: T1, rootTaskId: ROOT, text: '只改这一处', urgent: false });
});

test('拒绝时的附言也算；审批请求没写 Agent 时取事件 scope 里的 Agent', () => {
  const state = run([
    ['approval.requested', { approvalId: APR, kind: 'budget', rootTaskId: ROOT, route: 'user', subject: { kind: 'budget' } }],
    resolved({ kind: 'deny', note: '别再花钱' }, { agentId: A }),
  ]);
  const note = instructionOf(state, 2);
  assert.equal(note.kind, 'approval_note');
  assert.equal(note.agentId, A);
  assert.equal(note.rootTaskId, ROOT);
});

test('没有附言（缺、空串）、回答不带附言、作废、找不到 Agent：都不建指示', () => {
  assert.deepEqual(run([requested, resolved({ kind: 'approve', scope: { kind: 'once' } })]).instructions, {});
  assert.deepEqual(run([requested, resolved({ kind: 'deny', note: '' })]).instructions, {});
  assert.deepEqual(run([requested, resolved({ kind: 'handover_done' })]).instructions, {});
  assert.deepEqual(run([requested, ['approval.resolved', { approvalId: APR, decision: 'aborted', by: 'service_restart' }]]).instructions, {});
  const orphan = run([['approval.resolved', { approvalId: APR, decision: 'denied', by: 'user', answer: { kind: 'deny', note: '不行' } }]]);
  assert.deepEqual(orphan.instructions, {});
});

test('同一条审批第二次 resolved（已经定下来）不再建附言', () => {
  const state = run([requested, resolved({ kind: 'deny', note: '一' }), resolved({ kind: 'deny', note: '二' })]);
  assert.deepEqual(Object.keys(state.instructions), ['2']);
});

test('附言的序号也能被列进 includes.instructions，记 includedIn', () => {
  const state = run([requested, resolved({ kind: 'deny', note: '不行' }), callStarted(1, [2])]);
  assert.deepEqual(instructionOf(state, 2).includedIn, { callId: callId(1), seq: 3 });
});

test('读法：发给某个 Agent、还没有 includedIn 的，按序号排；某个任务的全部；某个根任务的全部', () => {
  const state = run([
    instruct(A, '一', { taskId: T1 }), instruct(B, '二', { taskId: T2 }, { rootTaskId: ROOT, taskId: T2, agentId: B }),
    instruct(A, '三', { taskId: T1 }), instruct(A, '四', { taskId: T2 }, { rootTaskId: ROOT, taskId: T2, agentId: A }),
    callStarted(1, [1]),
  ]);
  assert.deepEqual(unseenInstructions(state, A).map((i) => i.seq), [3, 4]);
  assert.deepEqual(unseenInstructions(state, B).map((i) => i.seq), [2]);
  assert.deepEqual(unseenInstructions(state, `agt_${ULID}ZZ`), []);
  assert.deepEqual(instructionsForAgent(state, A).map((i) => i.seq), [1, 3, 4]);
  assert.deepEqual(instructionsForTask(state, T1).map((i) => i.seq), [1, 3]);
  assert.deepEqual(instructionsForTask(state, T2).map((i) => i.seq), [2, 4]);
  assert.deepEqual(instructionsForRoot(state, ROOT).map((i) => i.seq), [1, 2, 3, 4]);
  assert.deepEqual(instructionsForRoot(state, `tsk_${ULID}ZZ`), []);
});

test('读法按序号数值排：第 10 条排在第 9 条之后', () => {
  const steps: Step[] = Array.from({ length: 10 }, (_, i): Step => instruct(A, `第${i + 1}条`, { taskId: T1 }));
  assert.deepEqual(unseenInstructions(run(steps), A).map((i) => i.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('推算版本里有 instructions；快照核对认得这个领域，条目不是对象就不合格', () => {
  const projection = createWorldProjection({ checkBasis: true });
  assert.match(projection.projectionVersion, /instructions@2/);
  const state = run([instruct(A, '一', { taskId: T1 })]);
  const snapshot = { atSeq: state.headSeq, projectionVersion: state.projectionVersion, state };
  assert.equal(readWorldSnapshot(snapshot).ok, true);
  const broken = readWorldSnapshot({ ...snapshot, state: { ...state, instructions: { 1: 'x' } } });
  assert.equal(broken.ok, false);
});

test('数据格式不对（call_started 没有 input、instruction_added 没有 target）：当没列、不建归属，推算照样推完（格式是 I-02 的事，I-04 要能推完整份记录）', () => {
  const state = run([
    ['intervention.instruction_added', { agentId: A, text: '甲' }],
    ['model.call_started', { callId: callId(1), attempt: 1 }],
    ['model.call_started', { callId: callId(2), attempt: 1, input: {} }],
  ]);
  assert.deepEqual(instructionOf(state, 1), { seq: 1, ts: 1_000, kind: 'instruction', agentId: A, text: '甲', urgent: false });
  assert.equal(state.headSeq, 3);
});

test('数据格式不对（call_started 没有 input、instruction_added 没有 target）：当没列、不建归属，推算照样推完（格式是 I-02 的事，I-04 要能推完整份记录）', () => {
  const state = run([
    ['intervention.instruction_added', { agentId: A, text: '甲' }],
    ['model.call_started', { callId: callId(1), attempt: 1 }],
    ['model.call_started', { callId: callId(2), attempt: 1, input: {} }],
  ]);
  assert.deepEqual(instructionOf(state, 1), { seq: 1, ts: 1_000, kind: 'instruction', agentId: A, text: '甲', urgent: false });
  assert.equal(state.headSeq, 3);
});
