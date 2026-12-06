import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { EventEnvelope } from '@product/protocol';
import { eventHash } from '../src/chain.js';
import { checkFactsAtStartup, DerivedStore } from '../src/derived/index.js';
import { FactsFile } from '../src/sqlite/facts.js';
import { toRow } from '../src/sqlite/row.js';
import { SqliteJournalStore } from '../src/store/sqlite-store.js';
import { envelope, makeTempDir } from './support.js';

function sealed(n: number): EventEnvelope[] {
  let prev = '';
  return Array.from({ length: n }, (_, i) => {
    const draft = envelope(i + 1);
    const hash = eventHash(prev, draft);
    assert.ok(hash.ok);
    prev = hash.value;
    return { ...draft, hash: hash.value };
  });
}

async function dataDir(events: EventEnvelope[]): Promise<string> {
  const dir = makeTempDir('startup');
  const store = SqliteJournalStore.open(dir);
  await store.appendSealed(events);
  store.close();
  return dir;
}

const factsFile = (dir: string): string => path.join(dir, 'journal', 'journal-000001.db');

test('[I-01] 启动核对：触发器齐全、最后 1000 条哈希链接得上就通过，给出末尾；空记录也通过', async () => {
  const events = sealed(5);
  assert.deepEqual(checkFactsAtStartup(await dataDir(events)), { ok: true, tail: { seq: 5, hash: events[4]?.hash } });
  assert.deepEqual(checkFactsAtStartup(await dataDir([])), { ok: true, tail: { seq: 0, hash: '' } });
});

test('[I-01] 启动核对：窗口里有一条哈希接不上就拒绝启动，说出第几条；窗口之前的断口不在这一步查', async () => {
  const events = sealed(6);
  const dir = makeTempDir('startup-forged');
  fs.mkdirSync(path.join(dir, 'journal'));
  const facts = FactsFile.create(factsFile(dir), { firstSeq: 1 });
  const forged = events.map((e) => (e.seq === 2 ? { ...e, data: { tampered: true } } : e));
  assert.deepEqual(facts.insert(forged.map(toRow)), { ok: true });
  facts.close();
  const result = checkFactsAtStartup(dir);
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.problems.join('\n'), /第 2 条/);
  assert.equal(checkFactsAtStartup(dir, { window: 3 }).ok, true);
});

test('[I-01] 启动核对：少了触发器、没有事实文件都拒绝启动，不自动修复', async () => {
  const dir = await dataDir(sealed(2));
  const db = new DatabaseSync(factsFile(dir));
  db.exec('DROP TRIGGER events_no_delete');
  db.close();
  const result = checkFactsAtStartup(dir);
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.problems.join('\n'), /events_no_delete/);
  const reopened = new DatabaseSync(factsFile(dir), { readOnly: true });
  assert.equal(reopened.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'trigger'`).get()?.['n'], 2);
  reopened.close();
  assert.equal(checkFactsAtStartup(makeTempDir('startup-empty')).ok, false);
});

test('[E-11] derived.db：存快照、按规则版本和序号上限取最新的；版本不同的不取', () => {
  const dir = makeTempDir('derived');
  const derived = DerivedStore.open(dir);
  try {
    assert.equal(derived.rebuilt, undefined);
    assert.equal(derived.latestSnapshot('p@1', 100), undefined);
    derived.saveSnapshot({ atSeq: 10, projectionVersion: 'p@1', state: { n: 10 } });
    derived.saveSnapshot({ atSeq: 20, projectionVersion: 'p@1', state: { n: 20 } });
    derived.saveSnapshot({ atSeq: 30, projectionVersion: 'p@2', state: { n: 30 } });
    derived.saveSnapshot({ atSeq: 20, projectionVersion: 'p@1', state: { n: 21 } });
    assert.deepEqual(derived.latestSnapshot('p@1', 100), { atSeq: 20, projectionVersion: 'p@1', state: { n: 21 } });
    assert.deepEqual(derived.latestSnapshot('p@1', 15), { atSeq: 10, projectionVersion: 'p@1', state: { n: 10 } });
    assert.equal(derived.latestSnapshot('p@3', 100), undefined);
  } finally {
    derived.close();
  }
  const again = DerivedStore.open(dir);
  try {
    assert.equal(again.latestSnapshot('p@2', 30)?.atSeq, 30);
  } finally {
    again.close();
  }
});

test('[E-11] derived.db 坏了：整个删掉重建，说明原因；坏的快照行也当整份坏处理', () => {
  const dir = makeTempDir('derived-broken');
  fs.writeFileSync(path.join(dir, 'derived.db'), '这不是数据库');
  const rebuilt = DerivedStore.open(dir);
  try {
    assert.match(rebuilt.rebuilt ?? '', /.+/);
    assert.equal(rebuilt.latestSnapshot('p@1', 10), undefined);
    rebuilt.saveSnapshot({ atSeq: 1, projectionVersion: 'p@1', state: { ok: true } });
  } finally {
    rebuilt.close();
  }
  const db = new DatabaseSync(path.join(dir, 'derived.db'));
  db.exec(`UPDATE snapshots SET state = '{坏' WHERE at_seq = 1`);
  db.close();
  const derived = DerivedStore.open(dir);
  try {
    assert.equal(derived.latestSnapshot('p@1', 10), undefined);
    assert.match(derived.rebuilt ?? '', /快照/);
    derived.saveSnapshot({ atSeq: 2, projectionVersion: 'p@1', state: {} });
    assert.equal(derived.latestSnapshot('p@1', 10)?.atSeq, 2);
  } finally {
    derived.close();
  }
});
