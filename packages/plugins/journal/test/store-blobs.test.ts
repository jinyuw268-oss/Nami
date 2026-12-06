import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { JournalStore } from '@product/contracts';
import { makeContractEnv, MemoryJournal } from '@product/testkit';
import { SqliteJournalStore } from '../src/store/index.js';
import { StoreBlobs } from '../src/writer/index.js';

async function bytesOf(opened: AsyncIterable<Uint8Array> | { purged: true }): Promise<Buffer> {
  assert.ok(!('purged' in opened), '应当读得到');
  const parts: Uint8Array[] = [];
  for await (const part of opened) parts.push(part);
  return Buffer.concat(parts);
}

type Env = ReturnType<typeof makeContractEnv>;
const stores: { label: string; make(env: Env): { store: JournalStore; close(): void } }[] = [
  { label: 'MemoryJournal', make: (env) => ({ store: new MemoryJournal({ clock: env.clock, ids: env.ids }), close: () => undefined }) },
  { label: 'SqliteJournalStore', make: (env) => {
    const store = SqliteJournalStore.open(env.tempDir('store-blobs'));
    return { store, close: () => store.close() };
  } },
];

for (const { label, make } of stores) {
  test(`[I-18] StoreBlobs（${label}）：put 分块上传、open 分块读回；同样内容同一个引用；流式 put 与 stage 写完 commit 结果一致`, async () => {
    const env = makeContractEnv('direct');
    const { store, close } = make(env);
    try {
      const blobs = new StoreBlobs(store, { stagingDir: env.tempDir('store-blobs-staging'), chunkBytes: 4 });
      const bytes = new TextEncoder().encode('一段不止四个字节的笔记');
      const ref = await blobs.put(bytes, 'text/plain');
      assert.deepEqual(ref, { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, mime: 'text/plain' });
      assert.deepEqual(await bytesOf(await blobs.open(ref)), Buffer.from(bytes));
      assert.deepEqual(await blobs.put(bytes, 'text/plain'), ref);
      const streamed = await blobs.put((async function* parts() {
        yield bytes.subarray(0, 5);
        yield bytes.subarray(5);
      })(), 'text/plain');
      assert.deepEqual(streamed, ref);
      const staged = await blobs.stage();
      await writeFile(staged.path, bytes);
      assert.deepEqual(await staged.commit('text/plain'), ref);
      assert.equal(fs.existsSync(staged.path), false);
      const empty = await blobs.put(new Uint8Array(), 'application/octet-stream');
      assert.deepEqual(await bytesOf(await blobs.open(empty)), Buffer.alloc(0));
      assert.deepEqual(await blobs.open({ ...ref, hash: 'e'.repeat(64) }), { purged: true });
    } finally {
      close();
    }
  });
}
