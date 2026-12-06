// builtin.journal Plugin (02 Section 5.1, 5.4, 7.2;01 Section 9.1 1, 2 moves): start Opens the records in the data catalogue, checks the end, and then goes to the world's extrapolation and snapshot cache.
// Take the tape.appendAs Implementation records provide Here.journal location; restarting as it is; no start-up at the end of the sentence; stop Turn off the file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { ImplOf, JournalCore, PluginContext } from '@product/contracts';
import { createWorldProjection, worldStateSchema, type Projected, type WorldState } from '@product/projection';
import type { EventDraft } from '@product/protocol';
import { CONTRACT_MODULES, CONTRACT_SOURCE, FakeClock, noted, SeededIds } from '@product/testkit';
import { DerivedStore } from '../src/derived/index.js';
import { createJournalPlugin } from '../src/plugin.js';
import { FakeRedactor, SECRET_CATALOG, STORED } from './secret-support.js';
import { makeTempDir } from './support.js';

interface Ctx { ctx: PluginContext; provided: unknown[]; logs: string[] }

function context(dataDir: string, opts: { bound?: boolean; seed?: number; secrets?: () => unknown } = {}): Ctx {
  const clock = new FakeClock(1_000);
  const provided: unknown[] = [];
  const logs: string[] = [];
  const log = { debug: (m: string) => { logs.push(m); }, info: (m: string) => { logs.push(m); }, warn: (m: string) => { logs.push(m); }, error: (m: string) => { logs.push(m); } };
  const unused = (name: string) => () => { throw new Error(`测试里不该调 ${name}`); };
  const ctx: PluginContext = {
    self: { id: 'builtin.journal', version: '0.1.0', trust: 'builtin' }, dataDir,
    provide: (target, impl) => { provided.push({ target, impl }); return opts.bound !== true; },
    slot: ((id: string) => (id === 'secrets' ? (opts.secrets ?? (() => new FakeRedactor()))() : unused(`slot(${id})`)())) as PluginContext['slot'], points: unused('points'), onPointsChanged: unused('onPointsChanged'), remote: unused('remote'),
    log, clock, random: { next: () => 0.5 } as PluginContext['random'], secureRandom: { bytes: (n) => new Uint8Array(n) }, ids: new SeededIds({ seed: opts.seed ?? 1, clock }),
  };
  return { ctx, provided, logs };
}

function journalOf(c: Ctx): JournalCore<Projected<WorldState>> {
  const entry = c.provided[0] as { target: string; impl: ImplOf<'journal'> } | undefined;
  assert.equal(entry?.target, 'journal');
  const impl = entry.impl;
  assert.ok('appendAs' in impl && typeof impl.appendAs === 'function', '担任 journal 的对象要带 appendAs（JournalCore）');
  return impl as JournalCore<Projected<WorldState>>;
}

const service = { plugin: 'builtin.service', version: '0.1.0' } as const;
const recovered = (): EventDraft => ({ type: 'service.recovered', provenance: 'observed', actor: { kind: 'system', module: 'service' }, scope: {}, data: { interrupted: [] } });

test('[P1-08] builtin.journal：清单担任 journal 位置；start 后 provide 带 appendAs 的执行记录，写进数据目录，view 是世界推算', async () => {
  const plugin = createJournalPlugin({ onWriteFailed: () => {} });
  assert.equal(plugin.manifest.id, 'builtin.journal');
  assert.deepEqual(plugin.manifest.contributes, [{ kind: 'slot', slot: 'journal', version: 1 }]);
  const dir = makeTempDir('plugin');
  const c = context(dir);
  await plugin.start(c.ctx);
  const journal = journalOf(c);
  const [event] = await journal.appendAs(service, [recovered()]);
  assert.equal(event?.seq, 1);
  assert.equal(journal.head(), 1);
  assert.equal(journal.view().headSeq, 1);
  assert.ok('tasks' in journal.view());
  assert.ok(fs.existsSync(path.join(dir, 'journal')));
  await plugin.stop?.('service_stopping');
});

test('[P1-10] builtin.journal：重启接着原来的末尾写，推算状态接上', async () => {
  const dir = makeTempDir('plugin-restart');
  const first = createJournalPlugin({ onWriteFailed: () => {} });
  const a = context(dir);
  await first.start(a.ctx);
  await journalOf(a).appendAs(service, [recovered(), recovered()]);
  await first.stop?.('service_stopping');
  const second = createJournalPlugin({ onWriteFailed: () => {} });
  const b = context(dir, { seed: 2 });
  await second.start(b.ctx);
  const journal = journalOf(b);
  assert.equal(journal.head(), 2);
  assert.equal(journal.view().headSeq, 2);
  const [next] = await journal.appendAs(service, [recovered()]);
  assert.equal(next?.seq, 3);
  await second.stop?.('service_stopping');
});

