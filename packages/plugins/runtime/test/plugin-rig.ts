// builtin.runtime Installation of a class test common device: a minimum kernel (location table, individual plugins, chapters), calculated and organized in a collaborative manner solo The replacement for the construction mission.
// The part that really works on the plugin is by B End to End scene (tools/scenarios/and K Production assembly coverage: runtime No dependent orchestrator.
import assert from 'node:assert/strict';
import type { AgentRuntime, AssignmentJob, CollabResult, Journal, ModelRequest, PluginContext, SubAgentHost, ToolProvider, ToolRegistry } from '@product/contracts';
import {
  coreEventCatalog, type ActorRef, type AssignmentId, type EventDraft, type EventEnvelope, type EventType, type MessageId, type PayloadOf, type PluginId, type Scope,
  type TaskId,
} from '@product/protocol';
import { createWorldProjection, type WorldState } from '@product/projection';
import { FakeClock, fakeModelPlugin, MemoryJournal, SeededIds, SeededRandom, type ScriptedReply } from '@product/testkit';
import { createRuntimePlugin, RUNTIME_PLUGIN_ID, type RuntimePluginOptions } from '../src/agent/index.js';
import { FakeHost, hostOf } from './agent-rig.js';
import { FakePolicy } from './tools-rig.js';
import { AGENT, FakeRedactor } from './tools-support.js';

export const USER: ActorRef = { kind: 'user' };
export const MODEL = { providerId: 'fake', modelId: 'm' } as const;
export const SPEC = { ...AGENT, modelRef: MODEL };
export const ORCH_ACTOR: ActorRef = { kind: 'system', module: 'orchestrator' };
/** Test the events you write yourself (construction, start, delivery, questions, answers) by the stamp of collaboration.*/
const ORCHESTRATOR = { plugin: 'builtin.orchestrator', version: '0.1.0' } as const;

export type Facade = AgentRuntime & ToolRegistry;
const isFacade = (x: unknown): x is Facade => typeof x === 'object' && x !== null && 'start' in x && 'toolsetFor' in x && 'register' in x;

/** kernel for each plugin contains separate chapters of the writing mouth (02 Section 5.4).*/
export function boundTo(journal: MemoryJournal<WorldState>, plugin: PluginId): Journal<WorldState> {
  const source = { plugin, version: '0.1.0' };
  return {
    append: (drafts, opts) => journal.appendAs(source, drafts, opts), read: (q) => journal.read(q), get: (seqs) => journal.get(seqs), head: () => journal.head(),
    view: () => journal.view(), snapshot: (at) => journal.snapshot(at), subscribe: (after, sink) => journal.subscribe(after, sink), blobs: journal.blobs,
  };
}

export function draft<T extends EventType>(type: T, data: PayloadOf<T>, actor: ActorRef, scope: Scope, corr?: string): EventDraft<T> {
  return { type, provenance: 'observed', actor, scope, data, ...(corr === undefined ? {} : { corr }) };
}

export interface Assembly {
  journal: MemoryJournal<WorldState>; ids: SeededIds; clock: FakeClock; provided: Map<string, unknown>; ctxFor(id: PluginId): PluginContext; tools: ToolProvider[];
}

/** The execution log, the de-sensitizer, the false determination; the extension point tool It's just for testing.*/
export function assembly(): Assembly {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 31, clock });
  const journal = new MemoryJournal<WorldState>({
    clock, ids, catalog: coreEventCatalog, source: ORCHESTRATOR, projection: createWorldProjection(), modules: { 'test.fake-model': 'models' },
  });
  const provided = new Map<string, unknown>([['secrets', new FakeRedactor()], ['policy', new FakePolicy(journal)]]);
  const tools: ToolProvider[] = [];
  const ctxFor = (id: PluginId): PluginContext => ({
    self: { id, version: '0.1.0', trust: 'builtin' }, dataDir: '/nonexistent',
    provide: (target, impl) => { provided.set(target, impl); return true; },
    slot: ((slot: string) => {
      const impl = slot === 'journal' ? boundTo(journal, id) : provided.get(slot);
      if (impl === undefined) throw new Error(`位置 ${slot} 没有担任者`);
      return impl;
    }) as PluginContext['slot'],
    points: ((point: string) => (point === 'tool' ? tools.map((impl) => ({ plugin: 'test.tools' as const, id: impl.id, title: impl.id, trust: 'builtin', meta: null, impl })) : [])) as PluginContext['points'],
    onPointsChanged: () => () => undefined, remote: () => null,
    log: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    clock, random: new SeededRandom(31), ids, secureRandom: { bytes: (n) => new Uint8Array(n) },
  });
  return { journal, ids, clock, provided, ctxFor, tools };
}

