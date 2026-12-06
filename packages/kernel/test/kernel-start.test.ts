import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeClock, FakeModelGateway, MemoryJournal, SeededIds } from '@product/testkit';
import { Kernel, KernelStartError } from '../src/index.js';
import { harness, kernelOptions, stub } from './support.js';

const fakeGateway = (): FakeModelGateway => {
  const clock = new FakeClock(1_000);
  const ids = new SeededIds({ seed: 1, clock });
  const script = { format: 1 as const, name: 'kernel-start', clock: { startAt: 1_000 }, ids: { seed: 1 }, models: {} };
  return new FakeModelGateway({ journal: new MemoryJournal({ clock, ids }), clock, ids, script });
};

test('启动顺序：执行记录最先，其余位置按 02 第 7.2 节，只提供扩展点的随后按生产清单的顺序；担任别的位置的不启动', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const tools = stub('builtin.mcp', calls, { contributes: [{ kind: 'point', point: 'tool', id: 'mcp', version: 1, title: 'MCP' }] });
  const gateway = stub('builtin.gateway', calls, { contributes: [{ kind: 'slot', slot: 'gateway', version: 1 }] });
  const models = stub('test.fake-model', calls, {
    contributes: [{ kind: 'slot', slot: 'models', version: 1 }], start: (ctx) => { assert.equal(ctx.provide('models', fakeGateway()), true); },
  });
  const idle = stub('builtin.models', calls, { contributes: [{ kind: 'slot', slot: 'models', version: 1 }] });
  const kernel = new Kernel(kernelOptions(h, [tools, gateway, idle, models, h.journalPlugin], { models: 'test.fake-model' }));
  await kernel.start();
  assert.deepEqual(calls, ['start test.memory-journal', 'start test.fake-model', 'start builtin.gateway', 'start builtin.mcp']);
});

test('组件报告：每个位置一行；没有担任者或没 provide 的标 unavailable；模型接入由替身担任（02 第 7.5、9.2 节）', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const models = stub('test.fake-model', calls, {
    contributes: [{ kind: 'slot', slot: 'models', version: 1 }], start: (ctx) => { ctx.provide('models', fakeGateway()); },
  });
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin, models], { models: 'test.fake-model' }));
  await kernel.start();
  const report = kernel.components();
  assert.deepEqual(report.assembly, { source: 'cli', revision: 1, drift: true });
  assert.equal(report.components.length, 8);
  assert.deepEqual(report.components[0], {
    slot: 'journal', plugin: 'test.memory-journal', version: '1.0.0', trust: 'builtin', builtin: false, protected: true, state: 'active',
  });
  const byslot = new Map(report.components.map((c) => [c.slot, c]));
  assert.equal(byslot.get('models')?.plugin, 'test.fake-model');
  assert.equal(byslot.get('models')?.state, 'active');
  assert.deepEqual(byslot.get('runtime'), {
    slot: 'runtime', plugin: 'builtin.runtime', version: '0.0.0', trust: 'builtin', builtin: true, protected: false, state: 'unavailable',
  });
});

test('provide：只能在自己的 start 里、只能给清单声明过的目标；位置绑给别人时返回 false', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const seen: string[] = [];
  const idle = stub('builtin.models', calls, {
    contributes: [{ kind: 'slot', slot: 'models', version: 1 }, { kind: 'point', point: 'tool', id: 'x', version: 1, title: 'X' }],
    start: (ctx) => {
      seen.push(String(ctx.provide('models', fakeGateway())));
      assert.throws(() => ctx.provide('gateway', fakeGateway() as never), /声明/);
    },
  });
  const models = stub('test.fake-model', calls, { contributes: [{ kind: 'slot', slot: 'models', version: 1 }], start: (ctx) => { ctx.provide('models', fakeGateway()); } });
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin, models, idle], { models: 'test.fake-model' }));
  await kernel.start();
  assert.deepEqual(seen, ['false']);
});