test('[P1-10] builtin.journal：重启补齐后存进 derived.db 的快照，按 projection 导出的 worldStateSchema 核得过，下次启动从它接着推', async () => {
  const dir = makeTempDir('plugin-snapshot');
  const first = createJournalPlugin({ onWriteFailed: () => {} });
  const a = context(dir);
  await first.start(a.ctx);
  await journalOf(a).appendAs(service, [recovered(), recovered()]);
  await first.stop?.('service_stopping');
  const second = createJournalPlugin({ onWriteFailed: () => {} });
  await second.start(context(dir, { seed: 2 }).ctx);
  await second.stop?.('service_stopping');
  const derived = DerivedStore.open(dir);
  const saved = derived.latestSnapshot(createWorldProjection().projectionVersion, 2);
  derived.close();
  assert.equal(saved?.atSeq, 2);
  assert.equal(worldStateSchema.check(saved?.state).ok, true);
  const third = createJournalPlugin({ onWriteFailed: () => {} });
  const c = context(dir, { seed: 3 });
  await third.start(c.ctx);
  assert.equal(journalOf(c).view().headSeq, 2);
  await third.stop?.('service_stopping');
});

test('[P1-10] builtin.journal：触发器被删了，启动时核对不过就拒绝启动，不 provide', async () => {
  const dir = makeTempDir('plugin-broken');
  const first = createJournalPlugin({ onWriteFailed: () => {} });
  const a = context(dir);
  await first.start(a.ctx);
  await journalOf(a).appendAs(service, [recovered()]);
  await first.stop?.('service_stopping');
  const { DatabaseSync } = await import('node:sqlite');
  const segment = fs.readdirSync(path.join(dir, 'journal')).find((name) => name.endsWith('.db'));
  assert.ok(segment);
  const db = new DatabaseSync(path.join(dir, 'journal', segment));
  db.exec('DROP TRIGGER events_no_update');
  db.close();
  const b = context(dir);
  await assert.rejects(createJournalPlugin({ onWriteFailed: () => {} }).start(b.ctx), /events_no_update/);
  assert.deepEqual(b.provided, []);
});

test('[P1-08] builtin.journal：journal 位置绑给了别人时记一行日志，不报错', async () => {
  const plugin = createJournalPlugin({ onWriteFailed: () => {} });
  const c = context(makeTempDir('plugin-bound'), { bound: true });
  await plugin.start(c.ctx);
  assert.equal(c.logs.length, 1);
  await plugin.stop?.('service_stopping');
});

test('[ST-1.3] builtin.journal：写入经 secrets 位置的脱敏器做密钥检查；位置还没人担任时不受理写入', async () => {
  const dir = makeTempDir('plugin-secrets');
  let secrets: FakeRedactor | undefined;
  const plugin = createJournalPlugin({ onWriteFailed: () => {}, catalog: SECRET_CATALOG, modules: CONTRACT_MODULES });
  const c = context(dir, { secrets: () => secrets });
  await plugin.start(c.ctx);
  const journal = journalOf(c);
  const said: EventDraft = { ...noted(1), type: 'contract.said', data: { text: `含 ${STORED}` } };
  await assert.rejects(journal.appendAs(CONTRACT_SOURCE, [noted(1)]), { name: 'JournalAppendError', reason: 'secret' });
  await assert.rejects(journal.blobs.put(new TextEncoder().encode('x'), 'text/plain'), /密钥检查还没就绪/);
  secrets = new FakeRedactor();
  await assert.rejects(journal.appendAs(CONTRACT_SOURCE, [said]), { reason: 'secret' });
  assert.equal(journal.head(), 1);
  const [leak] = await journal.get([1]);
  assert.deepEqual([leak?.type, leak?.source.plugin], ['secret.leak_blocked', 'builtin.journal']);
  const ref = await journal.blobs.put(new TextEncoder().encode(STORED), 'text/plain');
  const opened = await journal.blobs.open(ref);
  assert.ok(!('purged' in opened));
  const parts: Uint8Array[] = [];
  for await (const part of opened) parts.push(part);
  assert.equal(Buffer.concat(parts).toString('utf8'), '[已隐去：provider:deepseek]');
  assert.deepEqual([...new Set(secrets.outlets)], ['journal', 'blob']);
  await plugin.stop?.('service_stopping');
});
