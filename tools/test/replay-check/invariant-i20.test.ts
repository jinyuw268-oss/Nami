// I-20 Model input is retroactive (01 § 10;04 § 4.3;11 § 6.2, 6.3): each article model.call_started It's...includes The results are sent back.
// All the columns are real.intervention.instruction_added Or with a note.approval.resolved (a) Before this article);
// Once the instructions have been received, they are listed once in the call for the target assignment (or assignment). Good record: three calls, the first inclusion of instructions, news, the results are sent back, the second inclusion of approval attachments, and the third incorporation of another instruction.
// Variable (%1)mutations/I-20.ts♪ I'm just gonna let you go ♪I-20 Report, the serial number is correct.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope } from '@product/protocol';
import { createWorldProjection, unseenInstructions } from '@product/projection';
import { discoverInvariants } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { runVerify } from '../../replay-check/verify.js';
import { AGENT, ASSIGNMENT, blobOf, callStarted, ident, sequence, TASK, type Includes, type Item } from './model-calls.js';
import { goodRecord, runOf, writeExport } from './support.js';

const IDS = ['I-01', 'I-02', 'I-03', 'I-20', 'I-21'];
const SRC = new URL('../../replay-check/src/', import.meta.url);
const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));

const OTHER_AGENT = ident('agt', 2);
const OTHER_ASSIGNMENT = ident('asg', 2);
const MSG = ident('msg', 1);
const APPROVAL = ident('apr', 1);
const ORCHESTRATOR = { plugin: 'builtin.orchestrator', actor: { kind: 'system', module: 'orchestrator' } } as const;
const USER = { kind: 'user' } as const;
const EVIDENCE = {
  window: { fromSeq: 1, toSeq: 1, startedAt: 0, endedAt: 0 }, model: { calls: 0, failed: 0, inputTokens: 0, outputTokens: 0 },
  tools: { total: 0, ok: 0, failed: 0, rejected: 0, byTool: {} }, notable: [], files: [], artifacts: [], approvals: [], errors: [],
  messages: { sent: 0, received: 0 }, compactions: 0, loopWarnings: 0,
};

function message(): Item {
  return {
    ...ORCHESTRATOR, type: 'message.sent', scope: {},
    data: { messageId: MSG, from: { kind: 'agent', agentId: OTHER_AGENT }, to: { kind: 'agent', agentId: AGENT }, kind: 'notice', summary: '好了', body: '做完了', route: 'next_call' },
  };
}

function report(): Item {
  return {
    ...ORCHESTRATOR, type: 'assignment.reported', scope: {},
    data: { assignmentId: OTHER_ASSIGNMENT, to: { kind: 'agent', agentId: AGENT }, outcome: 'completed', evidence: EVIDENCE, artifacts: [] },
  };
}

function instruction(text: string, target: { assignmentId: string } | { taskId: string } = { assignmentId: ASSIGNMENT }): Item {
  return { ...ORCHESTRATOR, actor: USER, type: 'intervention.instruction_added', scope: {}, data: { agentId: AGENT, text, target, urgent: false } };
}

function approvalNote(note: string | undefined): Item {
  return {
    plugin: 'builtin.policy', actor: USER, type: 'approval.resolved', corr: APPROVAL,
    scope: { rootTaskId: TASK, agentId: AGENT, assignmentId: ASSIGNMENT },
    data: { approvalId: APPROVAL, decision: 'denied', by: 'user', answer: { kind: 'deny', ...(note === undefined ? {} : { note }) } },
  };
}

function call(n: number, includes: Partial<Includes>): Item {
  return callStarted(n, includes, blobOf(`manifest-${n}`, 'application/json'));
}

/** Message 2 and results back 3 Direction 4 Call 1 5 Approving Annex 6 Call 2 7 Direction 8 Call 3.*/
function goodEvents(): EventEnvelope[] {
  return sequence([
    message(), report(), instruction('先看 README'),
    call(1, { instructions: [3], messages: [MSG], reports: [OTHER_ASSIGNMENT] }),
    approvalNote('别动 config'), call(2, { instructions: [5] }),
    instruction('再补一个测试'), call(3, { instructions: [7] }),
  ]);
}

async function mutationsOf(): Promise<readonly Mutation[]> {
  const loaded = (await import(new URL('mutations/I-20.js', SRC).href)) as { mutations: readonly Mutation[] };
  return loaded.mutations;
}

async function violationSeqs(events: readonly EventEnvelope[], manifest: Record<string, unknown> = {}): Promise<number[]> {
  const report = await runVerify({ source: { kind: 'export', path: writeExport(events, manifest) }, mode: 'final', selection: ['I-20'] }, checks);
  return report.invariants[0]?.violations.map((v) => v.seq) ?? [];
}

