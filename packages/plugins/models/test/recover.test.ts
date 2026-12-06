// Restarting Retrieving models 2 lines (01 Section 9.1 4 Steps): call-up on the day of the killing model.call_failed (interrupted)
// Scheduled, not yet started the re-test.model.retry_abandoned (service_restart); cause Leave the core to point.service.started; next time I'm done.
// Practice: the first plugin example is routinely called, stopped at their respective points of time and not finished (equivalent to murder), and a new example is added to the same record, to be adjusted recover.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BuiltinPlugin, Contributed, ImplOf, ModelProvider, ModelRequest, PluginContext, SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog, type AgentId, type EventDraft, type EventEnvelope, type PointId, type SlotId } from '@product/protocol';
import { FakeClock, MemoryJournal, ScriptedModel, SeededIds, SeededRandom, scriptedConfig, type ModelScript } from '@product/testkit';
import type { ModelService } from '../src/admin.js';
import { createModelsPlugin } from '../src/plugin.js';
import { testRedactor } from './helpers.js';

const CAPS = { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: false };
const SCRIPT: ModelScript = {
  format: 1, name: 'recover', clock: { startAt: 0 }, ids: { seed: 7 },
  models: {
    retried: { caps: CAPS, turns: [{ id: 'r', attempts: [{ connect: 'refuse' }, { stream: [{ text: 'ok', gapMs: 0 }, { finish: 'end', gapMs: 0 }] }] }] },
    waiting: { caps: CAPS, turns: [{ id: 'w', attempts: [{ connect: 'refuse' }, { stream: [{ finish: 'end', gapMs: 0 }] }] }] },
    streaming: { caps: CAPS, turns: [{ id: 's', attempts: [{ stream: [{ text: '写到一半', gapMs: 0 }, { hang: true }] }] }] },
    connecting: { caps: CAPS, turns: [{ id: 'c', attempts: [{ connect: 'hang' }] }] },
  },
};
const USER = { kind: 'user' } as const;

function secrets(): SecretStore & SecretRedactor {
  return {
    ...testRedactor(), set: async () => ({ fingerprint: '00000000' }), remove: async () => undefined, status: async () => [], use: async () => ({ missing: true as const }),
    findByDigest: async () => null, readPluginSecret: async () => null, scanner: () => ({ find: () => [] }),
    health: () => ({ usable: true, masterKeySource: 'local_file', protectedByOs: false }),
  };
}

interface Rig { journal: MemoryJournal; clock: FakeClock; ids: SeededIds; model: ScriptedModel }

function rig(): Rig {
  const clock = new FakeClock(1_767_225_600_000);
  const ids = new SeededIds({ seed: 7, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  return { journal, clock, ids, model: new ScriptedModel(SCRIPT) };
}

/** One start: a new plugin example, new context, record, clock, consistent.*/
async function boot(r: Rig): Promise<{ plugin: BuiltinPlugin; ctx: PluginContext; service: ModelService }> {
  const sandbox: ImplOf<'sandbox'> = {
    probe: async () => { throw new Error('unused'); },
    launch: async () => { throw new Error('unused'); },
    state: 'down',
    call: async () => { throw new Error('本测不调 img.convert'); },
    on: () => () => undefined,
    restart: async () => undefined,
  };
  const slots: { [S in SlotId]?: ImplOf<S> } = { journal: r.journal, secrets: secrets(), sandbox };
  const scripted: Contributed<ModelProvider> = { plugin: 'test.scripted', id: 'scripted', title: '脚本化假模型', trust: 'builtin', meta: null, impl: r.model };
  const provided: unknown[] = [];
  const ctx: PluginContext = {
    self: { id: 'builtin.models', version: '0.1.0', trust: 'builtin' }, dataDir: '/nonexistent',
    provide: <K extends SlotId | PointId>(_target: K, impl: ImplOf<K>): boolean => provided.push(impl) > 0,
    slot: <K extends SlotId>(id: K): ImplOf<K> => {
      const impl = slots[id];
      if (impl === undefined) throw new Error(`模型接入不该用 ${id}`);
      return impl;
    },
    points: <K extends PointId>(id: K): readonly Contributed<ImplOf<K>>[] => {
      const all: { [P in PointId]?: readonly Contributed<ImplOf<P>>[] } = { model_provider: [scripted], price_source: [] };
      return all[id] ?? [];
    },
    onPointsChanged: () => () => undefined, remote: () => null,
    log: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    clock: r.clock, random: new SeededRandom(7), ids: r.ids, secureRandom: { bytes: (n) => new Uint8Array(n) },
  };
  const plugin = createModelsPlugin();
  await plugin.start(ctx);
  return { plugin, ctx, service: provided[0] as ModelService };
}

async function request(r: Rig, modelId: string): Promise<{ req: ModelRequest; agentId: AgentId }> {
  const agentId = r.ids.next('agt');
  const manifest = await r.journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  return {
    agentId,
    req: {
      model: { providerId: 'scripted', modelId }, messages: [{ role: 'user', content: [{ type: 'text', text: '继续' }] }],
      meta: { purpose: 'step', scope: { agentId }, actor: { kind: 'agent', agentId }, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } },
    },
  };
}

async function events(journal: MemoryJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) out.push(e);
  return out;
}

