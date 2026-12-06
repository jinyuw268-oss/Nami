// Scene 2-stop-task (04b No separate entries (2-14 for the whole stop and 2-13 for correction) and no new acceptance entries.
import fs from 'node:fs';
import type { AgentRun, AgentRuntime, AssignmentJob, ModelSummary, StopOutcome, StopReason, SubAgentHost } from '@product/contracts';
import { createOrchestrator } from '@product/orchestrator';
import { createWorldProjection, type WorldState } from '@product/projection';
import { coreEventCatalog, type AgentId, type EventDraft, type EventEnvelope, type ModelRef, type PlanItemInput, type SourceRef } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, tempDir } from '@product/testkit';
import { isEvent, USER } from './harness.js';
import { verifyEvents } from './verify-events.js';

const RUNTIME: SourceRef = { plugin: 'builtin.runtime', version: '0.0.0' };
const POLICY: SourceRef = { plugin: 'builtin.policy', version: '0.0.0' };
const MODELS: SourceRef = { plugin: 'builtin.models', version: '0.0.0' };
const MODEL: ModelRef = { providerId: 'fake', modelId: 'm' };

export interface StopTaskRun {
  readonly notes: readonly string[];
  readonly problems: readonly string[];
  readonly events: readonly { readonly seq: number; readonly type: string }[];
}

