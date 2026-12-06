// Stage 2 No Variables (I-06, I-14, I-19, I-25, I-26 (e) Good records shared: the supervisor first formulates the programme and you confirm it later;
// The searcher will do it first.p1, p3 (Does it)p1 Time p3 In line, during hand-over, the writer does it.p2 You stop now; the supervisor starts work and adds one.p4 (by: lead);
// End manager self-presentation (source nature)model), and then read back to the model and tool.
// It's coming back.evidence Based on collaborative approach: this assignment scope Lee, write back the last of the events.buildEvidence.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildEvidence } from '@product/projection';
import type { EventEnvelope, JsonValue, Provenance } from '@product/protocol';
import { discoverInvariants } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { exitCodeOf, type VerifyReport } from '../../replay-check/verify-report.js';
import { runVerify } from '../../replay-check/verify.js';
import { draft, reseal, writeExport } from './support.js';

const ID = <P extends string>(prefix: P, n: number): `${P}_${string}` => `${prefix}_${String(n).padStart(26, '0')}`;
const ROOT = ID('tsk', 1);
const [T1, T2, T3, T4] = [ID('tsk', 2), ID('tsk', 3), ID('tsk', 4), ID('tsk', 5)] as const;
const [LEAD, WORKER, WRITER] = [ID('agt', 1), ID('agt', 2), ID('agt', 3)] as const;
const PLAN = ID('pln', 1);
const [PLANNING, COORD, A1, A3, A2, A4] = [ID('asg', 1), ID('asg', 2), ID('asg', 3), ID('asg', 4), ID('asg', 5), ID('asg', 6)] as const;
const MODEL_REF = { providerId: 'test', modelId: 'm' };
const SHA = '0'.repeat(64);

type Agt = `agt_${string}`;
type Asg = `asg_${string}`;
type Plugin = 'orchestrator' | 'runtime' | 'policy' | 'models';
interface Spec {
  type: `${string}.${string}`; plugin: Plugin; data: Record<string, unknown>;
  cause?: number; corr?: string; user?: boolean; by?: Agt; asg?: Asg; agent?: Agt; provenance?: Provenance;
  /** And then, you know, you get it back: evidence By this assignment.scope"Serial number less than batch The event is calculated.*/
  evidence?: { assignmentId: string; batch: number };
}

const item = (itemId: string, assignee: string, dependsOn: string[] = []): JsonValue => ({
  itemId, title: itemId, brief: `做 ${itemId}`, assignee: { kind: 'existing', agentId: assignee }, layers: [], dependsOn,
  expectedOutputs: [{ key: 'out', name: '产出', kind: 'text', origin: 'new', required: true }], provider: 'builtin',
});
const subtask = (taskId: string, itemId: string, revision: number, assignee: string, dependsOn: string[] = []): Record<string, unknown> => ({
  taskId, parentId: ROOT, title: itemId, brief: `做 ${itemId}`, planId: PLAN, planItemId: itemId, revision, assigneeAgentId: assignee, dependsOn,
  expectedOutputs: [{ key: 'out', name: '产出', kind: 'text', origin: 'new', required: true }], layers: [], provider: 'builtin',
});
const assignment = (assignmentId: string, taskId: string, assignee: string, purpose = 'work'): Record<string, unknown> => ({
  assignmentId, taskId, assigneeAgentId: assignee, requester: purpose === 'plan' || taskId === ROOT ? { kind: 'user' } : { kind: 'agent', agentId: LEAD },
  purpose, attempt: 1, provider: 'builtin', reason: 'initial', modelRef: MODEL_REF, layers: [],
});
const decided = (toolCallId: string): Record<string, unknown> => ({
  toolCallId, category: 'fs_write', decision: 'allow', rule: 'allow.base', mode: 'workspace_auto', globalMode: 'workspace_auto',
  stage: 'pre', subject: 'tool_call', actions: [{ category: 'fs_write', target: { kind: 'none' }, recognizedBy: 'fact', evidence: [] }], rulesVersion: '1',
});
const reported = (assignmentId: Asg, outcome: string, artifacts: string[], batch: number, to: JsonValue = { kind: 'agent', agentId: LEAD }): Spec => ({
  type: 'assignment.reported', plugin: 'orchestrator', asg: assignmentId, data: { assignmentId, to, outcome, artifacts }, evidence: { assignmentId, batch },
});
const call = (agent: Agt, asg: Asg, callId: string, input: number): Spec[] => [
  { type: 'model.call_started', plugin: 'models', corr: callId, agent, asg, data: { callId, attempt: 1, purpose: 'step' } },
  { type: 'model.call_finished', plugin: 'models', corr: callId, agent, asg, data: { callId, usage: { input, output: 5 } } },
];
const tool = (agent: Agt, asg: Asg, toolCallId: string, op: string, path: string): Spec[] => [
  { type: 'tool.call_requested', plugin: 'runtime', corr: toolCallId, agent, asg, data: { toolCallId, agentId: agent, tool: 'fs_write', category: 'fs_write', summary: `写 ${path}`, argsHash: SHA } },
  { type: 'policy.decided', plugin: 'policy', corr: toolCallId, agent, asg, data: decided(toolCallId) },
  { type: 'tool.call_started', plugin: 'runtime', corr: toolCallId, agent, asg, data: { toolCallId, summary: `写 ${path}` } },
  { type: 'tool.call_finished', plugin: 'runtime', corr: toolCallId, agent, asg, data: { toolCallId, ok: true, effects: [{ op, path, sha256: SHA }], effectsComplete: true } },
];
const artifact = (artifactId: string, taskId: string, assignmentId: Asg, path: string, producedBy: string): Spec => ({
  type: 'artifact.recorded', plugin: 'orchestrator', asg: assignmentId,
  data: { artifactId, taskId, assignmentId, kind: 'file', name: path, path, producedBy, writes: [producedBy], origin: 'new' },
});