/** Wait till this is in the record; let's just let the cycle of events go, not push the fake clock.*/
async function until(journal: MemoryJournal, what: string, pred: (e: EventEnvelope) => boolean): Promise<EventEnvelope> {
  for (let i = 0; i < 1_000; i += 1) {
    const found = (await events(journal)).find(pred);
    if (found !== undefined) return found;
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
  throw new Error(`等不到 ${what}`);
}

const of = (agentId: AgentId) => (e: EventEnvelope): boolean => e.scope.agentId === agentId;

/** Pushed to the moment of death: one run, one set of focus, one half out, one unreconciled.*/
async function killMidway(r: Rig): Promise<{ waiting: AgentId; streaming: AgentId; connecting: AgentId }> {
  const first = await boot(r);
  assert.ok((await first.service.saveProvider(scriptedConfig(SCRIPT), USER)).ok);
  const never = new AbortController().signal;

  const retried = await request(r, 'retried');
  const done = first.service.call(retried.req, { signal: never });
  await until(r.journal, '第一条的重试排定', (e) => of(retried.agentId)(e) && e.type === 'model.retry_scheduled');
  await r.clock.advance(1_000);
  assert.ok((await done).ok);

  const waiting = await request(r, 'waiting');
  void first.service.call(waiting.req, { signal: never }); // Killed: retrying always waiting
  await until(r.journal, '排着的重试', (e) => of(waiting.agentId)(e) && e.type === 'model.retry_scheduled');
  const streaming = await request(r, 'streaming');
  void first.service.call(streaming.req, { signal: never }); // Killed: Half out.
  await until(r.journal, '输出开始', (e) => of(streaming.agentId)(e) && e.type === 'model.output_started');
  const connecting = await request(r, 'connecting');
  void first.service.call(connecting.req, { signal: never }); // Killed: I didn't answer the line.
  await until(r.journal, '调用开始', (e) => of(connecting.agentId)(e) && e.type === 'model.call_started');
  await first.plugin.stop?.('service_stopping');
  return { waiting: waiting.agentId, streaming: streaming.agentId, connecting: connecting.agentId };
}

const callIdOf = (all: EventEnvelope[], agentId: AgentId, type: string): string => {
  const data = all.filter((e) => e.scope.agentId === agentId && e.type === type).at(-1)?.data;
  const callId: unknown = typeof data === 'object' && data !== null ? Reflect.get(data, 'callId') : undefined;
  if (typeof callId !== 'string') throw new Error(`${agentId} 没有 ${type}`);
  return callId;
};

test('01 9.1：重启时按开始的先后补齐——排着的重试放弃（service_restart），开着的调用失败（interrupted，有输出算 stream、没有算 connect）', async () => {
  const r = rig();
  const killed = await killMidway(r);
  const before = await events(r.journal);
  const second = await boot(r);
  const drafts = await second.plugin.recover?.(second.ctx);
  assert.ok(drafts !== undefined, 'builtin.models 要有 recover');
  const system = { kind: 'system', module: 'models' } as const;
  const expected: EventDraft[] = [
    {
      type: 'model.retry_abandoned', provenance: 'observed', actor: system, scope: { agentId: killed.waiting }, corr: callIdOf(before, killed.waiting, 'model.retry_scheduled'),
      data: { callId: callIdOf(before, killed.waiting, 'model.retry_scheduled'), reason: 'service_restart' },
    },
    {
      type: 'model.call_failed', provenance: 'observed', actor: system, scope: { agentId: killed.streaming }, corr: callIdOf(before, killed.streaming, 'model.call_started'),
      data: { callId: callIdOf(before, killed.streaming, 'model.call_started'), stage: 'stream', kind: 'interrupted', message: '本机服务重启时这次调用还没结束', retryable: false, willRetry: false },
    },
    {
      type: 'model.call_failed', provenance: 'observed', actor: system, scope: { agentId: killed.connecting }, corr: callIdOf(before, killed.connecting, 'model.call_started'),
      data: { callId: callIdOf(before, killed.connecting, 'model.call_started'), stage: 'connect', kind: 'interrupted', message: '本机服务重启时这次调用还没结束', retryable: false, willRetry: false },
    },
  ];
  assert.deepEqual(drafts, expected);
  await second.plugin.stop?.('service_stopping');
});

test('01 9.1：补写的事件过得了事件目录；补过以后再重启一次什么都不补（幂等）', async () => {
  const r = rig();
  await killMidway(r);
  const second = await boot(r);
  const drafts = (await second.plugin.recover?.(second.ctx)) ?? [];
  assert.equal(drafts.length, 3);
  await r.journal.append(drafts);
  await second.plugin.stop?.('service_stopping');
  const third = await boot(r);
  assert.deepEqual(await third.plugin.recover?.(third.ctx), []);
  await third.plugin.stop?.('service_stopping');
});

test('01 9.1：都收了尾的记录（完成、失败不重试、重试已经开始）重启时什么都不补', async () => {
  const r = rig();
  const first = await boot(r);
  assert.ok((await first.service.saveProvider(scriptedConfig(SCRIPT), USER)).ok);
  const retried = await request(r, 'retried');
  const done = first.service.call(retried.req, { signal: new AbortController().signal });
  await until(r.journal, '重试排定', (e) => of(retried.agentId)(e) && e.type === 'model.retry_scheduled');
  await r.clock.advance(1_000);
  assert.ok((await done).ok);
  await first.plugin.stop?.('service_stopping');
  const second = await boot(r);
  assert.deepEqual(await second.plugin.recover?.(second.ctx), []);
  await second.plugin.stop?.('service_stopping');
});