class Run implements AgentRun {
  readonly calls: string[] = [];
  readonly done: Promise<{ outcome: 'completed' | 'failed' | 'cancelled' | 'interrupted' }>;
  readonly job: AssignmentJob;
  readonly host: SubAgentHost;
  #finish: (end: { outcome: 'completed' | 'failed' | 'cancelled' | 'interrupted' }) => void = () => undefined;
  constructor(job: AssignmentJob, host: SubAgentHost) {
    this.job = job;
    this.host = host;
    this.done = new Promise((resolve) => { this.#finish = resolve; });
  }
  notify(): void { /* The double doesn't read and does not make his own model.*/ }
  pause(): Promise<void> { return Promise.resolve(); }
  resume(): void { /* Ibid.*/ }
  stop(reason: StopReason): Promise<StopOutcome> {
    this.calls.push(`stop:${reason}`);
    this.#finish({ outcome: reason === 'service_stopping' ? 'interrupted' : 'cancelled' });
    return Promise.resolve({ tools: [] });
  }
}

class Runtime implements AgentRuntime {
  readonly runs: Run[] = [];
  start(job: AssignmentJob, host: SubAgentHost): AgentRun {
    const run = new Run(job, host);
    this.runs.push(run);
    return run;
  }
  last(): Run {
    const run = this.runs.at(-1);
    if (run === undefined) throw new Error('做事循环没被启动');
    return run;
  }
}

function summary(ref: ModelRef): ModelSummary {
  return { ref, displayName: ref.modelId, providerName: ref.providerId, brand: 'other', kind: 'cloud', ready: true, problems: [], images: false };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
}

async function notedCall(journal: MemoryJournal<WorldState>, ids: SeededIds, job: AssignmentJob): Promise<void> {
  const toolCallId = ids.next('tcl');
  const actor = { kind: 'agent' as const, agentId: job.agent.agentId };
  const scope = { rootTaskId: job.rootTaskId, taskId: job.taskId, agentId: job.agent.agentId, assignmentId: job.assignmentId };
  const requested: EventDraft[] = [
    {
      type: 'tool.call_requested', provenance: 'observed', actor, scope, corr: toolCallId,
      data: {
        toolCallId, agentId: job.agent.agentId, modelCallId: ids.next('mdl'), tool: 'write_file', category: 'fs_write', args: {},
        summary: 'write_file', batchIndex: 0, batchSize: 1, readOnly: false, facts: {}, argsHash: 'a'.repeat(64),
      },
    },
    { type: 'tool.call_started', provenance: 'observed', actor, scope, corr: toolCallId, data: { toolCallId, summary: 'write_file' } },
  ];
  const requestedEvent = requested[0];
  const startedEvent = requested[1];
  if (requestedEvent === undefined || startedEvent === undefined) throw new Error('工具调用草稿没排好');
  await journal.appendAs(RUNTIME, [requestedEvent]);
  await journal.appendAs(POLICY, [{
    type: 'policy.decided', provenance: 'observed', actor: { kind: 'system', module: 'policy' }, scope, corr: toolCallId,
    data: {
      toolCallId, category: 'fs_write', decision: 'allow', rule: 'allow.base', mode: 'workspace_auto', stage: 'pre', subject: 'tool_call',
      actions: [{ category: 'fs_write', target: { kind: 'path', path: 'page.html', op: 'write' }, recognizedBy: 'fact', evidence: [] }],
      globalMode: 'workspace_auto', rulesVersion: '1',
    },
  }]);
  await journal.appendAs(RUNTIME, [startedEvent]);
  const result = await journal.blobs.put(new TextEncoder().encode('ok'), 'text/plain');
  await journal.appendAs(RUNTIME, [{
    type: 'tool.call_finished', provenance: 'observed', actor, scope, blobs: [result], corr: toolCallId,
    data: { toolCallId, ok: true, result, effects: [{ op: 'create', path: 'page.html' }], effectsComplete: true, durationMs: 1 },
  }]);
}

export async function runStopOneTask(): Promise<StopTaskRun> {
  const notes: string[] = [];
  const problems: string[] = [];
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 74, clock });
  const journal: MemoryJournal<WorldState> = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.orchestrator', version: '0.0.0' },
    projection: createWorldProjection({ checkBasis: true }),
  });
  const runtime = new Runtime();
  const aborted: { sel: Record<string, string>; reason: string }[] = [];
  const orch = createOrchestrator({
    journal, clock, ids, providers: () => ({ builtin: runtime }), models: () => [summary(MODEL)],
    abortApprovals: (sel, reason) => { aborted.push({ sel, reason }); return Promise.resolve(); },
    validateSites: () => ({ rules: [], problems: [] }),
  });
  const workspace = tempDir('2-stop-task');
  fs.mkdirSync(workspace, { recursive: true });
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await orch.shutdown();
  };
  try {
    await orch.begin();
    const lead = orch.defaultAgentId();
    if (lead === null) throw new Error('没有默认主管');
    await journal.appendAs(MODELS, [{
      type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef: MODEL },
    }]);
    const agentId: AgentId = ids.next('agt');
    await journal.append([{
      type: 'agent.created', provenance: 'observed', actor: USER, scope: { agentId },
      data: {
        agentId, name: '实现', role: { title: '实现', duties: '写代码' }, modelRef: MODEL, avatarRef: 'builtin.a', avatarPinned: false,
        origin: 'adhoc', parentAgentId: lead, layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'builtin',
        permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
      },
    }]);
    await settle();
    const rootId = ids.next('tsk');
    await orch.createRootTask({ taskId: rootId, request: '做两件事', workspace, mode: { kind: 'adhoc' } }, USER);
    await settle();
    const planLead = runtime.last();
    const item = (itemId: string, dependsOn: string[]): PlanItemInput => ({
      itemId, title: itemId, brief: '做一下', assignee: { kind: 'existing', agentId }, layers: ['fs'], dependsOn,
      expectedOutputs: [{ key: 'out', name: '结果', kind: 'file', origin: 'new', required: true }],
    });
    const proposed = await planLead.host.proposePlan([item('up', []), item('down', ['up'])], '先做上游');
    if (!proposed.ok || proposed.yield?.on.kind !== 'plan_confirmation') throw new Error('方案没进入等确认');
    const on = proposed.yield.on;
    await journal.appendAs(RUNTIME, [{
      type: 'agent.waiting_started', provenance: 'observed',
      actor: { kind: 'agent', agentId: planLead.job.agent.agentId },
      scope: { rootTaskId: planLead.job.rootTaskId, taskId: planLead.job.taskId, agentId: planLead.job.agent.agentId, assignmentId: planLead.job.assignmentId },
      data: { agentId: planLead.job.agent.agentId, waitId: ids.next('wai'), on },
    }]);
    await settle();
    await orch.confirmPlan(on.planId, 1, USER);
    await settle();
    const member = runtime.runs.find((run) => run.job.role === 'member');
    const leadWork = runtime.runs.find((run) => run.job.role === 'lead' && run.job.purpose === 'work');
    if (member === undefined || leadWork === undefined) throw new Error('没有成员或主管的干活委派');
    await notedCall(journal, ids, member.job);
    const down = Object.values(journal.view().tasks).find((task) => task.planItemId === 'down');
    if (down === undefined) throw new Error('没有下游任务');
    const head = journal.head();
    await orch.stop({ kind: 'task', taskId: member.job.taskId }, USER);
    await settle();
    const stopped = (await readAll(journal)).filter((e) => e.seq > head);
    const types = stopped.map((e) => e.type);
    if (types.join(',') !== 'intervention.stop_requested,assignment.cancelled,assignment.reported,task.stopped') {
      problems.push(`停止批次不对：${types.join(',')}`);
    } else notes.push('stop_requested → cancelled(stopped) → reported → task.stopped');
    if (journal.view().tasks[rootId]?.status.value !== 'running') problems.push('根任务不该结束');
    else notes.push('根任务仍在进行');
    if (journal.view().tasks[down.taskId]?.status.value !== 'pending') problems.push('下游不该就绪');
    else notes.push('下游仍待上游，没有 task.ready');
    const abort = aborted.at(-1);
    if (abort?.reason !== 'stopped' || abort.sel['assignmentId'] !== member.job.assignmentId) problems.push('审批没有按这个委派作废');
    else notes.push('待处理审批按委派作废（stopped）');
    if (leadWork.calls.length !== 0) problems.push('主管的统筹不该被停');
    const retried = await orch.retry({ taskId: member.job.taskId }, USER);
    await settle();
    if (journal.view().tasks[member.job.taskId]?.status.value !== 'running') problems.push('重试后任务没有接着做');
    else notes.push('重试开了新委派');
    const created = (await readAll(journal)).find((e) => e.seq > head && isEvent(e, 'assignment.created'));
    if (created === undefined || !isEvent(created, 'assignment.created')) problems.push('没有重试委派');
    else if (created.data.reason !== 'retry' || created.data.assignmentId !== retried || created.data.inheritsFrom !== member.job.assignmentId) {
      problems.push('重试委派没有继承上一任');
    }
    await close();
    const all = await readAll(journal);
    const cancelledAt = all.find((e) => e.type === 'assignment.cancelled')?.seq ?? 0;
    const later = all.filter((e) => e.seq > cancelledAt && (e.type === 'model.call_started' || e.type === 'tool.call_started'));
    if (later.length > 0) problems.push(`停后还有新调用：${later.map((e) => e.type).join(',')}`);
    else notes.push('停后无新 model/tool started');
    const verified = await verifyEvents(all);
    const i14 = verified.notes.find((note) => note.startsWith('I-14 '));
    if (i14 === undefined) problems.push('I-14 没有出现在整份 verify 里');
    else notes.push(i14);
    if (verified.result !== 'pass') problems.push(`replay-check 没通过：${verified.failed.join('、')}`);
    else notes.push('replay-check verify 通过');
    if (journal.view().tasks[down.taskId]?.status.value !== 'pending') problems.push('重试后下游仍不该就绪');
    return { notes, problems, events: all.map((e) => ({ seq: e.seq, type: e.type })) };
  } finally {
    await close();
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

async function readAll(journal: MemoryJournal<WorldState>): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const event of journal.read({})) out.push(event);
  return out;
}