const SPECS: readonly Spec[] = [
  { type: 'task.created', plugin: 'orchestrator', user: true, data: { taskId: ROOT, parentId: null, title: '写周报', request: '写周报', workspace: '/w', team: { source: 'none' }, start: 'plan_first', leadAgentId: LEAD, maxParallel: 2 } },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 1, asg: PLANNING, agent: LEAD, data: assignment(PLANNING, ROOT, LEAD, 'plan') },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 2, asg: PLANNING, agent: LEAD, data: { assignmentId: PLANNING } },
  ...call(LEAD, PLANNING, ID('mdl', 1), 10),
  { type: 'plan.proposed', plugin: 'orchestrator', by: LEAD, corr: PLAN, asg: PLANNING, data: { planId: PLAN, rootTaskId: ROOT, revision: 1, items: [item('p1', WORKER), item('p2', WRITER, ['p1'])], rationale: { modelText: '先查后写' } } },
  { type: 'agent.waiting_started', plugin: 'runtime', asg: PLANNING, agent: LEAD, data: { agentId: LEAD, waitId: ID('wai', 1), on: { kind: 'plan_confirmation', planId: PLAN } } },
  { type: 'plan.revised', plugin: 'orchestrator', user: true, corr: PLAN, data: { planId: PLAN, revision: 2, base: 1, changes: [{ op: 'add', item: item('p3', WORKER) }], items: [item('p1', WORKER), item('p2', WRITER, ['p1']), item('p3', WORKER)] } },
  { type: 'plan.confirmed', plugin: 'orchestrator', user: true, corr: PLAN, data: { planId: PLAN, revision: 2, by: 'user' } },
  { type: 'task.created', plugin: 'orchestrator', cause: 9, data: subtask(T1, 'p1', 2, WORKER) },
  { type: 'task.created', plugin: 'orchestrator', cause: 9, data: subtask(T2, 'p2', 2, WRITER, [T1]) },
  { type: 'task.created', plugin: 'orchestrator', cause: 9, data: subtask(T3, 'p3', 2, WORKER) },
  { type: 'task.ready', plugin: 'orchestrator', cause: 10, data: { taskId: T1 } },
  { type: 'task.ready', plugin: 'orchestrator', cause: 12, data: { taskId: T3 } },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 13, asg: A1, agent: WORKER, data: assignment(A1, T1, WORKER) },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 14, asg: A3, agent: WORKER, data: assignment(A3, T3, WORKER) },
  { type: 'agent.waiting_ended', plugin: 'orchestrator', cause: 9, asg: PLANNING, agent: LEAD, data: { agentId: LEAD, waitId: ID('wai', 1), outcome: 'closed' } },
  { type: 'assignment.completed', plugin: 'orchestrator', cause: 9, asg: PLANNING, data: { assignmentId: PLANNING, artifacts: [], via: 'plan_confirmed' } },
  reported(PLANNING, 'completed', [], 9, { kind: 'user' }),
  { type: 'assignment.created', plugin: 'orchestrator', cause: 9, asg: COORD, agent: LEAD, data: assignment(COORD, ROOT, LEAD) },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 20, asg: COORD, agent: LEAD, data: { assignmentId: COORD } },
  { type: 'agent.waiting_started', plugin: 'runtime', asg: COORD, agent: LEAD, data: { agentId: LEAD, waitId: ID('wai', 2), on: { kind: 'subtasks', taskIds: [T1, T2, T3] } } },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 15, asg: A1, agent: WORKER, data: { assignmentId: A1 } },
  ...call(WORKER, A1, ID('mdl', 2), 20),
  ...tool(WORKER, A1, ID('tcl', 1), 'create', 'notes.md'),
  artifact(ID('art', 1), T1, A1, 'notes.md', ID('tcl', 1)),
  { type: 'assignment.completed', plugin: 'orchestrator', cause: 30, asg: A1, data: { assignmentId: A1, artifacts: [ID('art', 1)], via: 'complete' } },
  { type: 'task.completed', plugin: 'orchestrator', cause: 31, asg: A1, data: { taskId: T1, artifacts: [ID('art', 1)], assignmentId: A1 } },
  { type: 'handoff.delivered', plugin: 'orchestrator', cause: 32, corr: ID('hof', 1), data: { handoffId: ID('hof', 1), fromAgentId: WORKER, toAgentId: WRITER, artifacts: [ID('art', 1)], fromTaskId: T1, forTaskId: T2, fromStillBusy: true, sameAgent: false } },
  reported(A1, 'completed', [ID('art', 1)], 30),
  { type: 'task.ready', plugin: 'orchestrator', cause: 32, data: { taskId: T2 } },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 35, asg: A2, agent: WRITER, data: assignment(A2, T2, WRITER) },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 16, asg: A3, agent: WORKER, data: { assignmentId: A3 } },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 36, asg: A2, agent: WRITER, data: { assignmentId: A2 } },
  { type: 'intervention.stop_requested', plugin: 'orchestrator', user: true, data: { target: { kind: 'task', taskId: T2 } } },
  { type: 'assignment.cancelled', plugin: 'orchestrator', cause: 39, asg: A2, data: { assignmentId: A2, reason: 'stopped' } },
  reported(A2, 'cancelled', [], 39),
  { type: 'task.stopped', plugin: 'orchestrator', cause: 39, data: { taskId: T2, assignmentId: A2, by: 'task' } },
  ...call(WORKER, A3, ID('mdl', 3), 30),
  ...tool(WORKER, A3, ID('tcl', 2), 'modify', 'report.md'),
  artifact(ID('art', 2), T3, A3, 'report.md', ID('tcl', 2)),
  { type: 'assignment.completed', plugin: 'orchestrator', cause: 49, asg: A3, data: { assignmentId: A3, artifacts: [ID('art', 2)], via: 'complete' } },
  { type: 'task.completed', plugin: 'orchestrator', cause: 50, asg: A3, data: { taskId: T3, artifacts: [ID('art', 2)], assignmentId: A3 } },
  { type: 'handoff.delivered', plugin: 'orchestrator', cause: 51, corr: ID('hof', 2), data: { handoffId: ID('hof', 2), fromAgentId: WORKER, toAgentId: LEAD, artifacts: [ID('art', 2)], fromTaskId: T3, forTaskId: null, fromStillBusy: false, sameAgent: false } },
  reported(A3, 'completed', [ID('art', 2)], 49),
  { type: 'plan.revised', plugin: 'orchestrator', by: LEAD, corr: PLAN, asg: COORD, data: { planId: PLAN, revision: 3, base: 2, changes: [{ op: 'add', item: item('p4', WRITER) }], items: [item('p1', WORKER), item('p2', WRITER, ['p1']), item('p3', WORKER), item('p4', WRITER)], reason: { modelText: '补一项' } } },
  { type: 'plan.confirmed', plugin: 'orchestrator', by: LEAD, corr: PLAN, cause: 54, data: { planId: PLAN, revision: 3, by: 'lead' } },
  { type: 'task.created', plugin: 'orchestrator', cause: 55, data: subtask(T4, 'p4', 3, WRITER) },
  { type: 'task.ready', plugin: 'orchestrator', cause: 56, data: { taskId: T4 } },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 57, asg: A4, agent: WRITER, data: assignment(A4, T4, WRITER) },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 58, asg: A4, agent: WRITER, data: { assignmentId: A4 } },
  { type: 'agent.waiting_ended', plugin: 'runtime', asg: COORD, agent: LEAD, data: { agentId: LEAD, waitId: ID('wai', 2), outcome: 'satisfied' } },
  { type: 'agent.status_claimed', plugin: 'runtime', provenance: 'model', asg: COORD, agent: LEAD, data: { agentId: LEAD, claims: [{ taskId: T1, status: 'completed' }], text: { modelText: '查完了' } } },
  ...call(LEAD, COORD, ID('mdl', 4), 40),
  ...tool(LEAD, COORD, ID('tcl', 3), 'modify', 'plan.md'),
];

