// I-04, I-05, I-07 to I-11 A good common record: a root mission, a submission (reassignment), a model called once, a tool that is approved after asking for a first time.
// Last officer.deliver... data only for fields that are checked and extrapolated; directory verification (I-02 Not in this group.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope, JsonValue } from '@product/protocol';
import { discoverInvariants } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { runVerify } from '../../replay-check/verify.js';
import { draft, reseal, writeExport } from './support.js';

const ID = (prefix: string, n: number): string => `${prefix}_${String(n).padStart(26, '0')}`;
export const T1 = `tsk_${String(1).padStart(26, '0')}` as const;
export const T2 = ID('tsk', 2);
const LEAD = `agt_${String(1).padStart(26, '0')}` as const;
const WORKER = `agt_${String(2).padStart(26, '0')}` as const;
const OTHER = ID('agt', 3);
const ASG = [ID('asg', 1), ID('asg', 2), ID('asg', 3)] as const;
const MC0 = ID('mdl', 1);
const MC1 = ID('mdl', 2);
const TC1 = ID('tcl', 1);
const TC2 = ID('tcl', 2);
const APR = ID('apr', 1);

type Plugin = 'orchestrator' | 'runtime' | 'policy' | 'models';
interface Spec { type: `${string}.${string}`; plugin: Plugin; data: Record<string, JsonValue>; cause?: number; corr?: string; user?: boolean; agentId?: `agt_${string}` }

const MODEL_REF = { providerId: 'test', model: 'm' };
function assignment(assignmentId: string, taskId: string, assignee: string, reason: string, extra: Record<string, JsonValue> = {}): Record<string, JsonValue> {
  return {
    assignmentId, taskId, assigneeAgentId: assignee, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin',
    reason, modelRef: MODEL_REF, layers: [], ...extra,
  };
}
function decided(toolCallId: string, category: string, decision: string, extra: Record<string, JsonValue> = {}): Record<string, JsonValue> {
  return {
    toolCallId, category, decision, rule: decision === 'allow' ? 'allow.base' : 'C-40.2', mode: 'workspace_auto', globalMode: 'workspace_auto',
    stage: 'pre', subject: 'tool_call', actions: [{ category, target: { kind: 'none' }, recognizedBy: 'fact', evidence: [] }], rulesVersion: '1', ...extra,
  };
}