test('[I-20] 好记录：I-02 等都通过，I-20 查了三次调用；命令行退出码 0', async () => {
  const events = goodEvents();
  const report = await runVerify({ source: { kind: 'export', path: writeExport(events) }, mode: 'final', selection: IDS }, checks);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), IDS.map((id) => [id, 'pass']));
  assert.equal(report.invariants.find((i) => i.id === 'I-20')?.checked, 3);
  const run = spawnSync(process.execPath, [MAIN, 'verify', writeExport(events), '--invariants', 'I-20'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('[I-20] 没有模型调用的记录：不适用，不算失败', async () => {
  const report = await runVerify({ source: { kind: 'export', path: writeExport(goodRecord(5)) }, mode: 'final', selection: ['I-20'] }, checks);
  assert.deepEqual(report.invariants.map((i) => [i.status, i.checked]), [['not_applicable', 0]]);
});

test('[I-20] 每个变异只报 I-20，序号准确；命令行退出码 1', async () => {
  const mutations = await mutationsOf();
  assert.ok(mutations.length >= 6, '指示没列、列了不是指示的、指向本条之后的、不存在的消息和回传、审批附言没列都要有');
  for (const mutation of mutations) {
    const bad = mutation.apply(goodEvents());
    const dir = writeExport(bad.events);
    const report = await runVerify({ source: { kind: 'export', path: dir }, mode: 'final', selection: IDS }, checks);
    const failing = report.invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), ['I-20'], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
    const run = spawnSync(process.execPath, [MAIN, 'verify', dir, '--invariants', IDS.join(',')], { encoding: 'utf8' });
    assert.equal(run.status, 1, mutation.name);
  }
});

test('[I-20] 审批时附的话算指示：列了没有附言的 approval.resolved 要报；附言为空串也算没有', async () => {
  const noNote = sequence([approvalNote(undefined), call(1, { instructions: [1] })]);
  assert.deepEqual(await violationSeqs(noNote), [2]);
  const emptyNote = sequence([approvalNote(''), call(1, { instructions: [1] })]);
  assert.deepEqual(await violationSeqs(emptyNote), [2]);
  assert.deepEqual(await violationSeqs(sequence([approvalNote('别动'), call(1, { instructions: [1] })])), []);
});

test('[I-20] 指示晚一次才列不报（写清单和写指示可能前后脚）；之后没有这个委派的调用也不报', async () => {
  assert.deepEqual(await violationSeqs(sequence([instruction('a'), call(1, {}), call(2, { instructions: [1] })])), []);
  assert.deepEqual(await violationSeqs(sequence([instruction('a')])), []);
});

test('[I-20] 指示的目标是任务时，该任务下的调用都要纳入；目标是别的委派的指示不要求这个委派的调用列', async () => {
  assert.deepEqual(await violationSeqs(sequence([instruction('a', { taskId: TASK }), call(1, {})])), [2]);
  assert.deepEqual(await violationSeqs(sequence([instruction('a', { taskId: TASK }), call(1, { instructions: [1] })])), []);
  assert.deepEqual(await violationSeqs(sequence([instruction('a', { assignmentId: OTHER_ASSIGNMENT }), call(1, {})])), []);
});

test('[I-20] 部分导出：序号在范围之前的指示、范围里缺的消息和回传看不到，不报；范围里的照查', async () => {
  const events = goodEvents();
  const tail = events.slice(3);
  const manifest = { runs: [runOf(tail, events[2]?.hash)] };
  assert.deepEqual(await violationSeqs(tail, manifest), []);
  const filtered = { rootTaskIds: [TASK], runs: [runOf(tail, events[2]?.hash)] };
  assert.deepEqual(await violationSeqs(tail, filtered), []);
  const wrong = sequence([call(1, { instructions: [1] })]);
  assert.deepEqual(await violationSeqs(wrong), [1]);
});

// With a extrapolation status includedIn It's two sides of the same thing: I-20 Nuclear includes.instructions Each serial number points to a single instruction, and the instructions for inclusion are listed.
// projection It's...WorldState.instructions Take the same serial number.includedIn...and the same conclusion to be drawn between the same records.
function tracedEvents(listFirst: boolean): EventEnvelope[] {
  const requested: Item = {
    plugin: 'builtin.policy', actor: { kind: 'system', module: 'policy' }, type: 'approval.requested', corr: APPROVAL,
    scope: { rootTaskId: TASK, agentId: AGENT, assignmentId: ASSIGNMENT },
    data: { approvalId: APPROVAL, kind: 'tool_call', agentId: AGENT, rootTaskId: TASK, route: 'user', subject: { kind: 'tool_call', stage: 'pre' } },
  };
  return sequence([
    message(), report(), instruction('先看 README'),
    call(1, { instructions: listFirst ? [3] : [], messages: [MSG], reports: [OTHER_ASSIGNMENT] }),
    requested, approvalNote('别动 config'), call(2, { instructions: [6] }),
    instruction('再补一个测试'), call(3, { instructions: [8] }),
  ]);
}

function projected(events: readonly EventEnvelope[]): ReturnType<ReturnType<typeof createWorldProjection>['initial']> {
  const projection = createWorldProjection({ checkBasis: true });
  return events.reduce((state, event) => projection.apply(state, event), projection.initial());
}

test('[I-20] 与推算状态一致：I-20 通过的记录里，每条指示的 includedIn 就是第一次列它的那次调用；没有未看到的', async () => {
  const events = tracedEvents(true);
  assert.deepEqual(await violationSeqs(events), []);
  const { instructions } = projected(events);
  assert.deepEqual(Object.keys(instructions), ['3', '6', '8']);
  assert.deepEqual(['3', '6', '8'].map((seq) => instructions[Number(seq)]?.kind), ['instruction', 'approval_note', 'instruction']);
  assert.deepEqual(['3', '6', '8'].map((seq) => instructions[Number(seq)]?.includedIn?.seq), [4, 7, 9]);
  assert.deepEqual(unseenInstructions({ instructions }, AGENT), []);
});

test('[I-20] 与推算状态一致：I-20 报“指示没列”的那条，推算里恰好没有 includedIn、还在“未看到”里', async () => {
  const events = tracedEvents(false);
  assert.deepEqual(await violationSeqs(events), [4]);
  const { instructions } = projected(events);
  assert.equal(instructions[3]?.includedIn, undefined);
  assert.deepEqual(unseenInstructions({ instructions }, AGENT).map((item) => item.seq), [3]);
});
