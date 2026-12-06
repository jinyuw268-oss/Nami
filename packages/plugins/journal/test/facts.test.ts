import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { FactsFile } from '../src/sqlite/facts.js';
import { TRIGGERS } from '../src/sqlite/schema.js';
import { fromRow, toRow } from '../src/sqlite/row.js';
import { envelope, makeTempDir } from './support.js';

function freshFile(label: string, firstSeq = 1): { file: string; facts: FactsFile } {
  const file = path.join(makeTempDir(label), 'facts.db');
  return { file, facts: FactsFile.create(file, { firstSeq }) };
}

test('[I-01] 新建的事实文件：WAL、synchronous=FULL，三个触发器都在', () => {
  const { facts } = freshFile('pragmas');
  assert.deepEqual(facts.settings(), { journalMode: 'wal', synchronous: 'full' });
  assert.deepEqual(facts.missingTriggers(), []);
  assert.deepEqual([...TRIGGERS].sort(), ['events_in_order', 'events_no_delete', 'events_no_update']);
  assert.deepEqual(facts.tail(), { seq: 0, hash: undefined });
  facts.close();
});

test('[I-01] 写进去的行按序号读回来，经编解码与原信封相同', () => {
  const { facts } = freshFile('roundtrip');
  const events = [
    envelope(1),
    envelope(2, { cause: 1, corr: 'corr_1', blobs: [{ hash: 'a'.repeat(64), size: 3, mime: 'text/plain' }] }),
    envelope(3, { via: { plugin: 'builtin.exec', trust: 'builtin' }, scope: {}, actor: { kind: 'user' } }),
  ];
  assert.deepEqual(facts.insert(events.map(toRow)), { ok: true });
  const back = facts.read({ afterSeq: 0, limit: 10 }).map(fromRow);
  assert.deepEqual(back, events.map((value) => ({ ok: true, value })));
  assert.deepEqual(facts.tail(), { seq: 3, hash: events[2]?.hash });
  facts.close();
});

test('[I-01] 按 afterSeq、untilSeq、limit 读一段', () => {
  const { facts } = freshFile('range');
  assert.deepEqual(facts.insert([1, 2, 3, 4, 5].map((seq) => toRow(envelope(seq)))), { ok: true });
  const seqs = (q: Parameters<FactsFile['read']>[0]): unknown[] => facts.read(q).map((row) => row['seq']);
  assert.deepEqual(seqs({ afterSeq: 1, limit: 2 }), [2, 3]);
  assert.deepEqual(seqs({ afterSeq: 2, untilSeq: 4, limit: 10 }), [3, 4]);
  assert.deepEqual(seqs({ afterSeq: 5, limit: 10 }), []);
  facts.close();
});

test('[I-01] 改和删都被触发器拦下', () => {
  const { file, facts } = freshFile('append-only');
  assert.deepEqual(facts.insert([toRow(envelope(1))]), { ok: true });
  facts.close();
  const raw = new DatabaseSync(file);
  assert.throws(() => raw.exec(`UPDATE events SET type = 'x.y' WHERE seq = 1`), /journal is append-only/);
  assert.throws(() => raw.exec('DELETE FROM events WHERE seq = 1'), /journal is append-only/);
  raw.close();
});

test('[I-01] 跳号的一批整批不写，末尾不变', () => {
  const { facts } = freshFile('gap');
  assert.deepEqual(facts.insert([1, 2].map((seq) => toRow(envelope(seq)))), { ok: true });
  const result = facts.insert([3, 5].map((seq) => toRow(envelope(seq))));
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.message, /seq must be contiguous/);
  assert.equal(facts.tail().seq, 2);
  facts.close();
});

test('[I-03] cause 不在本条之前的被触发器拦下', () => {
  const { facts } = freshFile('cause');
  assert.deepEqual(facts.insert([toRow(envelope(1))]), { ok: true });
  const result = facts.insert([toRow(envelope(2, { cause: 2 }))]);
  assert.equal(result.ok, false);
  assert.equal(facts.tail().seq, 1);
  facts.close();
});

test('[I-01] 新分段从自己的起始序号接着编', () => {
  const { facts } = freshFile('segment', 101);
  assert.equal(facts.insert([toRow(envelope(1))]).ok, false);
  assert.deepEqual(facts.insert([101, 102].map((seq) => toRow(envelope(seq)))), { ok: true });
  assert.equal(facts.tail().seq, 102);
  facts.close();
});

test('[I-01] 触发器被删掉时能查出来', () => {
  const { file, facts } = freshFile('trigger-gone');
  const raw = new DatabaseSync(file);
  raw.exec('DROP TRIGGER events_no_delete');
  raw.close();
  assert.deepEqual(facts.missingTriggers(), ['events_no_delete']);
  facts.close();
});

test('[I-01] 只读打开：写入者开着也能读，自己写不进去', () => {
  const { file, facts } = freshFile('readonly');
  assert.deepEqual(facts.insert([toRow(envelope(1))]), { ok: true });
  const reader = FactsFile.openReadOnly(file);
  assert.equal(reader.tail().seq, 1);
  assert.deepEqual(reader.missingTriggers(), []);
  assert.equal(reader.insert([toRow(envelope(2))]).ok, false);
  assert.deepEqual(facts.insert([toRow(envelope(2))]), { ok: true });
  assert.equal(reader.read({ afterSeq: 0, limit: 10 }).length, 2);
  reader.close();
  facts.close();
});

test('[I-01] 坏行解不出信封：数据不是 JSON、哈希不是 32 字节', () => {
  const good = toRow(envelope(1));
  const stored = { ...good, hash: good.hash };
  assert.equal(fromRow(stored).ok, true);
  assert.equal(fromRow({ ...stored, data: '{oops' }).ok, false);
  assert.equal(fromRow({ ...stored, hash: new Uint8Array(31) }).ok, false);
  assert.equal(fromRow({ ...stored, source: 'builtin.orchestrator' }).ok, false);
});
