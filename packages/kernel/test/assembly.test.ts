import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Assembly } from '@product/contracts';
import type { RecordedAssembly } from '@product/protocol';
import { FakeClock, tempDir } from '@product/testkit';
import { assemblyHash, checkDrift, loadAssembly, recordedAssemblyOf, resolveSlots, SLOT_ORDER } from '../src/index.js';

const FAKE_MODEL_TEXT = '{"format":1,"plugins":{},"revision":0,"slots":{"models":"test.fake-model"},"updatedAt":0}';
const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const fakeModel = (): Assembly => ({ format: 1, revision: 0, updatedAt: 0, slots: { models: 'test.fake-model' }, plugins: {} });

test('assemblyHash：解析后的对象按 RFC 8785 规范化再取 SHA-256，键序和空白不影响（02 第 7.1 节，Z-208）', () => {
  assert.equal(assemblyHash(fakeModel()), sha(FAKE_MODEL_TEXT));
  const reordered: Assembly = { plugins: {}, slots: { models: 'test.fake-model' }, updatedAt: 0, revision: 0, format: 1 };
  assert.equal(assemblyHash(reordered), sha(FAKE_MODEL_TEXT));
});

test('没有 assembly.json：写出 revision 1、全部默认的清单，文件只给当前用户（02 第 7.3 节第 1 行）', () => {
  const dataDir = tempDir('asm-first');
  const clock = new FakeClock(1_000);
  const result = loadAssembly({ dataDir, clock });
  assert.ok(result.ok);
  assert.deepEqual(result.assembly, { format: 1, revision: 1, updatedAt: 1_000, slots: {}, plugins: {} });
  assert.equal(result.source, 'data_dir');
  assert.equal(result.created, true);
  const file = path.join(dataDir, 'assembly.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const again = loadAssembly({ dataDir, clock });
  assert.ok(again.ok);
  assert.equal(again.created, false);
  assert.equal(again.hash, result.hash);
  assert.deepEqual(fs.readdirSync(dataDir), ['assembly.json']);
});

test('--assembly：只读不写回，source 为 cli；样本带空白照样算出同一个摘要', () => {
  const dir = tempDir('asm-cli');
  const cliPath = path.join(dir, 'fake-model.json');
  fs.writeFileSync(cliPath, `{\n  "format": 1, "revision": 0, "updatedAt": 0,\n  "slots": { "models": "test.fake-model" }, "plugins": {}\n}\n`);
  const dataDir = path.join(dir, 'data');
  const result = loadAssembly({ dataDir, cliPath, clock: new FakeClock(5) });
  assert.ok(result.ok);
  assert.equal(result.source, 'cli');
  assert.equal(result.hash, sha(FAKE_MODEL_TEXT));
  assert.equal(fs.existsSync(dataDir), false);
  const missing = loadAssembly({ dataDir, cliPath: path.join(dir, 'nope.json'), clock: new FakeClock(5) });
  assert.ok(!missing.ok);
  assert.equal(missing.kind, 'unreadable');
});

test('清单读不出或格式不对：不写任何东西，报出是哪一处（02 第 7.3 节第 2 行）', () => {
  const cases: [string, RegExp][] = [
    ['{ not json', /JSON/],
    ['{"format":2,"revision":1,"updatedAt":0,"slots":{},"plugins":{}}', /format/],
    ['{"format":1,"revision":1,"updatedAt":0,"slots":{"ledger":"builtin.x"},"plugins":{}}', /ledger/],
    ['{"format":1,"revision":1,"updatedAt":0,"slots":{},"plugins":{},"extra":true}', /extra/],
  ];
  for (const [text, expected] of cases) {
    const dataDir = tempDir('asm-bad');
    fs.writeFileSync(path.join(dataDir, 'assembly.json'), text);
    const result = loadAssembly({ dataDir, clock: new FakeClock(0) });
    assert.ok(!result.ok, text);
    assert.equal(result.kind, 'invalid');
    assert.match(result.problems.join('\n'), expected);
    assert.equal(fs.readFileSync(path.join(dataDir, 'assembly.json'), 'utf8'), text);
  }
});

test('位置解析：没写的由默认担任者担任，写了的用清单的；清单引用生产清单里没有的插件就报（02 第 7.3 节第 3 行）', () => {
  const available = new Set(['builtin.journal', 'test.fake-model', 'builtin.exec']);
  const ok = resolveSlots(fakeModel(), available);
  assert.ok(ok.ok);
  assert.equal(ok.slots.models, 'test.fake-model');
  assert.equal(ok.slots.sandbox, 'builtin.exec');
  assert.equal(ok.slots.journal, 'builtin.journal');
  assert.deepEqual(Object.keys(ok.slots).sort(), [...SLOT_ORDER].sort());
  const bad = resolveSlots({ ...fakeModel(), slots: { journal: 'com.example.store' } }, available);
  assert.ok(!bad.ok);
  assert.match(bad.problems.join('\n'), /journal.*com\.example\.store/);
});

const recorded = (over: Partial<RecordedAssembly> = {}): RecordedAssembly => ({
  stamp: { assemblyRevision: 3, assemblyHash: 'a'.repeat(64) }, plugins: {}, slots: {}, ...over,
});

test('漂移：记录里的装配与清单的修订号、摘要都相同就不算（02 第 7.4 节）', () => {
  assert.equal(checkDrift({ assembly: { ...fakeModel(), revision: 3 }, hash: 'a'.repeat(64), source: 'data_dir' }, recorded()), null);
});

test('漂移：修订号或摘要不同就记；文件比记录多给的位置担任者（执行记录除外）列进 held，这次不生效', () => {
  const assembly: Assembly = { ...fakeModel(), revision: 4, slots: { models: 'test.fake-model', journal: 'test.memory-journal' } };
  const drift = checkDrift({ assembly, hash: 'b'.repeat(64), source: 'data_dir' }, recorded());
  assert.ok(drift !== null);
  assert.deepEqual(drift.data.file, { revision: 4, hash: 'b'.repeat(64), source: 'data_dir' });
  assert.deepEqual(drift.data.recorded, { revision: 3, hash: 'a'.repeat(64) });
  assert.deepEqual(drift.data.held.map((h) => h.slot), ['models']);
  assert.deepEqual(drift.effectiveSlots, { journal: 'test.memory-journal' });
});

test('漂移：用 --assembly 启动的不扣留，记录里的装配为 null 时也一样（02 第 7.4 节末条）', () => {
  const cli = checkDrift({ assembly: fakeModel(), hash: 'b'.repeat(64), source: 'cli' }, recorded());
  assert.ok(cli !== null);
  assert.deepEqual(cli.data.held, []);
  assert.deepEqual(cli.effectiveSlots, { models: 'test.fake-model' });
  const fresh = checkDrift({ assembly: fakeModel(), hash: 'b'.repeat(64), source: 'cli' }, null);
  assert.ok(fresh !== null);
  assert.deepEqual(fresh.data.held, []);
  assert.deepEqual(fresh.effectiveSlots, { models: 'test.fake-model' });
});

test('[Z-374] 记录里的装配为 null 时和空装配比：全是默认（含写明默认担任者的）不算；多给的扣留，这次不生效', () => {
  const plain: Assembly = { format: 1, revision: 1, updatedAt: 0, slots: {}, plugins: {} };
  assert.equal(checkDrift({ assembly: plain, hash: 'c'.repeat(64), source: 'data_dir' }, null), null);
  const spelledOut: Assembly = { ...plain, slots: { journal: 'builtin.journal', sandbox: 'builtin.exec', models: 'builtin.models' } };
  assert.equal(checkDrift({ assembly: spelledOut, hash: 'c'.repeat(64), source: 'data_dir' }, null), null);
  const fresh = checkDrift({ assembly: fakeModel(), hash: 'c'.repeat(64), source: 'data_dir' }, null);
  assert.ok(fresh !== null);
  assert.equal(fresh.data.recorded, null);
  assert.deepEqual(fresh.data.held, [{ slot: 'models', what: '由 test.fake-model 担任' }]);
  assert.deepEqual(fresh.effectiveSlots, {});
  const newJournal = checkDrift({ assembly: { ...plain, slots: { journal: 'test.memory-journal' } }, hash: 'c'.repeat(64), source: 'data_dir' }, null);
  assert.ok(newJournal !== null);
  assert.deepEqual(newJournal.data.held, []);
  assert.deepEqual(newJournal.effectiveSlots, { journal: 'test.memory-journal' });
});

test('recordedAssemblyOf：从推算状态取 assembly；没有这一项、为 null 或格式不对都当 null', () => {
  assert.deepEqual(recordedAssemblyOf({ assembly: recorded() }), recorded());
  assert.equal(recordedAssemblyOf({ assembly: null }), null);
  assert.equal(recordedAssemblyOf({}), null);
  assert.equal(recordedAssemblyOf(undefined), null);
  assert.equal(recordedAssemblyOf({ assembly: { stamp: 1 } }), null);
});
