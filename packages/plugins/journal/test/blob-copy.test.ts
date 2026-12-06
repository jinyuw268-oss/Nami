// put (..., { copy: true} § 6.4, 10, 4.4: Backup of documents, copy of documents, attachments you give to them are stored as they are, and one byte is unchanged
// Returned when content hits saved keys BlobRef- Yeah.containsSecret: true, not field in action; tag followed BlobRef Incoming.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { CONTRACT_CATALOG, CONTRACT_MODULES, CONTRACT_SOURCE, makeContractEnv, MemoryJournal, noted } from '@product/testkit';
import type { SecretRedactor } from '@product/contracts';
import { JournalWriter, StoreBlobs } from '../src/writer/index.js';
import { FakeRedactor, STORED, TOKEN } from './secret-support.js';

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

function setup(redactor: () => SecretRedactor | undefined): { blobs: StoreBlobs; store: MemoryJournal<unknown>; env: ReturnType<typeof makeContractEnv> } {
  const env = makeContractEnv('direct');
  const store = new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids });
  return { blobs: new StoreBlobs(store, { stagingDir: env.tempDir('copy-staging'), chunkBytes: 4, redactor }), store, env };
}

test('[ST-1.3] copy：内容一个字节不改；命中已保存的密钥（切在两块之间也认得出）时 BlobRef 带 containsSecret: true', async () => {
  const redactor = new FakeRedactor();
  const { blobs } = setup(() => redactor);
  const bytes = encode(`export KEY=${STORED}\n`);
  const ref = await blobs.put((async function* parts() {
    yield bytes.subarray(0, 15);
    yield bytes.subarray(15);
  })(), 'text/x-shellscript', { copy: true });
  assert.deepEqual(ref, { hash: sha(bytes), size: bytes.length, mime: 'text/x-shellscript', containsSecret: true });
  assert.deepEqual([...new Set(redactor.outlets)], ['blob']);
});

test('[ST-1.3] copy：没命中已保存的密钥就不带 containsSecret；本产品令牌不算，也不替换；二进制类型同样查', async () => {
  const { blobs } = setup(() => new FakeRedactor());
  const clean = encode(`令牌 ${TOKEN}`);
  const ref = await blobs.put(clean, 'text/plain', { copy: true });
  assert.deepEqual(ref, { hash: sha(clean), size: clean.length, mime: 'text/plain' });
  assert.ok(!('containsSecret' in ref));
  const binary = Buffer.concat([Buffer.from([0, 255, 1]), Buffer.from(STORED)]);
  const flagged = await blobs.put(new Uint8Array(binary), 'application/octet-stream', { copy: true });
  assert.deepEqual(flagged, { hash: sha(binary), size: binary.length, mime: 'application/octet-stream', containsSecret: true });
});

test('[ST-1.3] copy：密钥库解不开（只按模式）时照存不标；位置上没有担任者时不收', async () => {
  const unlocked = setup(() => new FakeRedactor({ patternsOnly: true }));
  const bytes = encode(STORED);
  assert.deepEqual(await unlocked.blobs.put(bytes, 'text/plain', { copy: true }), { hash: sha(bytes), size: bytes.length, mime: 'text/plain' });
  const absent = setup(() => undefined);
  await assert.rejects(absent.blobs.put(bytes, 'application/octet-stream', { copy: true }), /密钥检查还没就绪/);
});

test('[ST-1.3] containsSecret 跟着 BlobRef 进事件，读回来还在（导出和界面从事件里读，不重新扫）', async () => {
  const { blobs, store, env } = setup(() => new FakeRedactor());
  const ref = await blobs.put(encode(STORED), 'text/plain', { copy: true });
  const writer = await JournalWriter.open({ store, clock: env.clock, ids: env.ids, catalog: CONTRACT_CATALOG, modules: CONTRACT_MODULES });
  const [event] = await writer.appendAs(CONTRACT_SOURCE, [{ ...noted(0), type: 'contract.blobbed', data: { note: '备份' }, blobs: [ref] }]);
  assert.deepEqual(event?.blobs, [ref]);
  const [read] = await store.readRange({ afterSeq: 0, limit: 1 });
  assert.equal(read?.blobs?.[0]?.containsSecret, true);
});