test('slot()：执行记录给的是盖好本插件章的写入口；还没有担任者的位置立即失败', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const reader = stub('builtin.mcp', calls, {
    contributes: [{ kind: 'point', point: 'tool', id: 'mcp', version: 1, title: 'MCP' }],
    start: async (ctx) => {
      await ctx.slot('journal').append([{ type: 'service.stopping', provenance: 'observed', actor: { kind: 'system', module: 'mcp' }, scope: {}, data: { reason: 'user' } }]);
      assert.throws(() => ctx.slot('models'), /不可用/);
    },
  });
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin, reader]));
  await kernel.start();
  const events = await h.journal.get([1]);
  assert.deepEqual(events.map((e) => e.source), [{ plugin: 'builtin.mcp', version: '1.0.0' }]);
});

test('points()：扩展点的实现带插件、贡献标识、标题；onPointsChanged 在登记时通知', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  let notified = 0;
  const first = stub('builtin.mcp', calls, {
    contributes: [{ kind: 'point', point: 'model_provider', id: 'anthropic', version: 1, title: 'Anthropic 写法', meta: { wire: 'messages' } }],
    start: (ctx) => {
      ctx.onPointsChanged('model_provider', () => { notified += 1; });
      assert.equal(ctx.provide('model_provider', { id: 'anthropic' } as never, 'anthropic'), true);
    },
  });
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin, first]));
  await kernel.start();
  assert.equal(notified, 1);
  assert.deepEqual(kernel.points('model_provider').map(({ plugin, id, title, trust, meta }) => ({ plugin, id, title, trust, meta })), [
    { plugin: 'builtin.mcp', id: 'anthropic', title: 'Anthropic 写法', trust: 'builtin', meta: { wire: 'messages' } },
  ]);
});

test('[Z-411] 受保护位置没有担任者：policy、sandbox、gateway 拒绝启动，已启动的停下（02 第 7.3 节）', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin], {}, { protectedSlots: false }));
  await assert.rejects(kernel.start(), (error: unknown) => error instanceof KernelStartError && /审批与权限（policy）/.test(error.message));
  assert.ok(calls.includes('stop test.memory-journal'));
});

test('拒绝启动：清单不合格、标识重复、requires 排在后面、执行记录没有担任者；内置插件 start 抛错则停下已启动的（02 第 7.2、7.3 节）', async () => {
  const cases: [string, (calls: string[]) => Parameters<typeof kernelOptions>[1], RegExp][] = [
    ['bad manifest', () => [stub('builtin.Bad', [])], /标识/],
    ['dup', (calls) => [stub('builtin.mcp', calls), stub('builtin.mcp', calls)], /重复/],
    ['requires', (calls) => [stub('builtin.x', calls, { contributes: [{ kind: 'slot', slot: 'secrets', version: 1 }], requires: ['models'] })], /requires/],
  ];
  for (const [name, plugins, expected] of cases) {
    const calls: string[] = [];
    const h = harness(calls);
    const opts = kernelOptions(h, [h.journalPlugin, ...plugins(calls)], name === 'requires' ? { secrets: 'builtin.x' } : {});
    await assert.rejects(new Kernel(opts).start(), (error: unknown) => error instanceof KernelStartError && expected.test(error.message), name);
  }
  const noJournal = harness([]);
  const opts = kernelOptions(noJournal, []);
  await assert.rejects(new Kernel(opts).start(), /执行记录/);

  const calls: string[] = [];
  const h = harness(calls);
  const boom = stub('builtin.mcp', calls, { contributes: [{ kind: 'point', point: 'tool', id: 'm', version: 1, title: 'M' }], failStart: '起不来' });
  await assert.rejects(new Kernel(kernelOptions(h, [h.journalPlugin, boom])).start(), /builtin\.mcp.*起不来/);
  assert.deepEqual(calls, ['start test.memory-journal', 'start builtin.mcp', 'stop test.memory-journal']);
});
