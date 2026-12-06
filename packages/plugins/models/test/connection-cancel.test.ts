// 连接测试可以取消（03 第 10.1 节）：本机接口把停服务的信号传进来。中止以后不再发下一项、不写
// provider.connection_tested，返回 { cancelled: true }；正在进行的那次调用照常以 cancelled 记失败。不带信号的照旧跑完才返回。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Contributed, ModelProvider, SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog, type ActorRef, type EventEnvelope } from '@product/protocol';
import { FakeClock, MemoryJournal, ScriptedModel, SeededIds, SeededRandom, scriptedConfig, type ModelScript } from '@product/testkit';
import { createModels, type ModelService } from '../src/admin.js';
import { testRedactor } from './helpers.js';

const USER: ActorRef = { kind: 'user' };
const REF = { providerId: 'scripted', modelId: 'm' };
const SCRIPT: ModelScript = {
  format: 1, name: 'cancel', clock: { startAt: 0 }, ids: { seed: 3 },
  models: { m: { caps: { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: true }, turns: [{ id: 'hang', attempts: [{ connect: 'hang' }] }] } },
};

function secrets(): SecretStore & SecretRedactor {
  return {
    ...testRedactor(), set: async () => ({ fingerprint: '00000000' }), remove: async () => undefined, status: async () => [], use: async () => ({ missing: true as const }),
    findByDigest: async () => null, readPluginSecret: async () => null, scanner: () => ({ find: () => [] }),
    health: () => ({ usable: true, masterKeySource: 'local_file', protectedByOs: false }),
  };
}

async function rig(): Promise<{ journal: MemoryJournal; models: ModelService }> {
  const clock = new FakeClock(1_767_225_600_000);
  const ids = new SeededIds({ seed: 3, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const model = new ScriptedModel(SCRIPT);
  const scripted: Contributed<ModelProvider> = { plugin: 'test.scripted', id: 'scripted', title: '脚本化假模型', trust: 'builtin', meta: null, impl: model };
  const { service } = await createModels({
    journal, clock, ids, random: new SeededRandom(3), secrets: secrets(), providers: () => [scripted], priceSources: () => [],
    catalog: { catalogVersion: 't', checkedAt: 't', providers: [] }, allowScripted: true,
  });
  assert.ok((await service.saveProvider(scriptedConfig(SCRIPT), USER)).ok);
  return { journal, models: service };
}

async function all(journal: MemoryJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) out.push(e);
  return out;
}

/** 等到记录里有这一类事件；只让出事件循环，不推进假时钟。 */
async function until(journal: MemoryJournal, type: string): Promise<void> {
  for (let i = 0; i < 1_000; i += 1) {
    if ((await all(journal)).some((e) => e.type === type)) return;
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
  throw new Error(`等不到 ${type}`);
}

const modelEvents = (events: EventEnvelope[]): string[] => events.map((e) => e.type).filter((t) => t.startsWith('model.') || t.startsWith('provider.connection'));

test('Z-485 第 5 条：第一项挂着时停服务，连接测试马上以 cancelled 收场，不写 provider.connection_tested，也不再发后两项', { timeout: 10_000 }, async () => {
  const r = await rig();
  const stopping = new AbortController();
  const running = r.models.testConnection(REF, USER, { signal: stopping.signal });
  await until(r.journal, 'model.call_started');
  stopping.abort('service_stopping');
  assert.deepEqual(await running, { cancelled: true });
  const events = await all(r.journal);
  assert.deepEqual(modelEvents(events), ['model.call_started', 'model.call_failed']);
  const failed = events.find((e) => e.type === 'model.call_failed')?.data;
  assert.equal(typeof failed === 'object' && failed !== null ? Reflect.get(failed, 'kind') : undefined, 'cancelled');
});

test('Z-485 第 5 条：信号在开始之前就已中止，一次调用都不发，什么都不写', { timeout: 10_000 }, async () => {
  const r = await rig();
  const stopped = new AbortController();
  stopped.abort('service_stopping');
  assert.deepEqual(await r.models.testConnection(REF, USER, { signal: stopped.signal }), { cancelled: true });
  assert.deepEqual(modelEvents(await all(r.journal)), []);
});