const SPECS: readonly Spec[] = [
  { type: 'task.created', plugin: 'orchestrator', data: { taskId: T1, parentId: null, title: '写报告', request: '写报告', workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: LEAD, maxParallel: 1 } },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 1, data: assignment(ASG[0], T1, LEAD, 'initial') },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 2, data: { assignmentId: ASG[0] } },
  { type: 'task.created', plugin: 'orchestrator', cause: 3, data: {
    taskId: T2, parentId: T1, title: { text: '查资料' }, brief: { text: '查' }, planId: ID('pln', 1), planItemId: 'p1', revision: 1,
    assigneeAgentId: WORKER, dependsOn: [], expectedOutputs: [{ kind: 'text', description: '笔记' }], layers: [], provider: 'builtin',
  } },
  { type: 'task.ready', plugin: 'orchestrator', cause: 4, data: { taskId: T2 } },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 5, data: assignment(ASG[1], T2, WORKER, 'initial') },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 6, data: { assignmentId: ASG[1] } },
  { type: 'model.call_started', plugin: 'models', cause: 7, corr: MC0, agentId: WORKER, data: { callId: MC0, attempt: 1 } },
  { type: 'model.call_failed', plugin: 'models', cause: 8, corr: MC0, agentId: WORKER, data: { callId: MC0, kind: 'rate_limited', willRetry: true } },
  { type: 'model.retry_scheduled', plugin: 'models', cause: 9, corr: MC0, agentId: WORKER, data: { callId: MC0, attempt: 2 } },
  { type: 'model.call_started', plugin: 'models', cause: 10, corr: MC1, agentId: WORKER, data: { callId: MC1, attempt: 2, retryOf: MC0 } },
  { type: 'model.call_finished', plugin: 'models', cause: 11, corr: MC1, agentId: WORKER, data: { callId: MC1 } },
  { type: 'tool.call_requested', plugin: 'runtime', cause: 12, corr: TC1, agentId: WORKER, data: { toolCallId: TC1, agentId: WORKER, tool: 'fs_delete', category: 'fs_delete', summary: '删' } },
  { type: 'policy.decided', plugin: 'policy', cause: 13, corr: TC1, agentId: WORKER, data: decided(TC1, 'fs_delete', 'ask', { approvalId: APR }) },
  { type: 'approval.requested', plugin: 'policy', cause: 14, corr: TC1, data: { approvalId: APR, toolCallId: TC1, subject: { kind: 'tool_call', stage: 'pre' }, route: 'user' } },
  { type: 'approval.resolved', plugin: 'policy', corr: TC1, user: true, data: { approvalId: APR, decision: 'approved', by: 'user' } },
  { type: 'tool.call_started', plugin: 'runtime', cause: 16, corr: TC1, agentId: WORKER, data: { toolCallId: TC1, summary: '删' } },
  { type: 'tool.output_delta', plugin: 'runtime', corr: TC1, agentId: WORKER, data: { toolCallId: TC1, stream: 'stdout', offset: 0, text: 'ok' } },
  { type: 'tool.call_finished', plugin: 'runtime', cause: 17, corr: TC1, agentId: WORKER, data: { toolCallId: TC1, ok: true } },
  { type: 'intervention.reassigned', plugin: 'orchestrator', user: true, data: { taskId: T2, fromAgentId: WORKER, toAgentId: OTHER, carryOver: 'none', newAgent: false } },
  { type: 'assignment.cancelled', plugin: 'orchestrator', cause: 20, data: { assignmentId: ASG[1], reason: 'reassigned' } },
  { type: 'assignment.created', plugin: 'orchestrator', cause: 20, data: assignment(ASG[2], T2, OTHER, 'reassigned', { attempt: 2, trigger: 20, inheritsFrom: ASG[1] }) },
  { type: 'assignment.started', plugin: 'orchestrator', cause: 22, data: { assignmentId: ASG[2] } },
  { type: 'assignment.completed', plugin: 'orchestrator', cause: 23, data: { assignmentId: ASG[2], artifacts: [], via: 'complete' } },
  { type: 'task.completed', plugin: 'orchestrator', cause: 24, data: { taskId: T2, artifacts: [], assignmentId: ASG[2] } },
  { type: 'tool.call_requested', plugin: 'runtime', cause: 25, corr: TC2, agentId: LEAD, data: { toolCallId: TC2, agentId: LEAD, tool: 'deliver', category: 'collab', summary: '交付' } },
  { type: 'policy.decided', plugin: 'policy', cause: 26, corr: TC2, agentId: LEAD, data: decided(TC2, 'collab', 'allow') },
  { type: 'tool.call_started', plugin: 'runtime', cause: 27, corr: TC2, agentId: LEAD, data: { toolCallId: TC2, summary: '交付' } },
  { type: 'assignment.completed', plugin: 'orchestrator', cause: 28, data: { assignmentId: ASG[0], artifacts: [], via: 'deliver' } },
  { type: 'task.completed', plugin: 'orchestrator', cause: 29, data: { taskId: T1, artifacts: [], assignmentId: ASG[0] } },
  { type: 'tool.call_finished', plugin: 'runtime', cause: 28, corr: TC2, agentId: LEAD, data: { toolCallId: TC2, ok: true } },
];

export function collabRecord(): EventEnvelope[] {
  return reseal(SPECS.map((spec, i) => draft(i + 1, {
    type: spec.type, source: { plugin: `builtin.${spec.plugin}`, version: '0.1.0' },
    actor: spec.user === true ? { kind: 'user' } : { kind: 'system', module: spec.plugin },
    scope: { rootTaskId: T1, ...(spec.agentId === undefined ? {} : { agentId: spec.agentId }) },
    data: spec.data, ...(spec.cause === undefined ? {} : { cause: spec.cause }), ...(spec.corr === undefined ? {} : { corr: spec.corr }),
  })));
}

const SRC = new URL('../../replay-check/src/', import.meta.url);
export const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));

export async function verify(events: readonly EventEnvelope[], selection: readonly string[], mode: 'final' | 'live' = 'final', manifest: Record<string, unknown> = {}) {
  return runVerify({ source: { kind: 'export', path: writeExport(events, manifest) }, mode, selection: [...selection] }, checks);
}

/** Good note.ids All of them.pass; id Every mutation only gives it its own number, the one given.*/
export async function assertGoodPasses(ids: readonly string[]): Promise<void> {
  const report = await verify(collabRecord(), ids);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), [...ids].sort().map((id) => [id, 'pass']));
}

export async function assertMutationsCaught(id: string, ids: readonly string[]): Promise<void> {
  const { mutations } = (await import(new URL(`mutations/${id}.js`, SRC).href)) as { mutations: readonly Mutation[] };
  assert.ok(mutations.length > 0);
  for (const mutation of mutations) {
    const bad = mutation.apply(collabRecord());
    const failing = (await verify(bad.events, ids)).invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), [id], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
  }
}

/** From the from Export of the part from the bar (runs Take the first one.hash The blogger says: ids There's no violation.*/
export async function assertTailClean(from: number, ids: readonly string[]): Promise<void> {
  const events = collabRecord();
  const tail = events.slice(from - 1);
  const runs = [{ seqRange: [from, events.length], prevHash: events[from - 2]?.hash ?? '', lastHash: tail.at(-1)?.hash }];
  const report = await verify(tail, ids, 'final', { runs });
  assert.deepEqual(report.invariants.flatMap((i) => i.violations.map((v) => `${i.id}@${v.seq}`)), []);
}
