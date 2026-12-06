// Display file name to save by option (01 Section 6.4): put It's...opts.name,Saturous commit It's...opts.name As it is.BlobRef.name, not cleaning; not giving or not taking this field.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { makeContractEnv, MemoryJournal } from '@product/testkit';
import { BlobFiles } from '../src/blobs/files.js';
import { StoreBlobs } from '../src/writer/index.js';
import { FakeRedactor, STORED } from './secret-support.js';
import { makeTempDir } from './support.js';

const NAME = '../报告 v2/草稿 (终).md';
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

function storeBlobs(): StoreBlobs {
  const env = makeContractEnv('direct');
  const store = new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids });
  return new StoreBlobs(store, { stagingDir: env.tempDir('name-staging'), redactor: () => new FakeRedactor() });
}

test('[I-18] StoreBlobs：put 的 opts.name 原样进 BlobRef.name（文字类脱敏、copy 标记时也在）；不给就没有 name', async () => {
  const blobs = storeBlobs();
  assert.equal((await blobs.put(encode('笔记'), 'text/plain', { name: NAME })).name, NAME);
  const copied = await blobs.put(encode(STORED), 'application/octet-stream', { copy: true, name: NAME });
  assert.deepEqual([copied.name, copied.containsSecret], [NAME, true]);
  assert.ok(!('name' in (await blobs.put(encode('无名'), 'text/plain'))));
});

test('[I-18] StoreBlobs：暂存 commit 的 opts.name 原样进 BlobRef.name', async () => {
  const blobs = storeBlobs();
  const staged = await blobs.stage();
  fs.writeFileSync(staged.path, '辅助程序写的');
  assert.equal((await staged.commit('text/plain', { name: NAME })).name, NAME);
});

test('[I-18] BlobFiles：put 和暂存 commit 的名字从选项取', async () => {
  const files = new BlobFiles(makeTempDir('name-files'));
  assert.equal((await files.put(encode('a'), 'text/plain', { name: NAME })).name, NAME);
  const staged = await files.stage();
  fs.writeFileSync(staged.path, 'b');
  assert.equal((await staged.commit('text/plain', { name: NAME })).name, NAME);
});
