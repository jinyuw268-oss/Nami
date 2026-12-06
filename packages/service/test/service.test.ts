import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { BuiltinPlugin, PluginManifest } from '@product/contracts';
import { coreEventCatalog, pluginAssemblyDriftData, serviceStartedData, type Contribution, type EventEnvelope } from '@product/protocol';
import { secretsPlugin } from '@product/secrets';
import { FakeClock, MemoryJournal, SeededIds, SeededRandom, tempDir } from '@product/testkit';
import { ServiceStartError, startService, type ServiceOptions } from '../src/index.js';

function plugin(id: BuiltinPlugin['manifest']['id'], calls: string[], contributes: Contribution[], start: BuiltinPlugin['start'] = async () => {}): BuiltinPlugin {
  const manifest: PluginManifest = {
    manifestVersion: 1, id, version: '1.0.0', name: id, description: '装配根测试用', engines: { host: '^1.0', protocol: [1] }, contributes, capabilities: [],
  };
  return {
    manifest,
    start: async (ctx) => { calls.push(`start ${id}`); await start(ctx); },
    ready: async () => { calls.push(`ready ${id}`); },
    stop: async () => { calls.push(`stop ${id}`); },
  };
}

interface Setup { opts: ServiceOptions; journal: MemoryJournal; calls: string[]; lines: string[] }

function setup(dataDir = tempDir('service')): Setup {
  const calls: string[] = [];
  const lines: string[] = [];
  const clock = new FakeClock(1_000);
  const journal = new MemoryJournal({ clock, ids: new SeededIds({ seed: 1, clock }), catalog: coreEventCatalog });
  const journalPlugin = plugin('test.memory-journal', calls, [{ kind: 'slot', slot: 'journal', version: 1 }], async (ctx) => { ctx.provide('journal', journal); });
  const mcp = plugin('builtin.mcp', calls, [{ kind: 'point', point: 'tool', id: 'mcp', version: 1, title: 'MCP' }]);
  return {
    journal, calls, lines,
    opts: {
      dataDir, plugins: [
        journalPlugin, secretsPlugin,
        // The vacant position is now refusing to activate.calls The order of commencement is the same.
        plugin('builtin.policy', [], [{ kind: 'slot', slot: 'policy', version: 1 }]),
        plugin('builtin.exec', [], [{ kind: 'slot', slot: 'sandbox', version: 1 }]),
        plugin('builtin.gateway', [], [{ kind: 'slot', slot: 'gateway', version: 1 }]),
        mcp,
      ], version: '0.1.0', mode: 'standalone', projectionVersion: 'p1',
      clock, random: new SeededRandom(3), secureRandom: { bytes: (n) => new Uint8Array(n) }, ids: new SeededIds({ seed: 2, clock }),
      logSink: { write: (line) => { lines.push(line); } }, onLogError: (error) => { throw error; },
    },
  };
}

async function all(journal: MemoryJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const event of journal.read({})) out.push(event);
  return out;
}

function withJournalSlot(dataDir: string): string {
  fs.writeFileSync(path.join(dataDir, 'assembly.json'), '{"format":1,"revision":1,"updatedAt":0,"slots":{"journal":"test.memory-journal"},"plugins":{}}');
  return dataDir;
}

test('启动：service.started（带组件报告）→ 漂移 → service.recovered → ready；事件都合乎目录（02 第 7.2 节；P1-13 完成判定）', async () => {
  const s = setup(withJournalSlot(tempDir('service-start')));
  const service = await startService(s.opts);
  const events = await all(s.journal);
  assert.deepEqual(events.map((e) => [e.type, e.source.plugin]), [
    ['service.started', 'builtin.service'], ['plugin.assembly_drift', 'builtin.kernel'], ['service.recovered', 'builtin.service'],
  ]);
  const [started, drift, recovered] = events;
  const startedData = serviceStartedData.check(started?.data);
  const driftData = pluginAssemblyDriftData.check(drift?.data);
  assert.ok(startedData.ok && driftData.ok);
  const { components, ...rest } = startedData.value;
  assert.deepEqual(rest, { version: '0.1.0', mode: 'standalone', catalogVersion: coreEventCatalog.version, projectionVersion: 'p1' });
  assert.deepEqual(components, service.components());
  assert.equal(components.components.length, 8);
  assert.equal(driftData.value.recorded, null);
  assert.deepEqual(recovered?.data, { interrupted: [] });
  assert.equal(recovered?.cause, started?.seq);
  assert.deepEqual(s.calls, ['start test.memory-journal', 'start builtin.mcp', 'ready test.memory-journal', 'ready builtin.mcp']);
});

test('停止：先写 service.stopping，再按逆序停插件', async () => {
  const s = setup(withJournalSlot(tempDir('service-stop')));
  const service = await startService(s.opts);
  s.calls.length = 0;
  await service.stop('signal');
  const events = await all(s.journal);
  assert.deepEqual(events.at(-1)?.type, 'service.stopping');
  assert.deepEqual(events.at(-1)?.data, { reason: 'signal' });
  assert.deepEqual(s.calls, ['stop builtin.mcp', 'stop test.memory-journal']);
});

test('--assembly 指定的清单：只读，组件报告标 cli；数据目录里不写 assembly.json', async () => {
  const dir = tempDir('service-cli');
  const cli = path.join(dir, 'fake.json');
  fs.writeFileSync(cli, '{"format":1,"revision":0,"updatedAt":0,"slots":{"journal":"test.memory-journal"},"plugins":{}}');
  const dataDir = path.join(dir, 'data');
  fs.mkdirSync(dataDir);
  const s = setup(dataDir);
  const service = await startService({ ...s.opts, assemblyPath: cli });
  assert.deepEqual(service.components().assembly, { source: 'cli', revision: 0, drift: true });
  assert.equal(fs.existsSync(path.join(dataDir, 'assembly.json')), false);
});

test('装配清单不合格、内核拒绝启动：都抛 ServiceStartError 并说明是哪一步；清单不合格时不启动任何插件', async () => {
  const bad = tempDir('service-bad');
  fs.writeFileSync(path.join(bad, 'assembly.json'), '{"format":9}');
  const s = setup(bad);
  await assert.rejects(startService(s.opts), (error: unknown) => error instanceof ServiceStartError && error.stage === 'assembly' && /format/.test(error.message));
  assert.deepEqual(s.calls, []);
  const noJournal = setup(tempDir('service-nojournal'));
  await assert.rejects(startService(noJournal.opts), (error: unknown) => error instanceof ServiceStartError && error.stage === 'kernel' && /builtin\.journal/.test(error.message));
});