export function planRecord(): EventEnvelope[] {
  const events: EventEnvelope[] = [];
  SPECS.forEach((spec, i) => {
    const scoped = (assignmentId: string, batch: number): EventEnvelope[] => events.filter((e) => e.scope.assignmentId === assignmentId && e.seq < batch);
    const data = spec.evidence === undefined ? spec.data : { ...spec.data, evidence: buildEvidence(scoped(spec.evidence.assignmentId, spec.evidence.batch)) };
    events.push(draft(i + 1, {
      type: spec.type, source: { plugin: `builtin.${spec.plugin}`, version: '0.1.0' }, provenance: spec.provenance ?? 'observed',
      actor: spec.user === true ? { kind: 'user' } : spec.by !== undefined ? { kind: 'agent', agentId: spec.by } : { kind: 'system', module: spec.plugin },
      scope: { rootTaskId: ROOT, ...(spec.agent === undefined ? {} : { agentId: spec.agent }), ...(spec.asg === undefined ? {} : { assignmentId: spec.asg }) },
      data, ...(spec.cause === undefined ? {} : { cause: spec.cause }), ...(spec.corr === undefined ? {} : { corr: spec.corr }),
    }));
  });
  return reseal(events);
}

const SRC = new URL('../../replay-check/src/', import.meta.url);
const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));

