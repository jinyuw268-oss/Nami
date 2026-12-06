import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import {
  CONTRACT_CATALOG, CONTRACT_MODULES, CONTRACT_PROJECTION, CONTRACT_SOURCE, journalStoreContract, makeContractEnv, MemoryJournal, noted,
  type ContractEnv, type ContractState,
} from '@product/testkit';
import { FactsFile } from '../src/sqlite/facts.js';
import { SqliteJournalStore } from '../src/store/sqlite-store.js';
import { openFactsReader } from '../src/store/reader.js';

const producer = (env: ContractEnv): MemoryJournal<ContractState> => new MemoryJournal({
  clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG, projection: CONTRACT_PROJECTION, source: CONTRACT_SOURCE, modules: CONTRACT_MODULES,
});

journalStoreContract(async (env) => {
  const store = SqliteJournalStore.open(env.tempDir('sqlite-store'));
  return { impl: { store, producer: producer(env) }, close: async () => store.close() };
}, { label: 'SqliteJournalStore' });

test('[I-01] SqliteJournalStore：关掉再打开，事件和末尾都还在，触发器齐全，只读读取器读得到', async () => {
  const env = makeContractEnv('direct');
  const dir = env.tempDir('sqlite-reopen');
  const events = await producer(env).append([noted(1), noted(2)]);
  const first = SqliteJournalStore.open(dir);
  await first.appendSealed(events);
  first.close();
  const again = SqliteJournalStore.open(dir);
  try {
    assert.deepEqual(await again.tail(), { seq: 2, hash: events[1]?.hash });
    assert.deepEqual(await again.readRange({ afterSeq: 0, limit: 10 }), events);
  } finally {
    again.close();
  }
  const reader = openFactsReader(dir);
  try {
    assert.deepEqual(reader.missingTriggers(), []);
    assert.deepEqual(reader.read({ afterSeq: 0, limit: 10 }).map((row) => row.seq), [1, 2]);
  } finally {
    reader.close();
  }
});

test('[E-12] SqliteJournalStore：大块内容文件不在了读成 purged；base64 不合格、未知上传号、读越界都拒绝', async () => {
  const store = SqliteJournalStore.open(makeContractEnv('direct').tempDir('sqlite-blobs'));
  try {
    const { uploadId } = await store.blobBegin('text/plain');
    await assert.rejects(store.blobChunk(uploadId, '不是 base64'), /base64/);
    await assert.rejects(store.blobChunk('nope', ''), /上传/);
    await store.blobChunk(uploadId, Buffer.from('abc').toString('base64'));
    const ref = await store.blobCommit(uploadId);
    await assert.rejects(store.blobCommit(uploadId), /上传/);
    await assert.rejects(store.blobRead(ref, 2, 5), /超出/);
    assert.equal(await store.blobRead(ref, 0, 3), Buffer.from('abc').toString('base64'));
    assert.deepEqual(await store.blobRead({ ...ref, hash: 'e'.repeat(64) }, 0, 1), { purged: true });
  } finally {
    store.close();
  }
});

test('[I-01] SqliteJournalStore：不合信封格式的整批拒绝；空批不写；limit 要是正整数', async () => {
  const env = makeContractEnv('direct');
  const dir = env.tempDir('sqlite-invalid');
  const store = SqliteJournalStore.open(dir);
  try {
    const [event] = await producer(env).append([noted(1)]);
    assert.ok(event);
    await assert.rejects(store.appendSealed([{ ...event, id: 'evt_bad' }]), /id/);
    assert.deepEqual(await store.tail(), { seq: 0, hash: '' });
    assert.deepEqual(await store.appendSealed([]), { seq: 0, hash: '' });
    await assert.rejects(store.readRange({ afterSeq: 0, limit: 0 }), /limit/);
  } finally {
    store.close();
  }
  assert.ok(fs.existsSync(path.join(dir, 'journal', 'journal-000001.db')));
});

// 1-restart It's...killWhen The fact that the fact that the documents were in the first place was only read to open the...the moment the watch was created, the moment the locks were being held, the moment the documents were made, the moment the documents were opened, the moment the documents were opened, the moment the documents were opened, the moment the documents were opened, the moment the documents were opened, the moment the documents were opened, the moment the documents were opened, the moment the documents were opened, the moment the documents were opened, the time the document were opened, the time the document were opened, the time the time the document was opened, the time the time the document was opened, the time the time the person was locked, the time the person was locked, the time the document was opened, the time the document was opened, the time the time the person was in the first place, the time the document was in the event of the events, the time the fact was opened.SQLite Now!database is locked,
// Subprocess to exit code 1. End of each segment with a new file: delete the library that the reader returns to the process SIGBUS Not the product.
const POLL_READER = `
import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
const end = Date.now() + workerData.ms;
const seen = new Set();
while (Date.now() < end) {
  let names = [];
  try { names = fs.readdirSync(workerData.dir); } catch { continue; }
  for (const name of names) {
    if (!name.endsWith('.db') || seen.has(name)) continue;
    const file = workerData.dir + '/' + name;
    let db;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      seen.add(name);
      try { db.prepare('SELECT seq FROM events ORDER BY seq LIMIT 1').get(); } catch { /* 表还没建好 */ }
    } catch { /* 文件还在初始化 */ }
    finally { try { db?.close(); } catch { /* 已经关了 */ } }
  }
}
parentPort?.postMessage('done');
`;

test('[1-restart] 只读读取器同时打开时，建事实文件不会因为 database is locked 失败', async () => {
  const dir = makeContractEnv('direct').tempDir('facts-busy');
  const worker = new Worker(POLL_READER, { eval: true, workerData: { dir, ms: 1500 } });
  const done = new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  const failures: string[] = [];
  for (let i = 0; i < 40 && failures.length < 3; i += 1) {
    const file = path.join(dir, `journal-${String(i).padStart(6, '0')}.db`);
    try {
      FactsFile.create(file, { firstSeq: 1 }).close();
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  await done;
  assert.deepEqual(failures, []);
});
