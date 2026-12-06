// The device to be used to recycle the work: double-hatting, eight-step line (shambed test), false collaborative interface, performance of records only in circular status, modified from false collaborative interfaces.
import type { AssignmentJob, CollabResult, SubAgentHost, Tool, ToolOutcome } from '@product/contracts';
import type { EventEnvelope, JsonValue } from '@product/protocol';
import { FakeClock, FakeModelGateway, MemoryJournal, SeededIds, type ScriptedAttempt, type ScriptedReply } from '@product/testkit';
import { BuiltinAgentRuntime, type AgentLoopDeps, type InboxInstructions, type LoopWorld } from '../src/agent/index.js';
import { RuntimeToolPipeline, RuntimeToolRegistry } from '../src/tools/index.js';
import { FakePolicy } from './tools-rig.js';
import { AGENT, fakeTool, FakeRedactor, RecordingLog, TOOLSET_CTX } from './tools-support.js';

export const JOB: AssignmentJob = {
  assignmentId: TOOLSET_CTX.assignment.assignmentId, taskId: 'tsk_01JD0000000000000000000002', rootTaskId: 'tsk_01JD0000000000000000000001',
  purpose: 'work', role: 'member', agent: AGENT, modelRef: { providerId: 'fake', modelId: 'm' }, layers: ['fs'], workspace: '/w',
};

type Status = LoopWorld['assignments'][string]['status']['value'];
type World = { assignments: Record<string, { status: { value: Status }; paused: boolean; takenOver: boolean }>; messages: LoopWorld['messages']; instructions: InboxInstructions };

/** Hypothetical interface: complete, fail Re-assigning (seriously organized by collaborative events), the rest is useless.*/
export class FakeHost {
  readonly world: World;
  readonly calls: string[] = [];
  readonly signal = new AbortController().signal;
  constructor(world: World) {
    this.world = world;
  }
  set(status: Status): void {
    const asg = this.world.assignments[JOB.assignmentId];
    if (asg !== undefined) asg.status.value = status;
  }
  async complete(): Promise<CollabResult> {
    this.calls.push('complete');
    this.set('completed');
    return { ok: true, text: '已完成' };
  }
  async fail(reason: string): Promise<CollabResult> {
    this.calls.push(`fail ${reason}`);
    this.set('failed');
    return { ok: true, text: '已放弃' };
  }
}

function collabTool(name: 'complete' | 'fail'): Tool<{ text?: string }> {
  return fakeTool(name, {
    category: 'collab', readOnly: false,
    execute: async (args, ctx): Promise<ToolOutcome> => {
      const port = ctx.collab;
      if (port === undefined) throw new Error('协作工具没拿到协作接口');
      const r = name === 'complete' ? await port.complete([], args.text ?? '') : await port.fail(args.text ?? '');
      return { ok: r.ok, content: [{ kind: 'text', text: r.text }], effectsComplete: true };
    },
  });
}

export interface LoopRig {
  journal: MemoryJournal<LoopWorld>; clock: FakeClock; gateway: FakeModelGateway; host: FakeHost; policy: FakePolicy;
  deps: AgentLoopDeps;
  runtime: BuiltinAgentRuntime; start(): ReturnType<BuiltinAgentRuntime['start']>;
}

/** One round each.reply (or several failed attempts); pace The default is zero, no clock push.contextWindow It's the size of the double.*/
export function loopRig(
  replies: (ScriptedReply | { attempts: ScriptedAttempt[] })[], over: Partial<AgentLoopDeps> = {}, tools: Tool[] = [fakeTool('look')], contextWindow = 64_000,
): LoopRig {
  const clock = new FakeClock();
  const world: World = { assignments: { [JOB.assignmentId]: { status: { value: 'running' }, paused: false, takenOver: false } }, messages: {}, instructions: {} };
  const journal = new MemoryJournal<LoopWorld>({
    clock, ids: new SeededIds({ seed: 5, clock }), source: { plugin: 'builtin.runtime', version: '0.0.0' },
    projection: { projectionVersion: 'loop-test', initial: () => world, apply: (state) => state },
  });
  const ids = new SeededIds({ seed: 9, clock });
  const gateway = new FakeModelGateway({
    journal, clock, ids, script: {
      format: 1, name: 'loop', clock: { startAt: 0 }, ids: { seed: 9 }, models: {
        m: {
          caps: { contextWindow, maxOutput: 4_000, tools: true, images: false },
          turns: replies.map((r, i) => ('attempts' in r ? { id: `t${i + 1}`, attempts: r.attempts } : { id: `t${i + 1}`, reply: { ...r, pace: { firstByteMs: 0, gapMs: 0, ...r.pace } } })),
        },
      },
    },
  });
  const registry = new RuntimeToolRegistry({ log: new RecordingLog() });
  registry.register({ id: 'fs', toolsFor: () => [...tools, collabTool('complete'), collabTool('fail')] });
  const policy = new FakePolicy(journal);
  const host = new FakeHost(world);
  const deps: AgentLoopDeps = {
    journal, model: gateway, clock, ids,
    pipeline: (hooks) => new RuntimeToolPipeline({
      journal, policy, redactor: new FakeRedactor(), clock, ids, log: new RecordingLog(), providerOf: (tool) => registry.providerOf(tool), ...hooks,
    }),
    tools: () => registry.toolsetFor(TOOLSET_CTX), providerOf: (tool) => registry.providerOf(tool),
    brief: () => ({ system: '你是整理员。', task: '把 /w 里的文件整理好。' }),
    ...over,
  };
  const runtime = new BuiltinAgentRuntime(deps);
  return { journal, clock, gateway, host, policy, deps, runtime, start: () => runtime.start(JOB, hostOf(host)) };
}

/** FakeHost Only the way we use it; the other is the cyclical fault.*/
export function hostOf(host: FakeHost): SubAgentHost {
  const missing = (name: string) => async (): Promise<never> => { throw new Error(`测试没准备 ${name}`); };
  return {
    signal: host.signal, complete: () => host.complete(), fail: (reason) => host.fail(reason),
    proposePlan: missing('proposePlan'), revisePlan: missing('revisePlan'), listAgents: missing('listAgents'), deliver: missing('deliver'),
    sendMessage: missing('sendMessage'), ask: missing('ask'), reply: missing('reply'), returnForRevision: missing('returnForRevision'),
    reportStatus: missing('reportStatus'), progress: missing('progress'),
  };
}

export const call = (name: string, args: JsonValue = { text: 'a' }): { name: string; args: JsonValue } => ({ name, args });

export async function events(journal: MemoryJournal<LoopWorld>): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({})) out.push(e);
  return out;
}