export async function verifyPlan(events: readonly EventEnvelope[], ids: readonly string[], manifest: Record<string, unknown> = {}): Promise<VerifyReport> {
  return runVerify({ source: { kind: 'export', path: writeExport(events, manifest) }, mode: 'final', selection: [...ids] }, checks);
}

/** Good note.ids All of them.pass; command line running the same export, exit code.*/
export async function assertPlanPasses(ids: readonly string[]): Promise<void> {
  const report = await verifyPlan(planRecord(), ids);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), [...ids].sort().map((id) => [id, 'pass']));
  const run = spawnSync(process.execPath, [MAIN, 'verify', writeExport(planRecord()), '--invariants', ids.join(',')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
}

/** id Each mutation is only self-reported, the serial number is the one given; exit code 1.*/
export async function assertPlanMutationsCaught(id: string, ids: readonly string[]): Promise<void> {
  const { mutations } = (await import(new URL(`mutations/${id}.js`, SRC).href)) as { mutations: readonly Mutation[] };
  assert.ok(mutations.length > 0);
  for (const mutation of mutations) {
    const bad = mutation.apply(planRecord());
    const report = await verifyPlan(bad.events, ids);
    const failing = report.invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), [id], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
    assert.equal(exitCodeOf(report), 1, mutation.name);
  }
}

/** From the from The part of the article is exported.ids There is no violation: what was not seen before was not an offence.*/
export async function assertPlanTailClean(from: number, ids: readonly string[]): Promise<void> {
  const events = planRecord();
  const tail = events.slice(from - 1);
  const runs = [{ seqRange: [from, events.length], prevHash: events[from - 2]?.hash ?? '', lastHash: tail.at(-1)?.hash }];
  const report = await verifyPlan(tail, ids, { runs });
  assert.deepEqual(report.invariants.flatMap((i) => i.violations.map((v) => `${i.id}@${v.seq}`)), []);
}
