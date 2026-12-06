import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SecretRedactor } from '@product/contracts';
import { coreEventCatalog } from '@product/protocol';
import { testOnlyMarks } from '../../src/accept/test-only.js';
import { FakeClock } from '../../src/core/fake-clock.js';
import { MemoryJournal } from '../../src/core/memory-journal.js';
import { SeededIds } from '../../src/core/seeded.js';
import { FakeModelGateway } from '../../src/models/fake-gateway.js';
import { fakeModelPlugin } from '../../src/models/fake-model-plugin.js';
import type { ModelScript } from '../../src/models/scripted.js';

const SCRIPT: ModelScript = {
  format: 1, name: 'plugin', clock: { startAt: 0 }, ids: { seed: 4 },
  models: { m: { caps: { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: false }, turns: [{ id: 't', reply: { text: 'ok' } }] } },
};

const redactor: SecretRedactor = {
  version: '1', check: () => [], redact: (value) => ({ value, hits: [] }), redactJson: (value) => ({ value, hits: [] }),
  stream: () => ({ push: (c) => c, flush: () => '', hits: [] }),
};

function context(accept: boolean): { ctx: Parameters<ReturnType<typeof fakeModelPlugin>['start']>[0]; provided: unknown[]; logs: string[] } {
  const clock = new FakeClock(0);
  const ids = new SeededIds({ seed: 4, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'test.fake-model', version: '0.1.0' }, modules: { 'test.fake-model': 'models' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const provided: unknown[] = [];
  const logs: string[] = [];
  const ctx = {
    slot: (id: string) => (id === 'journal' ? journal : redactor),
    provide: (target: string, impl: unknown) => { assert.equal(target, 'models'); provided.push(impl); return accept; },
    clock, ids, log: { info: (m: string) => { logs.push(m); } },
  };
  return { ctx: ctx as never, provided, logs };
}

test('03 14：test.fake-model 的插件入口担任 models 位置，交出 FakeModelGateway；文件登记为测试专用', async () => {
  const plugin = fakeModelPlugin({ script: SCRIPT });
  assert.deepEqual([plugin.manifest.id, plugin.manifest.contributes, plugin.manifest.requires], ['test.fake-model', [{ kind: 'slot', slot: 'models', version: 1 }], ['journal', 'secrets']]);
  const { ctx, provided } = context(true);
  await plugin.start(ctx);
  assert.ok(provided[0] instanceof FakeModelGateway);
  assert.equal(plugin.gateway(), provided[0]);
  assert.deepEqual(plugin.gateway()?.models().map((m) => m.ref.modelId), ['m']);
  assert.ok(testOnlyMarks().includes('@@test-only@@/fake-model'));
  await plugin.stop?.('service_stopping');
  assert.equal(plugin.gateway(), undefined);
});

test('models 位置已被别的插件担任时不担任，记一行日志', async () => {
  const plugin = fakeModelPlugin({ script: SCRIPT });
  const { ctx, logs } = context(false);
  await plugin.start(ctx);
  assert.equal(plugin.gateway(), undefined);
  assert.equal(logs.length, 1);
});
