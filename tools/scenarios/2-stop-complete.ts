// complete Checking of the stoppage (11 sections 7.2; 12 sections 5.5 2-14): T3a Use MemoryJournal.hold (assignment.completed)
// The completion of the card was suspended before it was submitted. The rest was stopped until the usual writing was done. The release was then completed and the guard was sentenced to the same level as it was.
// The scenery shelf is a real execution record. No.hold.hold Tests are available for replacement capabilities (11 Section 7.1) and no changes to the production interface for the execution of records.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as realSleep } from 'node:timers/promises';
import type {
  AgentRun, AgentRuntime, AssignmentJob, ModelSummary, StopOutcome, StopReason, SubAgentHost,
} from '@product/contracts';
import { createOrchestrator, type SoloOrchestrator } from '@product/orchestrator';
import { createWorldProjection, type WorldState } from '@product/projection';
import {
  coreEventCatalog, type ActorRef, type AssignmentId, type EventDraft, type EventEnvelope, type ModelRef, type PlanItemInput,
  type SourceRef, type TaskId, type WaitTarget,
} from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, tempDir } from '@product/testkit';
import { USER } from './harness.js';

const RUNTIME: SourceRef = { plugin: 'builtin.runtime', version: '0.0.0' };
const POLICY: SourceRef = { plugin: 'builtin.policy', version: '0.0.0' };
const MODELS: SourceRef = { plugin: 'builtin.models', version: '0.0.0' };
const MODEL: ModelRef = { providerId: 'fake', modelId: 'm' };

export interface CompleteStop {
  readonly taskId: TaskId;
  readonly assignmentId: AssignmentId;
  readonly stoppedAt: number;
  readonly events: readonly EventEnvelope[];
  /** complete ( ) Not written. (Lettered by guards)*/
  readonly guardRejected: boolean;
}

class FakeRun implements AgentRun {
  readonly done: Promise<{ outcome: 'completed' | 'failed' | 'cancelled' | 'interrupted' }>;
  readonly job: AssignmentJob;
  readonly host: SubAgentHost;
  #finish: (end: { outcome: 'completed' | 'failed' | 'cancelled' | 'interrupted' }) => void = () => undefined;

  constructor(job: AssignmentJob, host: SubAgentHost) {
    this.job = job;
    this.host = host;
    this.done = new Promise((resolve) => { this.#finish = resolve; });
  }

  notify(): void { /* No double reading input*/ }
  pause(): Promise<void> { return Promise.resolve(); }
  resume(): void { /* The double has no ongoing model call.*/ }
  stop(reason: StopReason): Promise<StopOutcome> {
    this.#finish({ outcome: reason === 'service_stopping' ? 'interrupted' : 'cancelled' });
    return Promise.resolve({ tools: [] });
  }
}

class FakeRuntime implements AgentRuntime {
  readonly runs: FakeRun[] = [];

  start(job: AssignmentJob, host: SubAgentHost): AgentRun {
    const run = new FakeRun(job, host);
    this.runs.push(run);
    return run;
  }

  last(): FakeRun {
    const run = this.runs.at(-1);
    if (run === undefined) throw new Error('做事循环没被启动');
    return run;
  }
}

function isDataRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function summary(ref: ModelRef): ModelSummary {
  return {
    ref, displayName: ref.modelId, providerName: ref.providerId, brand: 'other', kind: 'cloud', ready: true, problems: [], images: false,
  };
}

function planItem(): PlanItemInput {
  return {
    itemId: 'i1', title: '写页面', brief: '做一个小页面',
    assignee: {
      kind: 'new', slotKey: 'slot-i1', name: '实现', role: { title: '实现', duties: '写代码' }, modelRef: MODEL, layers: ['fs'],
    },
    layers: ['fs'], dependsOn: [],
    expectedOutputs: [{ key: 'page', name: '页面', kind: 'file', origin: 'new', required: true }],
  };
}

/** Let the subscription and dispatch microtasks run.*/
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
}

async function readAll(journal: MemoryJournal<WorldState>): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const event of journal.read({})) out.push(event);
  return out;
}

/** Write a file and write down this tool call effects Check to find out this was the assignment.*/
async function wrote(journal: MemoryJournal<WorldState>, ids: SeededIds, job: AssignmentJob, name: string): Promise<void> {
  const toolCallId = ids.next('tcl');
  const actor: ActorRef = { kind: 'agent', agentId: job.agent.agentId };
  const scope = { rootTaskId: job.rootTaskId, taskId: job.taskId, agentId: job.agent.agentId, assignmentId: job.assignmentId };
  const requested: EventDraft[] = [
    {
      type: 'tool.call_requested', provenance: 'observed', actor, scope, corr: toolCallId,
      data: {
        toolCallId, agentId: job.agent.agentId, modelCallId: ids.next('mdl'), tool: 'write_file', category: 'fs_write', args: {},
        summary: 'write_file', batchIndex: 0, batchSize: 1, readOnly: false, facts: {}, argsHash: 'a'.repeat(64),
      },
    },
    {
      type: 'tool.call_started', provenance: 'observed', actor, scope, corr: toolCallId,
      data: { toolCallId, summary: 'write_file' },
    },
  ];
  const requestedEvent = requested[0];
  const startedEvent = requested[1];
  if (requestedEvent === undefined || startedEvent === undefined) throw new Error('工具调用草稿没排好');
  await journal.appendAs(RUNTIME, [requestedEvent]);
  await journal.appendAs(POLICY, [{
    type: 'policy.decided', provenance: 'observed', actor: { kind: 'system', module: 'policy' }, scope, corr: toolCallId,
    data: {
      toolCallId, category: 'fs_write', decision: 'allow', rule: 'allow.base', mode: 'workspace_auto', stage: 'pre', subject: 'tool_call',
      actions: [{ category: 'fs_write', target: { kind: 'path', path: name, op: 'write' }, recognizedBy: 'fact', evidence: [] }],
      globalMode: 'workspace_auto', rulesVersion: '1',
    },
  }]);
  await journal.appendAs(RUNTIME, [startedEvent]);
  fs.writeFileSync(path.join(job.workspace, name), '<html></html>');
  const result = await journal.blobs.put(new TextEncoder().encode('ok'), 'text/plain');
  const finished: EventDraft = {
    type: 'tool.call_finished', provenance: 'observed', actor, scope, blobs: [result], corr: toolCallId,
    data: {
      toolCallId, ok: true, result, effects: [{ op: 'create', path: name }], effectsComplete: true, durationMs: 5,
    },
  };
  await journal.appendAs(RUNTIME, [finished]);
}

