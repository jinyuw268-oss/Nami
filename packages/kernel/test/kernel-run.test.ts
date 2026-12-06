import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LocalApi } from '@product/contracts';
import type { EventDraft } from '@product/protocol';
import { Kernel } from '../src/index.js';
import { harness, kernelOptions, stub } from './support.js';

const stopping = (reason: 'user' | 'shell'): EventDraft => ({
  type: 'service.stopping', provenance: 'observed', actor: { kind: 'system', module: 'x' }, scope: {}, data: { reason },
});

test('recover：按启动顺序调用，各插件的草稿由内核盖各自的章写入，cause 指向 service.started；返回按类型计的条数（02 第 7.2 节）', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const first = stub('builtin.mcp', calls, {
    contributes: [{ kind: 'point', point: 'tool', id: 'mcp', version: 1, title: 'MCP' }],
    recover: () => [stopping('user'), { ...stopping('shell'), cause: 1 }],
  });
  const second = stub('builtin.skills', calls, { contributes: [{ kind: 'point', point: 'skill_source', id: 'md', version: 1, title: 'SKILL.md' }], recover: () => [stopping('user')] });
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin, first, second]));
  await kernel.start();
  const [started] = await kernel.journalFor({ plugin: 'builtin.service', version: '1.0.0' }).append([stopping('user')]);
  assert.ok(started !== undefined);
  calls.length = 0;
  const counts = await kernel.recover(started.seq);
  assert.deepEqual(calls, ['recover test.memory-journal', 'recover builtin.mcp', 'recover builtin.skills']);
  assert.deepEqual(counts, [{ type: 'service.stopping', count: 3 }]);
  const written = await h.journal.get([2, 3, 4]);
  assert.deepEqual(written.map((e) => [e.source.plugin, e.cause]), [['builtin.mcp', 1], ['builtin.mcp', 1], ['builtin.skills', 1]]);
});

test('ready 按启动顺序，stop 按逆序；某个插件 stop 抛错照样停其余的，并记一行 error 日志（02 第 6.2 节）', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const first = stub('builtin.mcp', calls, { contributes: [{ kind: 'point', point: 'tool', id: 'mcp', version: 1, title: 'MCP' }] });
  const second = stub('builtin.skills', calls, { contributes: [{ kind: 'point', point: 'skill_source', id: 'md', version: 1, title: 'SKILL.md' }] });
  second.stop = async () => { calls.push('stop builtin.skills'); throw new Error('关不掉'); };
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin, first, second]));
  await kernel.start();
  calls.length = 0;
  await kernel.ready();
  await kernel.stop();
  assert.deepEqual(calls, [
    'ready test.memory-journal', 'ready builtin.mcp', 'ready builtin.skills', 'stop builtin.skills', 'stop builtin.mcp', 'stop test.memory-journal',
  ]);
  assert.ok(h.lines.some((line) => line.includes('"level":"error"') && line.includes('关不掉')));
});

test('slot：装配根取位置的担任者，没有担任者是 undefined；onAssembling 在执行记录打开之后、装其余位置之前调一次', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const api: LocalApi = {
    start: async () => ({ apiVersion: 1, port: 1 }), registerBootSecret: async () => undefined,
    mintLoginCode: async () => ({ code: 'x', expiresAt: 0 }), stop: async () => undefined,
  };
  const gateway = stub('builtin.gateway', calls, {
    contributes: [{ kind: 'slot', slot: 'gateway', version: 1 }],
    start: (ctx) => { ctx.provide('gateway', api); },
  });
  const kernel = new Kernel(kernelOptions(h, [h.journalPlugin, gateway]));
  await kernel.start(() => calls.push('assembling'));
  assert.deepEqual(calls, ['start test.memory-journal', 'assembling', 'start builtin.gateway']);
  assert.equal(kernel.slot('gateway'), api);
  assert.equal(kernel.slot('models'), undefined);
});