export function facadeOf(a: Assembly): Facade {
  const runtime = a.provided.get('runtime');
  assert.ok(isFacade(runtime));
  return runtime;
}

/** Plugin for the double model (turnback)+builtin.runtime Each one.start;go back to the double model plugin and test the request it wrote down.*/
export async function startPlugins(a: Assembly, replies: ScriptedReply[], opts: RuntimePluginOptions = {}): Promise<{ model: ReturnType<typeof fakeModelPlugin>; plugin: ReturnType<typeof createRuntimePlugin> }> {
  const model = fakeModelPlugin({
    script: {
      format: 1, name: 'runtime-plugin', clock: { startAt: 0 }, ids: { seed: 2 }, models: {
        m: {
          caps: { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: false },
          turns: replies.map((reply, i) => ({ id: `t${i + 1}`, reply: { ...reply, pace: { firstByteMs: 0, gapMs: 0, ...reply.pace } } })),
        },
      },
    },
  });
  await model.start(a.ctxFor('test.fake-model'));
  const plugin = createRuntimePlugin(opts);
  await plugin.start(a.ctxFor(RUNTIME_PLUGIN_ID));
  return { model, plugin };
}

export interface Solo { taskId: TaskId; assignmentId: AssignmentId; scope: Scope; job: AssignmentJob }

/** Photo builtin.orchestrator It's...solo Written: Agent- Root tasks and assignments, start work on it.assignment.started). */
export async function soloStarted(a: Assembly, request = '把笔记按月份整理'): Promise<Solo> {
  const taskId: TaskId = a.ids.next('tsk');
  const assignmentId = a.ids.next('asg');
  const scope = { rootTaskId: taskId, taskId, agentId: SPEC.agentId, assignmentId };
  await a.journal.append([
    draft('agent.created', SPEC, USER, { agentId: SPEC.agentId }),
    draft('task.created', { taskId, parentId: null, title: '整理笔记', request, workspace: '/w', team: { source: 'none' }, start: 'solo', leadAgentId: SPEC.agentId, maxParallel: 8 }, USER, { rootTaskId: taskId, taskId }),
    draft('assignment.created', { assignmentId, taskId, assigneeAgentId: SPEC.agentId, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin', reason: 'initial', modelRef: MODEL, layers: ['fs'] }, USER, scope),
  ]);
  await a.journal.append([draft('assignment.started', { assignmentId }, ORCH_ACTOR, scope)]);
  const job: AssignmentJob = { assignmentId, taskId, rootTaskId: taskId, purpose: 'work', role: 'solo', agent: SPEC, modelRef: MODEL, layers: ['fs'], workspace: '/w' };
  return { taskId, assignmentId, scope, job };
}

/** Substitutes on the collaborative side (in the case of 04b Section 7 ask Write questions (in English)message.sent, ask the user for no duration) and ask for a wait; deliver Done.*/
export function orchestratorHost(a: Assembly, solo: Solo, asked: MessageId[]): SubAgentHost {
  const agent = { kind: 'agent' as const, agentId: SPEC.agentId };
  return {
    ...hostOf(new FakeHost({ assignments: {}, messages: {}, instructions: {} })),
    ask: async (to, summary, question): Promise<CollabResult> => {
      assert.equal(to, 'user');
      const messageId = a.ids.next('msg');
      asked.push(messageId);
      await a.journal.append([draft('message.sent', {
        messageId, from: agent, to: { kind: 'user' }, kind: 'question', summary: { modelText: summary }, body: { modelText: question }, route: 'user',
      }, agent, solo.scope)]);
      return { ok: true, text: '已发出，等用户回答', yield: { on: { kind: 'reply', messageId, fromAgentId: 'user' } } };
    },
    deliver: async (): Promise<CollabResult> => {
      await a.journal.append([draft('assignment.completed', { assignmentId: solo.assignmentId, artifacts: [], via: 'deliver' }, agent, solo.scope)]);
      return { ok: true, text: '已交付' };
    },
  };
}

export async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(check(), '等的状态没出现');
}

export const texts = (req: ModelRequest | undefined): string[] => (req?.messages ?? []).flatMap((m) => m.content.map((p) => (p.type === 'text' ? p.text : '')));

export async function eventsOf(journal: MemoryJournal<WorldState>): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({})) out.push(e);
  return out;
}
