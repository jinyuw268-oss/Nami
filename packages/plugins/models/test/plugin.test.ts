import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Contributed, ImplOf, ModelProvider, PluginContext, SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog, type PointId, type SlotId } from '@product/protocol';
import { FakeClock, MemoryJournal, ScriptedModel, SeededIds, SeededRandom, scriptedConfig, type ModelScript } from '@product/testkit';
import type { ModelService } from '../src/admin.js';
import { modelsPlugin } from '../src/plugin.js';
import { testRedactor } from './helpers.js';

const SCRIPT: ModelScript = {
  format: 1, name: 'p', clock: { startAt: 0 }, ids: { seed: 5 },
  models: { m: { caps: { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: false }, turns: [{ id: 't', reply: { text: 'ok' } }] } },
};

function secrets(): SecretStore & SecretRedactor {
  return {
    ...testRedactor(), set: async () => ({ fingerprint: '00000000' }), remove: async () => undefined, status: async () => [], use: async () => ({ missing: true as const }),
    findByDigest: async () => null, readPluginSecret: async () => null, scanner: () => ({ find: () => [] }),
    health: () => ({ usable: true, masterKeySource: 'local_file', protectedByOs: false }),
  };
}

/** This is not a run conversion; just satisfy requires sandbox and start From HelperClient Construction ImageConverter. */
function sandboxStub(): ImplOf<'sandbox'> {
  return {
    probe: async () => { throw new Error('unused'); },
    launch: async () => { throw new Error('unused'); },
    state: 'down',
    call: async () => { throw new Error('本测不调 img.convert'); },
    on: () => () => undefined,
    restart: async () => undefined,
  };
}

function context(providers: Contributed<ModelProvider>[], accept = true): { ctx: PluginContext; provided: unknown[]; logs: string[] } {
  const clock = new FakeClock(0);
  const ids = new SeededIds({ seed: 5, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.models', version: '0.1.0' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const slots: { [S in SlotId]?: ImplOf<S> } = { journal, secrets: secrets(), sandbox: sandboxStub() };
  const provided: unknown[] = [];
  const logs: string[] = [];
  const ctx: PluginContext = {
    self: { id: 'builtin.models', version: '0.1.0', trust: 'builtin' }, dataDir: '/nonexistent',
    provide: <K extends SlotId | PointId>(target: K, impl: ImplOf<K>): boolean => {
      assert.equal(target, 'models');
      provided.push(impl);
      return accept;
    },
    slot: <K extends SlotId>(id: K): ImplOf<K> => {
      const impl = slots[id];
      if (impl === undefined) throw new Error(`模型接入的 start 不该用 ${id}`);
      return impl;
    },
    points: <K extends PointId>(id: K): readonly Contributed<ImplOf<K>>[] => {
      const all: { [P in PointId]?: readonly Contributed<ImplOf<P>>[] } = { model_provider: providers, price_source: [] };
      return all[id] ?? [];
    },
    onPointsChanged: () => () => undefined,
    remote: () => null,
    log: { debug: () => undefined, info: (msg) => { logs.push(msg); }, warn: () => undefined, error: () => undefined },
    clock, random: new SeededRandom(5), ids, secureRandom: { bytes: (n) => new Uint8Array(n) },
  };
  return { ctx, provided, logs };
}

const scripted: Contributed<ModelProvider> = { plugin: 'test.scripted', id: 'scripted', title: '脚本化假模型', trust: 'builtin', meta: null, impl: new ScriptedModel(SCRIPT) };

test('02 5.4：清单只担任 models 位置，启动时要用 journal、secrets、sandbox；start 交出同时有两面的对象', async () => {
  const m = modelsPlugin.manifest;
  assert.deepEqual([m.id, m.contributes, m.requires], ['builtin.models', [{ kind: 'slot', slot: 'models', version: 1 }], ['journal', 'secrets', 'sandbox']]);
  const { ctx, provided } = context([scripted]);
  await modelsPlugin.start(ctx);
  assert.equal(provided.length, 1);
  const service = provided[0] as ModelService;
  assert.equal(typeof service.call, 'function');
  assert.equal(typeof service.saveProvider, 'function');
  assert.ok((await service.saveProvider(scriptedConfig(SCRIPT), { kind: 'user' })).ok);
  assert.deepEqual(service.models().map((x) => x.ready), [true]);
  await modelsPlugin.stop?.('service_stopping');
});

test('03 8.3 末：扩展点里没有 test.scripted 写法（发布构建）时，测试用配置按 invalid_url 拒绝', async () => {
  const { ctx, provided } = context([]);
  await modelsPlugin.start(ctx);
  const saved = await (provided[0] as ModelService).saveProvider(scriptedConfig(SCRIPT), { kind: 'user' });
  assert.deepEqual(saved.ok ? [] : saved.errors.map((e) => e.code), ['invalid_url']);
  await modelsPlugin.stop?.('service_stopping');
});

test('位置已经绑给别人时 provide 返回 false：记一行日志，start 照常结束', async () => {
  const { ctx, provided, logs } = context([scripted], false);
  await modelsPlugin.start(ctx);
  assert.equal(provided.length, 1);
  assert.equal(logs.length, 1);
});
