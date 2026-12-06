// Co-programming of shared devices: memory execution records (Performance)B The calculation, the basis of the check, the fake clock, the false loop of things.start And give it to him.host).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentRun, AgentRuntime, AssignmentJob, ModelSummary, PauseReason, RunInput, StopOutcome, StopReason, SubAgentHost } from '@product/contracts';
import { createWorldProjection, type WorldState } from '@product/projection';
import {
  coreEventCatalog, type ActorRef, type AgentId, type AssignmentError, type AssignmentId, type EventDraft, type EventEnvelope, type EventType, type ModelRef, type PayloadOf, type SourceRef,
  type TaskId, type ToolCallId, type WaitTarget,
} from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, tempDir } from '@product/testkit';
import type { OrchestratorDeps } from '../src/core.js';
import { createOrchestrator, type SoloOrchestrator } from '../src/index.js';

export const USER: ActorRef = { kind: 'user' };
const RUNTIME: SourceRef = { plugin: 'builtin.runtime', version: '0.0.0' };
export const MODEL: ModelRef = { providerId: 'fake', modelId: 'm' };
export type WorldJournal = MemoryJournal<WorldState>;
type End = Awaited<AgentRun['done']>;

export class FakeRun implements AgentRun {
  readonly done: Promise<End>;
  readonly calls: string[] = [];
  #finish: (end: End) => void = () => undefined;
  readonly job: AssignmentJob;
  readonly host: SubAgentHost;
  constructor(job: AssignmentJob, host: SubAgentHost) {
    this.job = job;
    this.host = host;
    this.done = new Promise((resolve) => { this.#finish = resolve; });
  }
  readonly inputs: RunInput[] = [];
  notify(input: RunInput): void { this.calls.push(`notify:${input.kind}`); this.inputs.push(input); }
  pause(reason: PauseReason): Promise<void> { this.calls.push(`pause:${reason}`); return Promise.resolve(); }
  resume(): void { this.calls.push('resume'); }
  stop(reason: StopReason): Promise<StopOutcome> {
    this.calls.push(`stop:${reason}`);
    this.#finish({ outcome: reason === 'service_stopping' ? 'interrupted' : 'cancelled' });
    return Promise.resolve({ tools: [] });
  }
  end(outcome: End['outcome'], error?: AssignmentError): void { this.#finish({ outcome, ...(error === undefined ? {} : { error }) }); }
}

export class FakeRuntime implements AgentRuntime {
  readonly runs: FakeRun[] = [];
  start(job: AssignmentJob, host: SubAgentHost): AgentRun {
    const run = new FakeRun(job, host);
    this.runs.push(run);
    return run;
  }
  last(): FakeRun {
    const run = this.runs.at(-1);
    assert.ok(run, '做事循环没被启动');
    return run;
  }
}

export interface Rig {
  journal: WorldJournal; clock: FakeClock; ids: SeededIds; runtime: FakeRuntime; orch: SoloOrchestrator; workspace: string; agentId: AgentId;
  aborted: { sel: Record<string, string>; reason: string }[];
  /** Models are connected.models (:) Change it, change the "Default Model is not available".*/
  models: ModelSummary[];
  /** 05 validateSites The replacement: can be changed in the test.04b Section 4.1 website inspection)*/
  validateSites: (entries: readonly string[]) => { rules: { host: string; subdomains: boolean }[]; problems: string[] };
}

export function summary(ref: ModelRef, ready = true): ModelSummary {
  return { ref, displayName: ref.modelId, providerName: ref.providerId, brand: 'other', kind: 'cloud', ready, problems: ready ? [] : ['no_credentials'], images: false };
}

/** New setup (simulation restart) on the same execution record.*/
export function orchestratorFor(
  journal: WorldJournal, clock: FakeClock, ids: SeededIds, runtime: FakeRuntime, aborted: Rig['aborted'] = [], models: ModelSummary[] = [summary(MODEL)],
  validateSites: Rig['validateSites'] = () => ({ rules: [], problems: [] }),
  ceilingForNewAgent?: OrchestratorDeps['ceilingForNewAgent'],
): SoloOrchestrator {
  return createOrchestrator({
    journal, clock, ids, providers: () => ({ builtin: runtime }), models: () => models,
    abortApprovals: (sel, reason) => { aborted.push({ sel, reason }); return Promise.resolve(); },
    validateSites: (entries) => validateSites(entries),
    ...(ceilingForNewAgent === undefined ? {} : { ceilingForNewAgent }),
  });
}

export async function rig(seed = 3, opts: { agent?: boolean; ceilingForNewAgent?: OrchestratorDeps['ceilingForNewAgent'] } = {}): Promise<Rig> {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed, clock });
  const journal: WorldJournal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.orchestrator', version: '0.0.0' }, projection: createWorldProjection({ checkBasis: true }),
  });
  const runtime = new FakeRuntime();
  const aborted: Rig['aborted'] = [];
  const models = [summary(MODEL)];
  const sites = { current: ((() => ({ rules: [], problems: [] })) as Rig['validateSites']) };
  const orch = orchestratorFor(journal, clock, ids, runtime, aborted, models, (entries) => sites.current(entries), opts.ceilingForNewAgent);
  const agentId = ids.next('agt');
  if (opts.agent !== false) await journal.append([{
    type: 'agent.created', provenance: 'observed', actor: USER, scope: { agentId },
    data: {
      agentId, name: '助手', role: { title: '助手', duties: '什么都做' }, modelRef: MODEL, avatarRef: 'builtin.a', avatarPinned: false, origin: 'builtin',
      layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'builtin',
      permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
    },
  }]);
  const workspace = tempDir('orch');
  fs.mkdirSync(workspace, { recursive: true });
  return {
    journal, clock, ids, runtime, orch, workspace, agentId, aborted, models,
    get validateSites() { return sites.current; },
    set validateSites(fn) { sites.current = fn; },
  };
}

