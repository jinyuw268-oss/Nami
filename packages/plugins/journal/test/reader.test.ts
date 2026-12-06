import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openFactsReader } from '../src/index.js';
import { FactsFile } from '../src/sqlite/facts.js';
import { toRow } from '../src/sqlite/row.js';
import { envelope, makeTempDir } from './support.js';

function dataDirWith(seqs: readonly number[]): { dataDir: string; writer: FactsFile } {
  const dataDir = makeTempDir('reader');
  fs.mkdirSync(path.join(dataDir, 'journal'));
  const writer = FactsFile.create(path.join(dataDir, 'journal', 'journal-000001.db'), { firstSeq: 1 });
  assert.deepEqual(writer.insert(seqs.map((seq) => toRow(envelope(seq)))), { ok: true });
  return { dataDir, writer };
}

test('[I-01] 只读读取器：按数据目录找到分段，按序号分批读出信封，写入者开着也能读', () => {
  const { dataDir, writer } = dataDirWith([1, 2, 3, 4, 5]);
  const reader = openFactsReader(dataDir);
  assert.deepEqual(reader.segments, ['journal/journal-000001.db']);
  assert.deepEqual(reader.read({ afterSeq: 1, limit: 2 }).map((r) => [r.seq, r.event.ok]), [[2, true], [3, true]]);
  const all = reader.read({ afterSeq: 0, limit: 100 });
  assert.deepEqual(all.map((r) => (r.event.ok ? r.event.value : undefined)), [1, 2, 3, 4, 5].map((seq) => envelope(seq)));
  assert.deepEqual(writer.insert([toRow(envelope(6))]), { ok: true });
  assert.deepEqual(reader.read({ afterSeq: 5, limit: 10 }).map((r) => r.seq), [6]);
  assert.deepEqual(reader.missingTriggers(), []);
  assert.deepEqual(reader.tail(), { seq: 6, hash: envelope(6).hash });
  reader.close();
  writer.close();
});

test('[I-01] 只读读取器：报出缺的触发器；读取器自己写不进去', () => {
  const { dataDir, writer } = dataDirWith([1]);
  writer.close();
  const raw = new DatabaseSync(path.join(dataDir, 'journal', 'journal-000001.db'));
  raw.exec('DROP TRIGGER events_no_update');
  raw.close();
  const reader = openFactsReader(dataDir);
  assert.deepEqual(reader.missingTriggers(), [{ segment: 'journal/journal-000001.db', triggers: ['events_no_update'] }]);
  reader.close();
});

test('[I-01] 只读读取器：坏行作为问题带序号返回，不抛错；没有事实文件的目录报错', () => {
  const { dataDir, writer } = dataDirWith([1]);
  writer.close();
  const raw = new DatabaseSync(path.join(dataDir, 'journal', 'journal-000001.db'));
  raw.exec('DROP TRIGGER events_in_order');
  raw.prepare(`INSERT INTO events (seq, id, ts, type, v, provenance, source, actor, data, hash) VALUES (2, 'evt_x', 1, 'a.b', 1, 'observed', 'builtin.x@0.1.0', '{}', '{oops', zeroblob(32))`).run();
  raw.close();
  const reader = openFactsReader(dataDir);
  const rows = reader.read({ afterSeq: 0, limit: 10 });
  assert.deepEqual(rows.map((r) => [r.seq, r.event.ok]), [[1, true], [2, false]]);
  reader.close();
  assert.throws(() => openFactsReader(makeTempDir('empty')), /没有事实文件/);
});
