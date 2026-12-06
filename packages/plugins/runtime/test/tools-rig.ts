// Common devices for pipe testing: false determination engine, memory execution record with cataloguing and true extrapolation, registry, collection onSettled The pipe.
import assert from 'node:assert/strict';
import type { ApprovalOutcome, Interception, Judgement, PolicyInput, Tool, ToolResultPart } from '@product/contracts';
import { createWorldProjection, type Projected, type WorldState } from '@product/projection';
import { coreEventCatalog, type EventEnvelope, type PolicyDecision, type ToolCallId } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';
import { RuntimeToolPipeline, RuntimeToolRegistry, type PipelineDeps, type SettledCall } from '../src/tools/index.js';
import { AGENT, FakeRedactor, RecordingLog, TOOLSET_CTX } from './tools-support.js';

export const tcl = (n: number): ToolCallId => `tcl_01JD000000000000000000000${n}`;
export const ROOT = 'tsk_01JD0000000000000000000001';

/** (a) False determination engine: conclusions by tool name; ask, handover♪ The answer is tested ♪answer ( ) Here.*/
export class FakePolicy {
  readonly inputs: PolicyInput[] = [];
  readonly intercepted: Interception[] = [];
  /** intercept Conclusions: ask Time answer () Answer.*/
  interceptDecision: PolicyDecision = 'ask';
  readonly decisions = new Map<string, PolicyDecision>();
  readonly #journal: MemoryJournal;
  #answer: ((o: ApprovalOutcome) => void) | undefined;

  constructor(journal: MemoryJournal) {
    this.#journal = journal;
  }

  async judge(input: PolicyInput): Promise<Judgement> {
    this.inputs.push(input);
    const tool = input.subject.kind === 'tool_call' ? input.subject.tool : '';
    const decision = this.decisions.get(tool) ?? 'allow';
    const verdict = { decision, rule: 'allow.base' as const, category: 'fs_read' as const, actions: [], mode: 'workspace_auto' as const, agentText: `判定：${decision}` };
    const decidedSeq = this.#journal.head();
    if (decision !== 'ask' && decision !== 'handover') return { verdict, decidedSeq };
    const outcome = new Promise<ApprovalOutcome>((resolve) => { this.#answer = resolve; });
    return { verdict, decidedSeq, approvalId: 'apr_01JD0000000000000000000001', outcome };
  }

  async intercept(rec: Interception): Promise<Judgement> {
    this.intercepted.push(rec);
    const decision = this.interceptDecision;
    const verdict = { decision, rule: 'allow.base' as const, category: 'sandbox_escape' as const, actions: [], mode: 'workspace_auto' as const, agentText: `拦截：${decision}` };
    const decidedSeq = this.#journal.head();
    if (decision !== 'ask') return { verdict, decidedSeq };
    const outcome = new Promise<ApprovalOutcome>((resolve) => { this.#answer = resolve; });
    return { verdict, decidedSeq, approvalId: 'apr_01JD0000000000000000000002', outcome };
  }

  answer(decision: ApprovalOutcome['decision']): void {
    assert.ok(this.#answer !== undefined, '没有在等的审批');
    this.#answer({ decision, resolvedSeq: this.#journal.head(), agentText: `回答：${decision}` });
  }
}

export type WorldJournal = MemoryJournal<Projected<WorldState>>;
export interface Rig { journal: WorldJournal; policy: FakePolicy; clock: FakeClock; settled: SettledCall[]; run(names: string[], signal?: AbortSignal): Promise<ToolResultPart[][]> }

export async function rig(tools: Tool[], over: Partial<PipelineDeps> = {}, catalog = true): Promise<Rig> {
  const clock = new FakeClock();
  const journal = new MemoryJournal({
    clock, ids: new SeededIds({ seed: 7, clock }), source: { plugin: 'builtin.runtime', version: '0.0.0' }, ...(catalog ? { catalog: coreEventCatalog } : {}),
    projection: createWorldProjection(),
  });
  const registry = new RuntimeToolRegistry({ log: new RecordingLog() });
  registry.register({ id: 'fs', toolsFor: () => tools });
  const toolset = await registry.toolsetFor(TOOLSET_CTX);
  const policy = new FakePolicy(journal);
  const settled: SettledCall[] = [];
  const pipeline = new RuntimeToolPipeline({
    journal, policy, redactor: new FakeRedactor(), clock, ids: new SeededIds({ seed: 11, clock }), log: new RecordingLog(), providerOf: (tool) => registry.providerOf(tool),
    onSettled: (call) => settled.push(call), ...over,
  });
  return {
    journal, policy, clock, settled,
    run: (names, signal = new AbortController().signal) => pipeline.run(
      { modelCallId: 'mdl_01JD0000000000000000000001', calls: names.map((name, i) => ({ toolCallId: tcl(i + 1), name, args: { text: `第${i + 1}个` } })) },
      { agent: AGENT, assignmentId: TOOLSET_CTX.assignment.assignmentId, rootTaskId: ROOT, tools: toolset, signal, workspace: '/w', layers: ['fs'] },
    ),
  };
}

export async function events(journal: MemoryJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({})) out.push(e);
  return out;
}
export const brief = (list: EventEnvelope[]): string[] => list.map((e) => `${e.type} ${e.corr ?? ''}`);
export const field = (e: EventEnvelope | undefined, key: string): unknown => (typeof e?.data === 'object' && e.data !== null ? Reflect.get(e.data, key) : undefined);
export const textOf = (parts: ToolResultPart[][]): string[] => parts.map((p) => (p[0]?.kind === 'text' ? p[0].text : ''));