export async function events(journal: WorldJournal, from = 1): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: from - 1 })) out.push(e);
  return out;
}

export const types = (list: readonly EventEnvelope[]): string[] => list.map((e) => e.type);

export function only<T extends EventType>(list: readonly EventEnvelope[], type: T): EventEnvelope<T> {
  const found = list.filter((e) => e.type === type);
  assert.equal(found.length, 1, `${type} 应恰好一条，实际 ${found.length}`);
  return found[0] as EventEnvelope<T>;
}

/** The Queue is a different place to be in the world.done After that, run.*/
export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
}

export async function solo(r: Rig, request = '把 README 翻成英文'): Promise<{ taskId: TaskId; run: FakeRun }> {
  const taskId = r.ids.next('tsk');
  await r.orch.createRootTask({ taskId, request, workspace: r.workspace, mode: { kind: 'solo', agentId: r.agentId } }, USER);
  await settle();
  return { taskId, run: r.runtime.last() };
}

/** The business cycle model is a tool: requested + started (deliver, fail Reverting in call ongoing host). */
export async function toolStarted(r: Rig, job: AssignmentJob, tool: string): Promise<ToolCallId> {
  const toolCallId = r.ids.next('tcl');
  const scope = { rootTaskId: job.rootTaskId, taskId: job.taskId, agentId: job.agent.agentId, assignmentId: job.assignmentId };
  const actor: ActorRef = { kind: 'agent', agentId: job.agent.agentId };
  const requested: PayloadOf<'tool.call_requested'> = {
    toolCallId, agentId: job.agent.agentId, modelCallId: r.ids.next('mdl'), tool, category: tool === 'write_file' ? 'fs_write' : 'collab', args: {},
    summary: tool, batchIndex: 0, batchSize: 1, readOnly: false, facts: {}, argsHash: 'a'.repeat(64),
  };
  const drafts: EventDraft[] = [
    { type: 'tool.call_requested', provenance: 'observed', actor, scope, data: requested },
    { type: 'tool.call_started', provenance: 'observed', actor, scope, data: { toolCallId, summary: tool } },
  ];
  await r.journal.appendAs(RUNTIME, drafts.map((d) => ({ ...d, corr: toolCallId })));
  return toolCallId;
}

/** Write a file and write it down.tool.call_finished (effects It's got this file in it.*/
export async function wrote(r: Rig, job: AssignmentJob, name: string, content: string): Promise<ToolCallId> {
  const id = await toolStarted(r, job, 'write_file');
  fs.writeFileSync(path.join(r.workspace, name), content);
  const result = await r.journal.blobs.put(new TextEncoder().encode('ok'), 'text/plain');
  const scope = { rootTaskId: job.rootTaskId, taskId: job.taskId, agentId: job.agent.agentId, assignmentId: job.assignmentId };
  await r.journal.appendAs(RUNTIME, [{
    type: 'tool.call_finished', provenance: 'observed', actor: { kind: 'agent', agentId: job.agent.agentId }, scope, blobs: [result], corr: id,
    data: { toolCallId: id, ok: true, result, effects: [{ op: 'create', path: name }], effectsComplete: true, durationMs: 5 },
  }]);
  return id;
}

/** Start waiting after the batch is done (in the end of the cycle)agent.waiting_started) ) ),Appendix waiting. */
export async function waiting(r: Rig, job: AssignmentJob, on: WaitTarget): Promise<void> {
  const scope = { rootTaskId: job.rootTaskId, taskId: job.taskId, agentId: job.agent.agentId, assignmentId: job.assignmentId };
  await r.journal.appendAs(RUNTIME, [{
    type: 'agent.waiting_started', provenance: 'observed', actor: { kind: 'agent', agentId: job.agent.agentId }, scope,
    data: { agentId: job.agent.agentId, waitId: r.ids.next('wai'), on },
  }]);
}

export function idOf(e: EventEnvelope): AssignmentId {
  const id = e.scope.assignmentId;
  assert.ok(id !== undefined);
  return id;
}