async function waiting(journal: MemoryJournal<WorldState>, ids: SeededIds, job: AssignmentJob, on: WaitTarget): Promise<void> {
  const actor: ActorRef = { kind: 'agent', agentId: job.agent.agentId };
  const scope = { rootTaskId: job.rootTaskId, taskId: job.taskId, agentId: job.agent.agentId, assignmentId: job.assignmentId };
  await journal.appendAs(RUNTIME, [{
    type: 'agent.waiting_started', provenance: 'observed', actor, scope,
    data: { agentId: job.agent.agentId, waitId: ids.next('wai'), on },
  }]);
}

/**
 * Members are in the process of complete: Document reconciled, written by hold Stop the whole mission when it's stuck and let go.
 * Stop submitting first; the assignment is no longer in progress when the heavy sentences are completed, and the guards refuse.
 */
export async function stopDuringComplete(): Promise<CompleteStop> {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 614, clock });
  const journal: MemoryJournal<WorldState> = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.orchestrator', version: '0.0.0' },
    projection: createWorldProjection({ checkBasis: true }),
  });
  const runtime = new FakeRuntime();
  const orch: SoloOrchestrator = createOrchestrator({
    journal, clock, ids, providers: () => ({ builtin: runtime }), models: () => [summary(MODEL)],
    abortApprovals: () => Promise.resolve(),
    validateSites: () => ({ rules: [], problems: [] }),
  });
  const workspace = tempDir('2-stop-complete');
  fs.mkdirSync(workspace, { recursive: true });
  let releaseHold = false;
  let completing: Promise<{ ok: boolean }> | undefined;
  let sawComplete = false;
  try {
    await orch.begin();
    await journal.appendAs(MODELS, [{
      type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef: MODEL },
    }]);
    await settle();
    const taskId = ids.next('tsk');
    await orch.createRootTask({ taskId, request: '写一个小页面', workspace, mode: { kind: 'adhoc' } }, USER);
    await settle();
    const lead = runtime.last();
    const proposed = await lead.host.proposePlan([planItem()], '先写页面');
    const waitingOn = proposed.ok ? proposed.yield?.on : undefined;
    if (waitingOn?.kind !== 'plan_confirmation') throw new Error('方案没进入等确认');
    await waiting(journal, ids, lead.job, waitingOn);
    await settle();
    await orch.confirmPlan(waitingOn.planId, 1, USER);
    await settle();
    const member = runtime.runs.find((run) => run.job.role === 'member');
    if (member === undefined) throw new Error('没有成员的干活委派');
    const assignmentId = member.job.assignmentId;
    const phase = journal.view().assignments[assignmentId]?.status.value;
    if (phase !== 'running') throw new Error(`成员委派还没开始：${phase ?? '没有'}`);
    await wrote(journal, ids, member.job, 'page.html');
    const reached = journal.hold((draft) => {
      if (draft.type !== 'assignment.completed' || !isDataRecord(draft.data)) return false;
      return draft.data['assignmentId'] === assignmentId && draft.data['via'] === 'complete';
    });
    releaseHold = true;
    completing = member.host.complete([{ key: 'page', kind: 'file', path: 'page.html' }], '页面写好了');
    const which = await Promise.race([
      reached.then(() => 'held' as const),
      realSleep(20_000).then(() => 'timeout' as const),
    ]);
    if (which === 'timeout') {
      journal.release();
      releaseHold = false;
      await completing;
      sawComplete = true;
      throw new Error('complete 核对的 assignment.completed 没有在 20 秒内被卡住');
    }
    const stoppedAt = journal.head();
    await orch.stop({ kind: 'root', rootTaskId: taskId }, USER);
    journal.release();
    releaseHold = false;
    const result = await completing;
    sawComplete = true;
    await settle();
    await orch.shutdown();
    return { taskId, assignmentId, stoppedAt, events: await readAll(journal), guardRejected: result.ok === false };
  } finally {
    if (releaseHold) journal.release();
    if (completing !== undefined && !sawComplete) {
      try {
        await completing;
      } catch (error) {
        // Expected failure: completion of the written-down by the guards after stopping or releasing, the caller is already failing elsewhere.
        if (!(error instanceof Error)) throw error;
      }
    }
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}
